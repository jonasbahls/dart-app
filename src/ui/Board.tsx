import { BoardDims, Field, fieldAt, Mult, sameField, SECTORS, STEEL, TOUCH } from '../core/board';
import type { Dart } from '../core/game';

const polar = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`;
};
const ring = (i: number, r0: number, r1: number) => {
  const a = i * 18 - 9, b = i * 18 + 9;
  return `M${polar(a, r0)}L${polar(a, r1)}A${r1} ${r1} 0 0 1 ${polar(b, r1)}L${polar(b, r0)}A${r0} ${r0} 0 0 0 ${polar(a, r0)}Z`;
};

/** Rechnet einen Radius auf der verbreiterten Eingabescheibe in echte mm um. */
function toReal(r: number, from: BoardDims): number {
  const stops = (d: BoardDims) => [0, d.bull, d.outerBull, d.tripleIn, d.tripleOut, d.doubleIn, d.doubleOut];
  const a = stops(from), b = stops(STEEL);
  for (let i = 1; i < a.length; i++)
    if (r <= a[i]) return b[i - 1] + ((r - a[i - 1]) / (a[i] - a[i - 1])) * (b[i] - b[i - 1]);
  return r;
}

export interface Mark { x: number; y: number; text: string }
interface Props {
  target?: Field | Field[] | null;
  /** Trefferpunkte in mm. Damit wird die Scheibe maßstabsgetreu gezeichnet. */
  marks?: Mark[];
  selected?: Field | null;
  onPick?: (d: Dart) => void;
  /** Eigene Füllfarbe je Feld (Heatmap) und passende Beschreibung. */
  shade?: (f: Field) => string; title?: string;
}

export function Board({ target, selected, onPick, marks, shade, title }: Props) {
  // Zum Tippen und Zielen verbreiterte Ringe, sonst sind Doppel und Triple zu schmal.
  const d = marks ? STEEL : TOUCH;
  const pick = (e: MouseEvent) => {
    if (!onPick) return;
    const svg = e.currentTarget as SVGSVGElement;
    const m = svg.getScreenCTM();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const f = fieldAt(p.x, p.y, d);
    const r = Math.hypot(p.x, p.y);
    const k = r ? toReal(r, d) / r : 1;
    onPick({ ...f, x: +(p.x * k).toFixed(1), y: +(p.y * k).toFixed(1), source: 'tap' });
  };
  const cls = (f: Field, base: string) => {
    const hit = (g?: Field | Field[] | null) => (Array.isArray(g) ? g : g ? [g] : []).some((x) => sameField(f, x));
    return `${base}${hit(target) ? ' target' : ''}${hit(selected) ? ' selected' : ''}`;
  };
  const paint = (f: Field) => (shade ? { fill: shade(f) } : undefined);
  const areas = SECTORS.flatMap((s, i) => {
    const plain = i % 2 ? 'cream' : 'black', col = i % 2 ? 'green' : 'red';
    const f = (mult: Mult): Field => ({ sector: s, mult });
    return [
      { f: f(1), c: plain, p: ring(i, d.outerBull, d.tripleIn) },
      { f: f(3), c: col, p: ring(i, d.tripleIn, d.tripleOut) },
      { f: f(1), c: plain, p: ring(i, d.tripleOut, d.doubleIn) },
      { f: f(2), c: col, p: ring(i, d.doubleIn, d.doubleOut) },
    ];
  });
  return (
    <svg class={`board${shade ? ' shaded' : ''}${onPick ? ' pickable' : ''}`} viewBox="-200 -200 400 400" onClick={pick}
      role="img" aria-label={title ?? (onPick ? 'Dartscheibe zum Antippen' : 'Dartscheibe mit Zielfeld')}>
      <circle r="199" class="rim" />
      {areas.map((a, i) => <path key={i} d={a.p} class={cls(a.f, a.c)} style={paint(a.f)} />)}
      <circle r={d.outerBull} class={cls({ sector: 25, mult: 1 }, 'green')} style={paint({ sector: 25, mult: 1 })} />
      <circle r={d.bull} class={cls({ sector: 25, mult: 2 }, 'red')} style={paint({ sector: 25, mult: 2 })} />
      {SECTORS.map((s, i) => {
        const [x, y] = polar(i * 18, 184).split(' ');
        return <text key={s} x={x} y={y} class="num">{s}</text>;
      })}
      {marks?.map((m, i) => {
        // Weit verfehlte Pfeile am Rand zeigen.
        const k = Math.min(1, 190 / (Math.hypot(m.x, m.y) || 1));
        return <g key={i} class="mark" transform={`translate(${m.x * k} ${m.y * k})`}><circle r="8" /><text>{m.text}</text></g>;
      })}
    </svg>
  );
}
