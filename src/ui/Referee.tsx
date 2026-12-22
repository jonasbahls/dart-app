import { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Field, label, longLabel } from '../core/board';
import type { Dart } from '../core/game';
import { openCamera, stopCamera } from '../services/camera';
import { Eye } from '../services/eye';
import { loadCalibration } from '../services/storage';
import { apply, Pt } from '../vision/homography';
import { Motion } from '../vision/motion';
import type { Detected } from '../vision/tracker';
import type { Shot } from '../vision/worker';

const VIEW = 240; // Kantenlänge der Vorschau in Pixeln
type Status = 'start' | 'load' | 'empty' | 'ready' | 'pull' | 'blocked' | 'lost';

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

/** Kamera im Spiel: Vorschau, Zustand und Pfeilerkennung. */
export function Referee(props: Props) {
  const now = useRef(props); now.current = props;
  const [calibration] = useState(loadCalibration);
  const video = useRef<HTMLVideoElement>(null), view = useRef<HTMLCanvasElement>(null);
  const eye = useRef<Eye | null>(null), count = useRef(0), waiting = useRef(false), absorb = useRef(false), dirty = useRef(true);
  const [status, setStatus] = useState<Status>('start');
  const [error, setError] = useState('');
  const [turn, setTurn] = useState(0);
  const [tips, setTips] = useState<Pt[]>([]);
  const [more, setMore] = useState(false);
  const [stuck, setStuck] = useState(false);

  // Quadratischer Ausschnitt um die Scheibe.
  const box = (() => {
    if (!calibration) return null;
    const p = Array.from({ length: 24 }, (_, i) => apply(calibration.toImage, { x: 235 * Math.cos(i * 0.2618), y: 235 * Math.sin(i * 0.2618) }));
    const x = p.map((q) => q.x), y = p.map((q) => q.y);
    const l = Math.min(...x), t = Math.min(...y), s = Math.max(Math.max(...x) - l, Math.max(...y) - t);
    return { x: (l + Math.max(...x) - s) / 2, y: (t + Math.max(...y) - s) / 2, s };
  })();

  // Aufnahme beendet: auf das Ziehen der Pfeile warten. Rückgängig hebt das wieder auf.
  const before = useRef(props.closed);
  useEffect(() => {
    if (props.closed !== before.current) waiting.current = props.closed > before.current && count.current > 0;
    before.current = props.closed; dirty.current = true;
    setStatus((s) => (waiting.current ? 'pull' : s === 'pull' ? 'ready' : s));
  }, [props.closed]);
  useEffect(() => { if (props.manual) { absorb.current = true; dirty.current = true; } }, [props.manual]);

  useEffect(() => {
    if (!calibration || !box) return;
    let alive = true, busy = true, still = 0, lastLook = 0, trouble = 0;
    let stream: MediaStream | null = null;
    const motion = new Motion(), full = document.createElement('canvas');
    const e = (eye.current = new Eye(calibration.toImage));
    count.current = 0; waiting.current = false; dirty.current = true;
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
      setStatus('load');
      try { await e.ready; } catch { return fail('Die Bilderkennung konnte nicht geladen werden. Beim ersten Mal ist eine Internetverbindung nötig.'); }
      if (alive) { setStatus('empty'); busy = false; }
    })();

    const look = async () => {
      const v = video.current!;
      if (v.videoWidth !== calibration.width || v.videoHeight !== calibration.height)
        return fail('Die Kalibrierung passt nicht zu dieser Ausrichtung des Geräts. Drehe es zurück oder richte die Kamera neu ein.');
      full.width = v.videoWidth; full.height = v.videoHeight;
      const g = full.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(v, 0, 0);
      const { data, width, height } = g.getImageData(0, 0, full.width, full.height);
      const manual = absorb.current;
      absorb.current = false;
      const p = now.current;
      const seen = await e.look({ data, width, height }, manual || (p.accept && !waiting.current), manual, !!p.shots);
      if (!alive) return;
      const { look: l } = seen;
      count.current = seen.count;
      trouble = l.kind === 'blocked' ? trouble + 1 : 0;
      setStuck(trouble >= 2);
      if (l.kind === 'darts') {
        setTips((t) => [...t, ...l.darts.map((d) => d.found.tip)]); setMore(l.more); setStatus('ready');
        now.current.onDarts(l.darts.map(toDart), seen.shot);
      } else if (l.kind === 'cleared' || l.kind === 'ready') {
        waiting.current = false; setTips([]); setMore(false); setStatus('ready');
        if (l.kind === 'cleared') now.current.onCleared();
      } else if (l.kind === 'lost') setStatus('lost');
      else if (l.kind === 'blocked') setStatus(waiting.current ? 'pull' : 'blocked');
      else setStatus(waiting.current ? 'pull' : 'ready');
    };

    const tick = setInterval(() => {
      const v = video.current, c = view.current;
      if (!v?.videoWidth || !c || document.hidden) return;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(v, box.x, box.y, box.s, box.s, 0, 0, VIEW, VIEW);
      if (motion.push(g.getImageData(0, 0, VIEW, VIEW).data)) { still = 0; dirty.current = true; return; }
      // Erst auswerten, wenn das Bild einen Moment ruhig ist; sonst alle paar Sekunden nachsehen.
      if (++still < 4 || busy || (!dirty.current && Date.now() - lastLook < 2500)) return;
      busy = true; dirty.current = false; lastLook = Date.now();
      look().catch(() => fail('Die Bilderkennung ist ausgefallen.')).finally(() => { busy = false; lastLook = Date.now(); });
    }, 130);

    return () => { alive = false; clearInterval(tick); stopCamera(stream); e.close(); eye.current = null; };
  }, [turn]);

  // Nach einem Wechsel in eine andere App ist das Kamerabild auf dem iPhone manchmal eingefroren.
  useEffect(() => {
    const wake = () => { if (!document.hidden) { video.current?.play().catch(() => {}); dirty.current = true; } };
    document.addEventListener('visibilitychange', wake);
    return () => document.removeEventListener('visibilitychange', wake);
  }, []);

  const fresh = () => {
    eye.current?.reset(); count.current = 0; waiting.current = false; dirty.current = true;
    setTips([]); setMore(false); setStuck(false); setStatus('empty');
    now.current.onCleared();
  };

  if (!calibration || !box) return (
    <div class="referee none">
      <p>Die Kamera ist noch nicht eingerichtet.</p>
      <button class="primary" onClick={props.onSetup}>Kamera einrichten</button>
    </div>
  );
  const text: Record<Status, string> = {
    start: 'Kamera startet …', load: 'Bilderkennung wird geladen …', empty: 'Scheibe frei lassen, ohne Pfeile',
    ready: props.accept ? 'Bereit, wirf!' : 'Bereit', pull: 'Pfeile ziehen', blocked: stuck ? 'Nicht erkannt. Steckt ein Pfeil? Dann von Hand eintragen.' : 'Etwas verdeckt die Scheibe',
    lost: 'Die Scheibe ist nicht an der gespeicherten Stelle.',
  };
  return (
    <div class="referee">
      <div class="ref-view">
        <video ref={video} playsInline muted autoPlay aria-hidden="true" />
        <canvas ref={view} width={VIEW} height={VIEW} role="img" aria-label="Kamerabild der Scheibe" />
        <svg viewBox={`${box.x} ${box.y} ${box.s} ${box.s}`} aria-hidden="true">
          {tips.map((t, i) => { const p = apply(calibration.toImage, t); return <circle key={i} cx={p.x} cy={p.y} r={box.s * 0.022} />; })}
        </svg>
      </div>
      <div class="ref-side">
        <p class={`ref-state ${error ? 'bad' : status}`} role="status">{error || text[status]}</p>
        {more && !error && <p class="hint">Vielleicht steckt noch ein zweiter Pfeil. Prüfe die Anzahl.</p>}
        {props.children}
        {(status === 'pull' || (stuck && status === 'blocked')) && !error && <button onClick={fresh}>Scheibe ist leer</button>}
        {(error || status === 'lost') && (
          <div class="row"><button onClick={() => setTurn(turn + 1)}>Neu starten</button><button onClick={props.onSetup}>Einrichten</button></div>
        )}
      </div>
    </div>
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
