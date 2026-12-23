import { useEffect, useRef, useState } from 'preact/hooks';
import { newId } from '../core/game';
import { cleanCode, CODE_LENGTH, Happened, Link, LinkState, NO_VIEW, showCode, View, Want } from '../services/link';
import { cameraLink, countStart, hostCode, openHost, pair, pairedCode, renewHostCode, setHost } from '../services/remote';
import { keepAwake } from '../services/wakelock';
import { LocalReferee } from './Referee';

/** Auswahl: Dieses Gerät filmt, oder es zeigt an und steuert. */
export function PairScreen({ onBack, onHost, onPaired }: { onBack: () => void; onHost: () => void; onPaired: () => void }) {
  const [paired, setPaired] = useState(pairedCode);
  const [code, setCode] = useState('');
  const [state, setState] = useState<LinkState>('connecting');
  useEffect(() => (paired ? cameraLink()?.onState(setState) : undefined), [paired]);
  const connect = () => { if (code.length !== CODE_LENGTH) return; setState('connecting'); pair(code); setPaired(code); onPaired(); };
  const text: Record<LinkState, string> = {
    open: 'Verbunden. Starte jetzt hier ein Spiel oder Training.',
    connecting: 'Verbindung wird aufgebaut …', waiting: 'Verbindung wird aufgebaut …',
    missing: 'Das Kamera-Gerät ist nicht zu finden. Prüfe den Code und ob die App dort als Kamera offen ist.',
    offline: 'Der Vermittlungsdienst ist nicht erreichbar. Prüfe die Internetverbindung.',
    taken: 'Die Kamera wird gerade von einem anderen Gerät oder Fenster benutzt.',
  };
  return (
    <main class="page">
      <header class="bar"><button class="quiet" onClick={onBack}>Zurück</button><h1>Zweites Gerät</h1></header>
      {paired ? (
        <section class="cam-intro">
          <p>Gekoppelt mit der Kamera <b>{showCode(paired)}</b></p>
          <p class={`cam-text${state === 'missing' || state === 'offline' ? ' warn' : ''}`} role="status">{text[state]}</p>
          {state === 'taken' && <button class="primary" onClick={() => cameraLink()?.resume()}>Kamera hier verwenden</button>}
          <button onClick={() => { pair(null); setPaired(null); setCode(''); }}>Trennen</button>
          <p class="hint">Die Geräte merken sich das. Beim nächsten Mal reicht es, die App auf beiden zu öffnen.</p>
        </section>
      ) : (
        <section class="cam-intro">
          <p>Das eine Gerät filmt die Scheibe, auf dem anderen spielst und bedienst du alles.</p>
          <button class="primary big" onClick={() => { setHost(true); onHost(); }}>Dieses Gerät filmt</button>
          <form class="cam-intro" onSubmit={(e) => { e.preventDefault(); connect(); }}>
            <label class="field">Dieses Gerät zeigt an: Code vom Kamera-Gerät eingeben
              <input class="code" value={showCode(code)} placeholder="ABCD EFGH" autocomplete="off" autocapitalize="characters" spellcheck={false}
                onInput={(e) => { const c = cleanCode(e.currentTarget.value); setCode(c); e.currentTarget.value = showCode(c); }} />
            </label>
            <button class="big" disabled={code.length !== CODE_LENGTH}>Verbinden</button>
          </form>
          <p class="hint">Der Dienst PeerJS vermittelt nur den Kontakt und sieht dabei die Internetadressen der Geräte. Bild und Spielstand gehen verschlüsselt direkt von Gerät zu Gerät.</p>
        </section>
      )}
    </main>
  );
}

const NOBODY: Want = { mount: '', accept: false, closed: 0, thrown: 0, manual: 0, fresh: 0, restart: 0, seen: '' };

/** Dieses Gerät ist nur Kamera. Gesteuert wird vom anderen Gerät. */
export function HostScreen({ onBack, onCamera }: { onBack: () => void; onCamera: () => void }) {
  const [code, setCode] = useState(hostCode);
  const [state, setState] = useState<LinkState>('connecting');
  const [want, setWant] = useState<Want>(NOBODY);
  const link = useRef<Link | null>(null), wanted = useRef(want), view = useRef<View>(NO_VIEW);
  const pending = useRef<Happened | null>(null), sent = useRef(0), shot = useRef(0), small = useRef<HTMLCanvasElement | null>(null);
  const open = useRef(false);

  useEffect(keepAwake, []);
  useEffect(() => {
    const l = (link.current = openHost(code));
    l.onState((s) => { open.current = s === 'open'; setState(s); if (s === 'open') { l.send({ t: 'view', view: view.current }); shot.current = 0; } });
    l.onMessage((m) => {
      if (m.t !== 'want') return;
      const p = pending.current;
      if (p && (p.id === m.want.seen || p.mount !== m.want.mount)) pending.current = null;
      if (JSON.stringify(m.want) !== JSON.stringify(wanted.current)) { wanted.current = m.want; setWant(m.want); l.send({ t: 'view', view: view.current }); }
    });
    // Unbestätigte Ereignisse wiederholen, bis das andere Gerät sie verarbeitet hat.
    const t = setInterval(() => { if (pending.current && Date.now() - sent.current > 1200) push(); }, 400);
    return () => { clearInterval(t); l.close(); link.current = null; };
  }, [code]);

  const push = () => { sent.current = Date.now(); if (pending.current) link.current?.send({ t: 'event', event: pending.current }); };
  const report = (e: { kind: 'darts'; darts: Extract<Happened, { kind: 'darts' }>['darts'] } | { kind: 'cleared' }) => {
    if (!wanted.current.mount) return;
    pending.current = { id: newId(), mount: wanted.current.mount, ...e };
    push();
  };

  const frame = (v: HTMLVideoElement, b: { x: number; y: number; s: number }, moving: boolean) => {
    const l = link.current;
    if (!l?.idle || Date.now() - shot.current < (moving ? 500 : 1500)) return;
    shot.current = Date.now();
    const c = (small.current ??= Object.assign(document.createElement('canvas'), { width: 420, height: 420 }));
    c.getContext('2d')!.drawImage(v, b.x, b.y, b.s, b.s, 0, 0, 420, 420);
    l.send({ t: 'picture', jpeg: c.toDataURL('image/jpeg', 0.65) });
  };

  // Ohne Spiel oder nach einer Minute ohne Verbindung geht das Licht aus, damit das Gerät nicht heiß wird.
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (state === 'open') { setLost(false); return; }
    const t = setTimeout(() => setLost(true), 60000);
    return () => clearTimeout(t);
  }, [state === 'open']);
  const lit = !!want.light && want.mount !== '' && !lost;

  // Kurzer Bericht, damit sich Störungen später erklären lassen.
  const [summary, setSummary] = useState('');
  const times = useRef<number[]>([]), [starts] = useState(countStart);
  useEffect(() => {
    const t = setInterval(() => {
      const l = link.current?.lost, ms = [...times.current].sort((a, b) => a - b)[times.current.length >> 1];
      const clock = (at: number) => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      setSummary([`In der letzten Stunde ${starts}-mal gestartet`,
        l?.count ? `${l.count} Unterbrechung${l.count > 1 ? 'en' : ''}, zuletzt ${clock(l.at)} (${l.why})` : 'keine Unterbrechung',
        ms ? `Auswertung ${(ms / 1000).toFixed(1).replace('.', ',')} s` : ''].filter(Boolean).join(' · '));
    }, 2000);
    return () => clearInterval(t);
  }, []);

  const active = state === 'open' && want.mount !== '';
  return (
    <main class="page host">
      <header class="bar"><button class="quiet" onClick={() => { setHost(false); onBack(); }}>Beenden</button><h1>Dieses Gerät filmt</h1></header>
      <section class="host-code">
        <p>Code für das andere Gerät</p>
        <strong>{showCode(code)}</strong>
        <p class={`host-state ${state}`} role="status">{state === 'open' ? 'Verbunden' : state === 'offline' ? 'Der Vermittlungsdienst ist nicht erreichbar. Prüfe die Internetverbindung.'
          : state === 'connecting' ? 'Verbindung wird vorbereitet …' : 'Warte auf das andere Gerät'}</p>
      </section>
      <LocalReferee accept={want.accept} closed={want.closed} thrown={want.thrown ?? 0} manual={want.manual} onSetup={onCamera}
        session={want.mount} light={lit} freshCount={want.fresh} restartCount={want.restart}
        accepting={active ? undefined : state === 'open' ? 'Starte am anderen Gerät ein Spiel' : 'Noch nicht verbunden'}
        hold={() => !open.current || !wanted.current.mount || pending.current !== null}
        onDarts={(darts) => report({ kind: 'darts', darts })} onCleared={() => report({ kind: 'cleared' })}
        onView={(v) => { view.current = v; link.current?.send({ t: 'view', view: v }); }} onFrame={frame} onTime={(ms) => { times.current = [...times.current, ms].slice(-15); }} />
      <footer>
        {state !== 'open' && <p class="hint">Am anderen Gerät: App öffnen, „Zweites Gerät“ wählen und den Code eingeben. Beide sollten im selben WLAN sein.</p>}
        {summary && <p class="hint">{summary}</p>}
        <p class="hint">Lass die App hier offen und das Gerät am Ladekabel. Bedienen kannst du alles am anderen Gerät.</p>
        <div class="row">
          <button onClick={onCamera}>Kamera einrichten</button>
          <button disabled={state === 'open'} onClick={() => setCode(renewHostCode())}>Neuer Code</button>
        </div>
      </footer>
    </main>
  );
}
