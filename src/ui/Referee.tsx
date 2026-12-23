import type { ComponentChildren, Ref } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Field, label, longLabel } from '../core/board';
import { Dart, newId } from '../core/game';
import { hasTorch, openCamera, setTorch, stopCamera } from '../services/camera';
import { Eye } from '../services/eye';
import { Happened, Light, LinkState, NO_VIEW, View } from '../services/link';
import { cameraLink, pairedCode } from '../services/remote';
import { loadCalibration, loadLearned } from '../services/storage';
import { apply, Pt } from '../vision/homography';
import { Motion, Settle } from '../vision/motion';
import type { Detected } from '../vision/tracker';
import type { Shot } from '../vision/worker';

const VIEW = 240; // Kantenlänge der Vorschau in Pixeln
export type Status = 'start' | 'load' | 'light' | 'empty' | 'ready' | 'pull' | 'blocked' | 'lost';

export const toDart = (d: Detected): Dart => ({
  ...d.guesses[0].field, x: Math.round(d.found.tip.x * 10) / 10, y: Math.round(d.found.tip.y * 10) / 10, source: 'camera',
  ...(d.sure ? {} : { maybe: d.guesses.filter((g) => g.p >= 0.03).slice(0, 3).map((g) => g.field) }),
});

interface Props {
  /** Ein Mensch ist an der Reihe. */
  accept: boolean;
  /** Zahl der beendeten Aufnahmen: Steigt sie, müssen erst die Pfeile gezogen werden. */
  closed: number;
  /** Pfeile der laufenden Aufnahme. */
  thrown: number;
  onDarts: (d: Dart[], shot?: Shot) => void;
  /** Alle Pfeile wurden gezogen. */
  onCleared: () => void;
  onSetup: () => void;
  /** Zählt hoch, wenn ein Pfeil von Hand eingetragen wurde, der in der Scheibe steckt. */
  manual?: number;
  shots?: boolean;
  children?: ComponentChildren;
}

/** Kamera im Spiel: die eines gekoppelten Geräts oder die eigene. */
export function Referee(props: Props) {
  const [paired] = useState(pairedCode);
  return paired && !props.shots ? <RemoteReferee {...props} /> : <LocalReferee {...props} />;
}

interface HostProps {
  /** Nicht auswerten, solange das andere Gerät nicht zuhört. */
  hold?: () => boolean;
  /** Ändert sich, wenn ein neues Spiel geöffnet wurde: Scheibe neu einlesen. */
  session?: string;
  freshCount?: number; restartCount?: number;
  /** Taschenlampe, vom anderen Gerät gesteuert. Fehlt: eigener Schalter. */
  light?: boolean;
  onView?: (v: View) => void;
  /** Wird laufend mit Video und Ausschnitt aufgerufen. */
  /** Dauer einer Auswertung in ms. */
  onTime?: (ms: number) => void;
  onFrame?: (v: HTMLVideoElement, box: { x: number; y: number; s: number }, moving: boolean) => void;
  accepting?: string;
}

const TURNED = 'Die Kalibrierung passt nicht zu dieser Ausrichtung des Geräts. Drehe es zurück oder richte die Kamera neu ein.';
const KEEP = 10 * 60000;
/**
 * Die Erkennung bleibt nach dem Verlassen eines Spiels kurz erhalten. Sonst würde sie nach
 * einer Revanche die Scheibe mit steckenden Pfeilen für leer halten und beim Ziehen Treffer melden.
 */
let parked: { eye: Eye; key: string; count: number; timer: ReturnType<typeof setTimeout> } | null = null;
const discard = () => { if (parked) { clearTimeout(parked.timer); parked.eye.close(); parked = null; } };
function park(eye: Eye, key: string, count: number) {
  discard();
  parked = { eye, key, count, timer: setTimeout(discard, KEEP) };
}
function unpark(key: string) {
  const p = parked;
  if (!p || p.key !== key) { discard(); return null; }
  clearTimeout(p.timer); parked = null;
  return p;
}

/** Vorschau, Zustand und Pfeilerkennung mit der Kamera dieses Geräts. */
export function LocalReferee(props: Props & HostProps) {
  const now = useRef(props); now.current = props;
  const [calibration] = useState(loadCalibration);
  const video = useRef<HTMLVideoElement>(null), view = useRef<HTMLCanvasElement>(null);
  const eye = useRef<Eye | null>(null), count = useRef(0), waiting = useRef(false), absorb = useRef(false), dirty = useRef(true);
  const looking = useRef(false), renew = useRef(false);
  const quiet = useRef(false); // nach dem Zurückkehren: schon gezogene Pfeile nicht melden
  const era = useRef(0); // zählt hoch, wenn die Scheibe neu eingelesen wird
  const [status, setStatus] = useState<Status>('start');
  const [error, setError] = useState('');
  const [turn, setTurn] = useState(0);
  const [tips, setTips] = useState<Pt[]>([]);
  const [more, setMore] = useState(false);
  const [stuck, setStuck] = useState(false);

  /** Weitermachen mit Pfeilen, die vielleicht noch stecken. */
  const resume = (n: number) => {
    count.current = n; quiet.current = n > 0; dirty.current = true;
    waiting.current = n > 0 && !now.current.thrown;
  };

  // Taschenlampe
  const camera = useRef<MediaStream | null>(null);
  const [own, setOwn] = useState(false); // startet immer aus, damit sie nicht unbemerkt das Gerät aufheizt
  const wish = props.light ?? own, wished = useRef(wish), shining = useRef(false); wished.current = wish;
  const [light, setLight] = useState<Light | undefined>(undefined);
  const settle = useRef(new Settle()), relit = useRef(false);
  const shine = async () => {
    const s = camera.current, on = wished.current;
    if (!s) return;
    const has = hasTorch(s);
    if (has === false) return setLight(undefined);
    if (on === shining.current) return setLight(on ? (has ? 'on' : 'maybe') : 'off');
    shining.current = on;
    // Solange sich das Licht ändert, sieht die Erkennung sonst Pfeile, wo keine sind.
    settle.current.start(Date.now() + 3000); relit.current = true; // höchstens so lange auf die Lampe warten
    let ok = true;
    try { await setTorch(s, on); } catch { ok = false; }
    if (camera.current === s) settle.current.start(Date.now());
    if (!ok) { if (camera.current === s) { shining.current = false; setLight(on ? 'fail' : 'off'); } return; }
    if (camera.current !== s) return;
    setLight(on ? (has ? 'on' : 'maybe') : 'off');
  };
  useEffect(() => { void shine(); }, [wish]);

  // Quadratischer Ausschnitt um die Scheibe.
  const box = (() => {
    if (!calibration) return null;
    const p = Array.from({ length: 24 }, (_, i) => apply(calibration.toImage, { x: 235 * Math.cos(i * 0.2618), y: 235 * Math.sin(i * 0.2618) }));
    const x = p.map((q) => q.x), y = p.map((q) => q.y);
    const l = Math.min(...x), t = Math.min(...y), s = Math.max(Math.max(...x) - l, Math.max(...y) - t);
    return { x: (l + Math.max(...x) - s) / 2, y: (t + Math.max(...y) - s) / 2, s };
  })();

  // Aufnahme beendet: auf das Ziehen der Pfeile warten. Rückgängig hebt das wieder auf.
  const before = useRef(props.closed), manualBefore = useRef(props.manual ?? 0);
  const orders = useRef({ session: props.session, fresh: props.freshCount ?? 0, restart: props.restartCount ?? 0 });
  useEffect(() => {
    const more = props.closed > before.current;
    if (props.closed !== before.current) waiting.current = more && count.current > 0;
    before.current = props.closed; dirty.current = true;
    // Steckt kein Pfeil (z. B. drei Fehlwürfe), gibt es nichts zu ziehen.
    if (more && !count.current && !absorb.current && (props.manual ?? 0) === manualBefore.current && props.session === orders.current.session) now.current.onCleared();
    setStatus((s) => (waiting.current ? 'pull' : s === 'pull' ? 'ready' : s));
  }, [props.closed]);
  useEffect(() => {
    if ((props.manual ?? 0) > manualBefore.current) { absorb.current = true; dirty.current = true; }
    manualBefore.current = props.manual ?? 0;
  }, [props.manual]);

  useEffect(() => {
    if (!calibration || !box) return;
    let alive = true, busy = true, loaded = false, still = 0, lastLook = 0, trouble = 0;
    let stream: MediaStream | null = null;
    const motion = new Motion(), full = document.createElement('canvas');
    const learned = loadLearned(), key = JSON.stringify([calibration, learned]);
    const old = props.shots || renew.current ? (discard(), null) : unpark(key);
    renew.current = false;
    const e = (eye.current = old?.eye ?? new Eye(calibration.toImage, learned));
    looking.current = false; absorb.current = false;
    resume(old?.count ?? 0);
    setError(''); setStatus('start'); setTips([]); setMore(false);
    const fail = (text: string) => { if (alive) setError(text); };

    (async () => {
      try { stream = await openCamera(calibration.lens); } catch (x) { return fail((x as Error).message); }
      if (!alive) return stopCamera(stream);
      stream.getVideoTracks()[0].onended = () => fail('Das Kamerabild wurde unterbrochen.');
      const v = video.current!;
      v.srcObject = stream;
      try { await v.play(); } catch { /* startet, sobald das Bild da ist */ }
      if (!alive) return;
      camera.current = stream; shining.current = false; settle.current.stop(); void shine();
      setStatus('load');
      try { await e.ready; } catch { return fail('Die Bilderkennung konnte nicht geladen werden. Beim ersten Mal ist eine Internetverbindung nötig.'); }
      if (alive) { loaded = true; setStatus(waiting.current ? 'pull' : count.current ? 'ready' : 'empty'); busy = false; }
    })();

    const look = async () => {
      const v = video.current!;
      if (v.videoWidth !== calibration.width || v.videoHeight !== calibration.height)
        return fail(TURNED);
      setError((x) => (x === TURNED ? '' : x));
      full.width = v.videoWidth; full.height = v.videoHeight;
      const g = full.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(v, 0, 0);
      const { data, width, height } = g.getImageData(0, 0, full.width, full.height);
      const manual = absorb.current, lit = relit.current && !manual, started = era.current;
      absorb.current = false; if (lit) relit.current = false;
      const p = now.current;
      looking.current = true;
      const begun = performance.now();
      const seen = await e.look({ data, width, height }, manual || (p.accept && !waiting.current), manual, !!p.shots, lit);
      looking.current = false;
      now.current.onTime?.(performance.now() - begun);
      if (!alive || started !== era.current) return;
      if (lit && (seen.look.kind === 'blocked' || seen.look.kind === 'lost')) relit.current = true;
      const { look: l } = seen, silent = quiet.current;
      count.current = seen.count; quiet.current = false;
      if (manual) {
        // Hand im Bild: beim nächsten ruhigen Bild noch einmal versuchen, sonst zählt der Pfeil doppelt.
        if (l.kind === 'blocked') absorb.current = true;
        else if (!now.current.thrown) { if (seen.count) waiting.current = true; else if (l.kind === 'same') now.current.onCleared(); }
      }
      trouble = l.kind === 'blocked' ? trouble + 1 : 0;
      setStuck(trouble >= 2);
      if (l.kind === 'darts') {
        setTips((t) => [...t, ...l.darts.map((d) => d.found.tip)]); setMore(l.more); setStatus('ready');
        now.current.onDarts(l.darts.map(toDart), seen.shot);
      } else if (l.kind === 'cleared' || l.kind === 'ready') {
        waiting.current = false; setTips([]); setMore(false); setStatus('ready');
        if (l.kind === 'cleared' && !silent) now.current.onCleared();
        // Vielleicht steckt schon der nächste Pfeil: gleich noch einmal hinsehen.
        if (l.kind === 'cleared') dirty.current = true;
      } else if (l.kind === 'lost') setStatus('lost');
      else if (l.kind === 'blocked') setStatus(waiting.current ? 'pull' : 'blocked');
      else setStatus(waiting.current ? 'pull' : 'ready');
    };

    const tick = setInterval(() => {
      const v = video.current, c = view.current;
      if (!v?.videoWidth || !c || document.hidden) return;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(v, box.x, box.y, box.s, box.s, 0, 0, VIEW, VIEW);
      const small = g.getImageData(0, 0, VIEW, VIEW).data, moving = motion.push(small);
      now.current.onFrame?.(v, box, moving);
      if (settle.current.wait(small, Date.now())) { still = 0; dirty.current = true; if (!busy) setStatus('light'); return; }
      if (moving) { still = 0; dirty.current = true; return; }
      // Erst auswerten, wenn das Bild einen Moment ruhig ist; sonst alle paar Sekunden nachsehen.
      if (++still < 4 || busy || now.current.hold?.() || (!dirty.current && Date.now() - lastLook < 2500)) return;
      busy = true; dirty.current = false; lastLook = Date.now();
      look().catch(() => fail('Die Bilderkennung ist ausgefallen.')).finally(() => { busy = false; lastLook = Date.now(); });
    }, 130);

    return () => { alive = false; clearInterval(tick); stopCamera(stream); camera.current = null; eye.current = null;
      // Mitten in einer Auswertung ist unklar, was schon gezählt wurde.
      if (loaded && !looking.current && !renew.current && !now.current.shots) park(e, key, count.current); else e.close();
    };
  }, [turn]);

  // Nach einem Wechsel in eine andere App ist das Kamerabild auf dem iPhone manchmal eingefroren.
  useEffect(() => {
    const wake = () => { if (!document.hidden) { video.current?.play().catch(() => {}); dirty.current = true; shining.current = false; void shine(); } };
    document.addEventListener('visibilitychange', wake);
    return () => document.removeEventListener('visibilitychange', wake);
  }, []);

  const again = () => { renew.current = true; setTurn((t) => t + 1); };
  const forget = () => {
    era.current++; quiet.current = false; absorb.current = false;
    eye.current?.reset(); count.current = 0; waiting.current = false; dirty.current = true;
    setTips([]); setMore(false); setStuck(false); setStatus((s) => (s === 'start' || s === 'load' ? s : 'empty'));
  };
  const fresh = () => { forget(); now.current.onCleared(); };

  // Steuerung durch das andere Gerät. In einem neuen Spiel gelten alte Befehle nicht mehr.
  const left = useRef(Date.now());
  useEffect(() => {
    const old = orders.current, next = (orders.current = { session: props.session, fresh: props.freshCount ?? 0, restart: props.restartCount ?? 0 });
    if (next.session !== old.session) {
      if (!next.session) { left.current = Date.now(); return; }
      if (looking.current || Date.now() - left.current > KEEP) forget();
      else { resume(count.current); setStatus((s) => (waiting.current ? 'pull' : s === 'pull' ? 'ready' : s)); }
      return;
    }
    if (next.fresh > old.fresh) fresh();
    if (next.restart > old.restart) again();
  }, [props.session, props.freshCount, props.restartCount]);

  const spots = calibration && box ? tips.map((t) => { const p = apply(calibration.toImage, t); return { x: (p.x - box.x) / box.s, y: (p.y - box.y) / box.s }; }) : [];
  useEffect(() => { now.current.onView?.({ status, error: calibration ? error : 'Am Kamera-Gerät ist die Kamera noch nicht eingerichtet.', stuck, more, spots, light }); }, [status, error, stuck, more, tips, light]);

  if (!calibration || !box) return (
    <div class="referee none">
      <p>Die Kamera ist noch nicht eingerichtet.</p>
      <button class="primary" onClick={props.onSetup}>Kamera einrichten</button>
    </div>
  );
  return (
    <RefView view={{ status, error, stuck, more, spots, light }} onLight={props.light === undefined ? () => setOwn(!own) : undefined} lit={wish} accept={props.accept} idle={props.accepting} onFresh={fresh} onRestart={again} onSetup={props.onSetup}
      picture={<><video ref={video} playsInline muted autoPlay aria-hidden="true" /><canvas ref={view} width={VIEW} height={VIEW} role="img" aria-label="Kamerabild der Scheibe" /></>}>
      {props.children}
    </RefView>
  );
}

function RefView({ view: v, accept, idle, picture, link, onFresh, onRestart, onSetup, onLight, lit, onUse, children }: {
  view: View; accept: boolean; idle?: string; picture: ComponentChildren; link?: string;
  onFresh: () => void; onRestart: () => void; onSetup?: () => void; children?: ComponentChildren;
  onLight?: () => void; lit?: boolean; onUse?: () => void;
}) {
  const text: Record<Status, string> = {
    start: 'Kamera startet …', load: 'Bilderkennung wird geladen …', light: 'Licht stellt sich ein, kurz warten …', empty: 'Scheibe frei lassen, ohne Pfeile',
    ready: accept ? 'Bereit, wirf!' : 'Bereit', pull: 'Pfeile ziehen',
    blocked: v.stuck && accept ? 'Nicht erkannt. Steckt ein Pfeil? Dann von Hand eintragen.' : 'Etwas verdeckt die Scheibe',
    lost: 'Die Scheibe ist nicht an der gespeicherten Stelle.',
  };
  const bad = link || v.error;
  return (
    <div class="referee">
      <div class={`ref-view${link ? ' old' : ''}`}>
        {picture}
        <svg viewBox="0 0 1 1" aria-hidden="true">{v.spots.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={0.022} />)}</svg>
      </div>
      <div class="ref-side">
        <p class={`ref-state ${bad ? 'bad' : idle ? '' : v.status}`} role="status">{bad || idle || text[v.status as Status]}</p>
        {v.more && !bad && <p class="hint">Vielleicht steckt noch ein zweiter Pfeil. Prüfe die Anzahl.</p>}
        {onUse && <button onClick={onUse}>Kamera hier verwenden</button>}
        {children}
        {!idle && !bad && (v.status === 'pull' || (v.stuck && v.status === 'blocked')) && <button onClick={onFresh}>Scheibe ist leer</button>}
        {onLight && !bad && v.light && (
          <>
            <button class="light" aria-pressed={!!lit} onClick={onLight}>Licht {lit ? 'an' : 'aus'}</button>
            {lit && v.light === 'fail' && <p class="hint">Das Licht lässt sich nicht einschalten.</p>}
            {lit && v.light === 'maybe' && <p class="hint">Geht kein Licht an? Dann kann es dieses Gerät im Browser nicht.</p>}
          </>
        )}
        {!link && (v.error || v.status === 'lost') && (
          <div class="row"><button onClick={onRestart}>Neu starten</button>{onSetup && <button onClick={onSetup}>Einrichten</button>}</div>
        )}
      </div>
    </div>
  );
}

const LINK_TEXT: Record<LinkState, string> = {
  open: '', connecting: 'Verbindung zur Kamera wird aufgebaut …', waiting: 'Verbindung zur Kamera wird aufgebaut …',
  missing: 'Kamera-Gerät nicht gefunden. Ist die App dort offen?', offline: 'Keine Internetverbindung zum Verbinden.',
  taken: 'Die Kamera wird gerade von einem anderen Gerät oder Fenster benutzt.',
};

/** Zeigt und steuert die Kamera des gekoppelten Geräts. */
function RemoteReferee(props: Props) {
  const now = useRef(props); now.current = props;
  const [mount] = useState(newId);
  const [link] = useState(cameraLink);
  const [state, setState] = useState<LinkState>('connecting');
  const [view, setView] = useState<View>(NO_VIEW);
  const [seen, setSeen] = useState('');
  const [light, setLight] = useState(false);
  const [fresh, setFresh] = useState(0), [restart, setRestart] = useState(0);
  const image = useRef<HTMLImageElement>(null) as Ref<HTMLImageElement> & { current: HTMLImageElement | null };
  const last = useRef('');

  // Immer den vollständigen Wunsch schicken: So ist nach einem Abriss sofort wieder alles gleich.
  const want = { mount, accept: props.accept, closed: props.closed, thrown: props.thrown, manual: props.manual ?? 0, fresh, restart, seen, light };
  const wanted = useRef(want); wanted.current = want;
  const tell = () => link?.send({ t: 'want', want: wanted.current });
  useEffect(() => { tell(); }, [props.accept, props.closed, props.thrown, props.manual, fresh, restart, seen, light, state]);

  useEffect(() => {
    if (!link) return;
    const take = (e: Happened) => {
      if (e.mount !== mount) return;
      // Doppelt zugestellt: nur noch einmal bestätigen, nicht noch einmal zählen.
      if (e.id === last.current) { tell(); return; }
      last.current = e.id;
      if (e.kind === 'darts') now.current.onDarts(e.darts); else now.current.onCleared();
      setSeen(e.id);
    };
    const offs = [link.onState(setState), link.onMessage((m) => {
      if (m.t === 'view') setView(m.view);
      else if (m.t === 'event') take(m.event);
      else if (m.t === 'picture' && image.current) image.current.src = m.jpeg;
    })];
    const t = setInterval(tell, 2000);
    return () => { offs.forEach((f) => f()); clearInterval(t); link.send({ t: 'want', want: { ...wanted.current, mount: '' } }); };
  }, []);

  return (
    <RefView view={view} accept={props.accept} link={LINK_TEXT[state]} onFresh={() => setFresh(fresh + 1)} onRestart={() => setRestart(restart + 1)} lit={light} onLight={() => setLight(!light)} onUse={state === 'taken' ? () => link?.resume() : undefined}
      picture={<img ref={image} alt="Bild der Kamera" />}>
      {props.children}
    </RefView>
  );
}

/** Nachfrage zu einem unsicher erkannten Pfeil. */
export function Doubt({ index, dart, onPick, onOther }: { index: number; dart: Dart; onPick: (f: Field) => void; onOther: () => void }) {
  return (
    <div class="doubt" role="alert">
      <p>Pfeil {index + 1} ist unsicher. Was stimmt?</p>
      <div class="row">
        {dart.maybe!.map((f) => <button key={label(f)} aria-label={longLabel(f)} onClick={() => onPick(f)}>{label(f)}</button>)}
        <button class="other" onClick={onOther}>Anderes</button>
      </div>
    </div>
  );
}
/** Bestätigter Pfeil. Der Trefferpunkt bleibt nur, wenn das Feld stimmte. */
export const settle = (d: Dart, f: Field): Dart =>
  f.sector === d.sector && f.mult === d.mult ? { ...f, x: d.x, y: d.y, source: 'camera' } : { ...f, source: 'camera' };
