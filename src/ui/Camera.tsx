import { useEffect, useRef, useState } from 'preact/hooks';
import { label, longLabel, SECTORS } from '../core/board';
import { lenses, Lens, lensOf, openCamera, stopCamera } from '../services/camera';
import { loadCalibration, saveCalibration } from '../services/storage';
import { keepAwake } from '../services/wakelock';
import { CORNERS, fieldInImage, Frame, fromCorners, gridLines, pixelsPerMm, rectify, refine } from '../vision/calibration';
import { cameraPose, tipLength } from '../vision/pose';
import type { Mat, Pt } from '../vision/homography';

type Source = HTMLVideoElement | HTMLImageElement;
interface Grid { toImage: Mat; error: number; ok: boolean; saved: boolean }

const path = (p: Pt[]) => 'M' + p.map((q) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('L');
const mm = (n: number) => n.toFixed(1).replace('.', ',');

export function CameraScreen({ onBack, onTest }: { onBack: () => void; onTest: () => void }) {
  const video = useRef<HTMLVideoElement>(null), image = useRef<HTMLImageElement>(null);
  const svg = useRef<SVGSVGElement>(null), loupe = useRef<HTMLCanvasElement>(null), flat = useRef<HTMLCanvasElement>(null);
  const work = useRef<HTMLCanvasElement | null>(null), stream = useRef<MediaStream | null>(null);
  const alive = useRef(true), asked = useRef(0);
  const [mode, setMode] = useState<'off' | 'live' | 'photo'>('off');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [list, setList] = useState<Lens[]>([]);
  const [lens, setLens] = useState('');
  const [photo, setPhoto] = useState('');
  const [points, setPoints] = useState<Pt[]>([]);
  const [drag, setDrag] = useState<number | null>(null);
  const [grid, setGrid] = useState<Grid | null>(null);
  const [probe, setProbe] = useState<Pt | null>(null);
  const [top, setTop] = useState(false);
  const [note, setNote] = useState('');

  useEffect(keepAwake, []);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; stopCamera(stream.current); };
  }, []);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  const source = (): Source | null => (mode === 'photo' ? image.current : video.current);
  const clear = () => { setPoints([]); setGrid(null); setProbe(null); setTop(false); setNote(''); };

  const start = async (label?: string) => {
    const turn = ++asked.current;
    setBusy(true); setError('');
    stopCamera(stream.current); stream.current = null;
    try {
      const s = await openCamera(label ?? loadCalibration()?.lens);
      if (!alive.current || turn !== asked.current) return stopCamera(s);
      stream.current = s;
      s.getVideoTracks()[0].onended = () => {
        if (stream.current === s && alive.current) { setMode('off'); setError('Das Kamerabild wurde unterbrochen. Starte die Kamera erneut.'); }
      };
      clear(); setSize(null); setPhoto(''); setMode('live');
      setLens(lensOf(s)); setList(await lenses());
      const v = video.current!;
      v.srcObject = s;
      await v.play();
    } catch (e) {
      if (alive.current && turn === asked.current) { setMode('off'); setError((e as Error).message); }
    } finally { if (alive.current && turn === asked.current) setBusy(false); }
  };

  const openPhoto = (file?: File) => {
    if (!file) return;
    asked.current++;
    stopCamera(stream.current); stream.current = null;
    clear(); setSize(null); setError(''); setBusy(false); setPhoto(URL.createObjectURL(file)); setMode('photo');
  };

  /** Bildgröße bekannt oder geändert (z. B. Gerät gedreht). */
  const sized = () => {
    const el = source();
    if (!el) return;
    const w = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth;
    const h = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight;
    if (!w || !h || (size?.w === w && size.h === h)) return;
    clear(); setSize({ w, h });
    const c = mode === 'live' ? loadCalibration() : null;
    if (!c) return;
    if (c.width === w && c.height === h && (!c.lens || c.lens === lensOf(stream.current!)))
      setGrid({ toImage: c.toImage, error: c.error, ok: true, saved: true });
    else setNote('Die gespeicherte Kalibrierung passt nicht zu dieser Ausrichtung oder Kamera. Bitte neu setzen.');
  };

  const grab = (): Frame | null => {
    const el = source();
    if (!el || !size) return null;
    const c = (work.current ??= document.createElement('canvas'));
    c.width = size.w; c.height = size.h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(el, 0, 0, size.w, size.h);
    return g.getImageData(0, 0, size.w, size.h);
  };

  const align = (from: Mat) => {
    const f = grab();
    if (!f) return;
    const r = refine(f, from);
    setGrid({ ...r, saved: false }); setProbe(null);
  };

  const toImage = (e: PointerEvent): Pt | null => {
    const m = svg.current?.getScreenCTM();
    if (!m || !size) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: Math.min(size.w - 1, Math.max(0, p.x)), y: Math.min(size.h - 1, Math.max(0, p.y)) };
  };
  const put = (i: number, p: Pt) => setPoints((all) => { const c = [...all]; c[i] = p; return c; });

  const down = (e: PointerEvent) => {
    const p = toImage(e);
    if (!p || drag !== null) return;
    if (grid) { if (grid.ok) setProbe(p); return; }
    const perPx = 1 / (svg.current!.getScreenCTM()!.a || 1); // Bildpixel je Bildschirmpixel
    const near = points.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 28 * perPx);
    const i = near >= 0 ? near : points.length;
    if (i > 3) return;
    try { svg.current!.setPointerCapture(e.pointerId); } catch { /* Berührung schon beendet */ }
    setNote(''); setDrag(i); put(i, p);
  };
  const move = (e: PointerEvent) => { const p = drag !== null && toImage(e); if (p) put(drag!, p); };
  const up = () => {
    if (drag === null) return;
    setDrag(null);
    if (points.length < 4) return;
    const m = fromCorners(points);
    if (m) align(m);
    else setNote('Die vier Punkte liegen nicht richtig herum. Setze sie der Reihe nach neu.');
  };

  // Lupe: vergrößerter Ausschnitt um den Finger.
  useEffect(() => {
    const c = loupe.current, el = source(), p = drag !== null ? points[drag] : null;
    if (!c || !el || !p || !size) return;
    const g = c.getContext('2d')!, r = Math.max(size.w, size.h) * 0.035;
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(el, p.x - r, p.y - r, 2 * r, 2 * r, 0, 0, c.width, c.height);
    g.strokeStyle = '#ffc12e'; g.lineWidth = 2;
    const h = c.width / 2;
    g.beginPath(); g.moveTo(h, 0); g.lineTo(h, h - 10); g.moveTo(h, h + 10); g.lineTo(h, 2 * h);
    g.moveTo(0, h); g.lineTo(h - 10, h); g.moveTo(h + 10, h); g.lineTo(2 * h, h); g.stroke();
  }, [drag, points]);

  useEffect(() => {
    if (!top || !grid) return;
    const draw = () => {
      const f = grab(), c = flat.current;
      if (f && c) c.getContext('2d')!.putImageData(new ImageData(rectify(f, grid.toImage, c.width), c.width, c.width), 0, 0);
    };
    draw();
    if (mode !== 'live') return;
    const t = setInterval(draw, 700);
    return () => clearInterval(t);
  }, [top, grid, mode, size]);

  const save = () => {
    if (!grid || !size) return;
    const ok = saveCalibration({ width: size.w, height: size.h, toImage: grid.toImage, error: grid.error, lens, savedAt: Date.now() });
    if (ok) setGrid({ ...grid, saved: true }); else setNote('Speichern nicht möglich. Prüfe den freien Speicher.');
  };

  const lines = grid && gridLines(grid.toImage);
  const res = grid ? pixelsPerMm(grid.toImage) : 0;
  const frontal = !!grid && !!size && tipLength(cameraPose(grid.toImage, size.w, size.h), { x: 0, y: 0 }) < 11;
  const next = CORNERS[points.length];
  const u = size ? Math.max(size.w, size.h) / 100 : 1;
  const hit = probe && grid ? fieldInImage(grid.toImage, probe) : null;
  const loupeRight = drag !== null && size && points[drag] ? points[drag].x < size.w / 2 : false;

  const text = note || (!size ? 'Bild wird geladen …'
    : hit ? `Hier erkennt die App: ${longLabel(hit)}`
    : grid ? (grid.saved ? 'Kalibrierung gespeichert. Tippe zur Kontrolle auf ein Feld.'
        : grid.ok ? `Raster ausgerichtet, mittlere Abweichung ${mm(grid.error)} mm. Tippe zur Kontrolle auf ein Feld.`
        : 'Das Raster passt nicht zur Scheibe. Setze die Punkte neu, genau an den genannten Feldgrenzen, und achte auf genug Licht.')
    : drag !== null || !next ? 'Verschiebe den Punkt genau auf den Draht und lass dann los.'
    : `Punkt ${points.length + 1} von 4: Außenrand des Double-Rings zwischen ${next.between[0]} und ${next.between[1]}`);

  return (
    <main class="camera">
      <header class="bar">
        <button class="quiet" onClick={onBack}>Zurück</button><h1>Kamera</h1>
        {mode === 'live' && list.length > 1 && (
          <select aria-label="Kamera wählen" value={lens} onChange={(e) => start(e.currentTarget.value)}>
            {list.map((l) => <option key={l.id} value={l.label}>{l.label}</option>)}
          </select>
        )}
      </header>

      {mode === 'off' ? (
        <section class="cam-intro">
          {error && <p class="warn" role="alert">{error}</p>}
          <p>Befestige das iPhone so, dass die ganze Scheibe groß im Bild ist und nichts wackelt. Danach tippst du vier Punkte an und die App richtet das Feldraster aus.</p>
          <button class="primary big" disabled={busy} onClick={() => start()}>{busy ? 'Kamera startet …' : 'Kamera starten'}</button>
          <label class="file">Mit einem Foto ausprobieren
            <input type="file" accept="image/*" onChange={(e) => openPhoto(e.currentTarget.files?.[0])} /></label>
          {loadCalibration() && <button onClick={onTest}>Trefferquote testen</button>}
          <p class="hint">Alle Bilder bleiben auf diesem Gerät.</p>
        </section>
      ) : (
        <>
          <section class="stage">
            {mode === 'live'
              ? <video ref={video} playsInline muted autoPlay onLoadedMetadata={sized} onResize={sized} />
              : <img ref={image} src={photo} alt="Ausgewähltes Foto" onLoad={sized}
                  onError={() => { setMode('off'); setError('Dieses Bild kann nicht geöffnet werden.'); }} />}
            {size && (
              <svg ref={svg} viewBox={`0 0 ${size.w} ${size.h}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
                role="img" aria-label="Kamerabild mit Feldraster">
                {lines && (
                  <g class={`grid${grid!.ok ? '' : ' bad'}`}>
                    {lines.rings.map((r, i) => <path key={i} d={path(r)} />)}
                    {lines.spokes.map((s, i) => <path key={i} d={path(s)} />)}
                    {lines.numbers.map((n, i) => <text key={i} x={n.x} y={n.y} font-size={2.2 * u}>{SECTORS[i]}</text>)}
                  </g>
                )}
                {!grid && points.map((p, i) => (
                  <g key={i} class="pin" transform={`translate(${p.x} ${p.y})`}>
                    <circle r={1.6 * u} /><path d={`M${-0.8 * u} 0H${0.8 * u}M0 ${-0.8 * u}V${0.8 * u}`} />
                    <text x={2.2 * u} y={-1.6 * u} font-size={2.6 * u}>{i + 1}</text>
                  </g>
                ))}
                {probe && hit && (
                  <g class="probe" transform={`translate(${probe.x} ${probe.y})`}>
                    <circle r={0.7 * u} /><text y={-2.6 * u} font-size={5 * u}>{label(hit)}</text>
                  </g>
                )}
              </svg>
            )}
            {drag !== null && <canvas ref={loupe} width="320" height="320" class={`loupe${loupeRight ? ' right' : ''}`} />}
            {top && grid && <div class="flat"><canvas ref={flat} width="500" height="500" aria-label="Entzerrte Draufsicht" /></div>}
          </section>
          <footer>
            <p class={`cam-text${note || (grid && !grid.ok) ? ' warn' : ''}`} aria-live="polite">{text}</p>
            {grid?.ok && res < 1.2 && <p class="hint">Die Scheibe ist klein im Bild. Geh näher heran oder filme weniger schräg, dann wird die Erkennung genauer.</p>}
            {grid?.ok && frontal && <p class="hint">Die Kamera schaut fast von vorn auf die Scheibe. Dann verdecken die Pfeile ihre eigene Spitze. Filme mehr von der Seite, von oben oder von unten.</p>}
            <div class="row">
              {(points.length > 0 || grid) && <button onClick={clear}>Neu setzen</button>}
              {grid?.ok && <button aria-pressed={top} onClick={() => setTop(!top)}>{top ? 'Kamerabild' : 'Draufsicht'}</button>}
              {grid?.ok && mode === 'live' && grid.saved && <button onClick={() => align(grid.toImage)}>Nachjustieren</button>}
              {grid?.ok && mode === 'live' && !grid.saved && <button class="primary" onClick={save}>Speichern</button>}
              {mode === 'photo' && <button onClick={() => { clear(); setMode('off'); setPhoto(''); }}>Foto schließen</button>}
            </div>
          </footer>
        </>
      )}
    </main>
  );
}
