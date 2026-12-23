import type { DataConnection, Peer as PeerType } from 'peerjs';
import type { Dart } from '../core/game';

/*
 * Verbindung zwischen Kamera-Gerät ("host") und Anzeige-Gerät ("screen").
 * PeerJS vermittelt nur den Kontakt, danach reden die Geräte direkt miteinander.
 * Die Verbindung darf jederzeit abreißen: Beide Seiten bauen sie von selbst neu auf.
 */

/** Was die Kamera sieht, zum Anzeigen. */
export interface View {
  status: string; error: string; stuck: boolean; more: boolean;
  /** Trefferpunkte im Vorschaubild, 0 bis 1. */
  spots: { x: number; y: number }[];
  /** Taschenlampe. Fehlt, wenn die Kamera keine hat. */
  light?: Light;
}
export type Light = 'off' | 'on' | 'maybe' | 'fail';
export const NO_VIEW: View = { status: 'start', error: '', stuck: false, more: false, spots: [] };

/** Was die Anzeige von der Kamera möchte. Wird immer vollständig geschickt. */
export interface Want {
  /** Kennung des laufenden Spielbildschirms, leer = gerade kein Spiel offen. */
  mount: string;
  accept: boolean; closed: number; thrown: number; manual: number; fresh: number; restart: number; light?: boolean;
  /** Letztes verarbeitetes Ereignis. */
  seen: string;
}
export type Happened = { id: string; mount: string } & ({ kind: 'darts'; darts: Dart[] } | { kind: 'cleared' });
export type Message =
  | { t: 'ping' } | { t: 'taken' } | { t: 'want'; want: Want } | { t: 'view'; view: View }
  | { t: 'event'; event: Happened } | { t: 'picture'; jpeg: string };

export type LinkState = 'connecting' | 'waiting' | 'open' | 'offline' | 'missing' | 'taken';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // ohne 0/O und 1/I
export const CODE_LENGTH = 8;
export const newCode = () => [...crypto.getRandomValues(new Uint8Array(CODE_LENGTH))].map((b) => LETTERS[b % LETTERS.length]).join('');
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
export const showCode = (c: string) => `${c.slice(0, 4)} ${c.slice(4)}`.trim();

const TICK = 2000, SILENT = 8000, PATIENCE = 12000;
// Nur zum Testen auf einen eigenen Vermittler umstellbar.
const TEST = import.meta.env.VITE_PEER as string | undefined;

export class Link {
  state: LinkState = 'connecting';
  private peer: PeerType | null = null;
  private conn: DataConnection | null = null;
  private heard = 0; private tried = 0; private born = 0; private misses = 0;
  private closed = false;
  /** Eine andere Anzeige hat die Kamera übernommen: nicht von selbst zurückholen, sonst werfen sich beide ständig hinaus. */
  private paused = false;
  /** Warum die Verbindung zuletzt abriss. */
  lost = { count: 0, at: 0, why: '' };
  private timer: ReturnType<typeof setInterval>;
  private listeners = new Set<(m: Message) => void>();
  private watchers = new Set<(s: LinkState) => void>();

  constructor(private role: 'host' | 'screen', private code: string, private token: string) {
    this.timer = setInterval(() => this.tick(), TICK);
    document.addEventListener('visibilitychange', this.wake);
    this.tick();
  }
  private wake = () => { if (!document.hidden) this.resume(); };
  /** Kamera (wieder) mit dieser Anzeige benutzen. */
  resume() { if (this.paused) { this.paused = false; this.set('waiting'); } this.tick(); }
  private broke(why: string) { this.lost = { count: this.lost.count + 1, at: Date.now(), why }; }

  onMessage(f: (m: Message) => void) { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  onState(f: (s: LinkState) => void) { this.watchers.add(f); f(this.state); return () => { this.watchers.delete(f); }; }
  private set(s: LinkState) { if (s !== this.state) { this.state = s; this.watchers.forEach((f) => f(s)); } }

  send(m: Message): boolean {
    if (!this.conn?.open) return false;
    try { void this.conn.send(m); return true; } catch { return false; }
  }
  /** Für Bilder: nur senden, wenn die Leitung frei ist. */
  get idle() { return !!this.conn?.open && (this.conn.dataChannel?.bufferedAmount ?? 0) < 20000; }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.wake);
    this.listeners.clear(); this.watchers.clear();
    this.peer?.destroy(); this.peer = null; this.conn = null;
  }

  private async create() {
    this.born = Date.now(); this.misses = 0;
    let Peer: typeof PeerType;
    try { ({ Peer } = await import('peerjs')); } catch { return this.set('offline'); }
    if (this.closed) return;
    this.peer?.destroy();
    const options = {
      debug: 0, token: this.token,
      // Keine Umleitung über fremde Server: Klappt der direkte Weg nicht, gibt es keine Verbindung.
      config: { iceServers: TEST ? [] : [{ urls: ['stun:eu-0.turn.peerjs.com:3478', 'stun:us-0.turn.peerjs.com:3478'] }] },
      ...(TEST ? { host: 'localhost', port: Number(TEST), path: '/', secure: false } : {}),
    };
    const p = (this.peer = this.role === 'host' ? new Peer(`dartzaehler-${this.code}`, options) : new Peer(options));
    p.on('open', () => { if (this.peer !== p) return; if (!this.conn?.open) this.set('waiting'); this.tick(); });
    p.on('connection', (c) => { if (this.peer === p && this.role === 'host') this.adopt(c); });
    p.on('error', (e) => {
      if (this.peer !== p) return;
      if (e.type === 'peer-unavailable') { this.conn = null; this.misses++; this.set('missing'); }
      else if (!this.conn?.open) this.set('offline');
    });
  }

  private adopt(c: DataConnection) {
    const old = this.conn;
    this.tried = Date.now();
    // Der Host tauscht erst, wenn die neue Verbindung wirklich steht.
    if (this.role === 'screen') this.conn = c;
    c.on('open', () => {
      if (this.closed) return;
      if (this.conn !== c && this.role === 'screen') return c.close();
      this.conn = c; this.heard = Date.now(); this.misses = 0;
      // Erst Bescheid geben, dann schließen.
      if (old && old !== c) { if (this.role === 'host' && old.open) { try { void old.send({ t: 'taken' }); } catch { /* war schon weg */ } setTimeout(() => old.close(), 500); } else old.close(); }
      this.send({ t: 'ping' }); this.set('open');
    });
    c.on('data', (d) => {
      if (this.conn !== c) return;
      this.heard = Date.now();
      const m = d as Message;
      if (m?.t === 'taken') { this.paused = true; this.conn = null; c.close(); this.set('taken'); return; }
      if (m?.t && m.t !== 'ping') this.listeners.forEach((f) => f(m));
    });
    const gone = () => { if (this.conn === c) { if (this.state === 'open') this.broke('Leitung getrennt'); this.conn = null; if (!this.closed) this.set('waiting'); } };
    c.on('close', gone); c.on('error', gone);
  }

  private tick() {
    if (this.closed) return;
    const now = Date.now(), p = this.peer;
    if (this.conn?.open) {
      if (now - this.heard > SILENT) { this.broke('keine Antwort'); const c = this.conn; this.conn = null; c.close(); this.set('waiting'); }
      else this.send({ t: 'ping' });
    }
    if (!p || p.destroyed) { if (now - this.born > (this.born ? 3000 : 0)) void this.create(); return; }
    if (p.disconnected) { try { p.reconnect(); } catch { p.destroy(); } return; }
    // Solange die Geräte verbunden sind, wird der Vermittler nicht gebraucht.
    if (!p.open) { if (!this.conn?.open && now - this.born > PATIENCE) { this.set('offline'); void this.create(); } return; }
    // Der Vermittler kennt die Kamera wiederholt nicht: vielleicht ist die eigene Anmeldung veraltet.
    if (this.misses >= 3) { void this.create(); return; }
    if (this.role === 'screen' && !this.paused && (!this.conn || (!this.conn.open && now - this.tried > PATIENCE))) {
      this.conn?.close();
      this.adopt(p.connect(`dartzaehler-${this.code}`, { reliable: true }));
    }
  }
}
