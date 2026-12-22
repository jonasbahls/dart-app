import { Field, fieldAt, STEEL } from '../core/board';
import { apply, fit, invert, Mat, Pt } from './homography';

/** Bilddaten wie vom Canvas (RGBA). */
export interface Frame { data: Uint8ClampedArray; width: number; height: number }

const polar = (deg: number, r: number): Pt => {
  const a = (deg * Math.PI) / 180;
  return { x: r * Math.sin(a), y: -r * Math.cos(a) };
};

/** Die vier Punkte zum Antippen: Außenkante des Double-Rings an diesen Feldgrenzen. */
export const CORNERS = [
  { between: [20, 1], deg: 9 }, { between: [6, 10], deg: 99 },
  { between: [3, 19], deg: 189 }, { between: [11, 14], deg: 279 },
].map((c) => ({ ...c, mm: polar(c.deg, STEEL.doubleOut) }));

/** Reihenfolge und Lage prüfen: vier Punkte im Uhrzeigersinn, konvex, nicht winzig. */
export function plausible(p: Pt[]): boolean {
  if (p.length !== 4) return false;
  return p.every((a, i) => {
    const b = p[(i + 1) % 4], c = p[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    return cross > 0.2 * Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y) && Math.hypot(b.x - a.x, b.y - a.y) > 40;
  });
}

export const fromCorners = (image: Pt[]): Mat | null =>
  plausible(image) ? fit(CORNERS.map((c) => c.mm), image) : null;

export const fieldInImage = (toImage: Mat, p: Pt): Field => {
  const q = apply(invert(toImage), p);
  return fieldAt(q.x, q.y);
};

/** Bilineare Abtastung, schreibt r, g, b nach out. false außerhalb des Bildes. */
function sample(f: Frame, p: Pt, out: number[]): boolean {
  const x0 = Math.floor(p.x), y0 = Math.floor(p.y);
  if (!(x0 >= 0 && y0 >= 0 && x0 < f.width - 1 && y0 < f.height - 1)) return false;
  const fx = p.x - x0, fy = p.y - y0, i = (y0 * f.width + x0) * 4, j = i + f.width * 4;
  for (let c = 0; c < 3; c++) {
    out[c] = (f.data[i + c] * (1 - fx) + f.data[i + 4 + c] * fx) * (1 - fy)
      + (f.data[j + c] * (1 - fx) + f.data[j + 4 + c] * fx) * fy;
  }
  return true;
}

const STEP = 0.25; // mm
const HALF = 5;    // Schritte je Seite, über die für eine Kante gemittelt wird

/**
 * Sucht entlang einer Linie auf der Scheibe die stärkste Kante mit erwartetem Vorzeichen.
 * at(t) liefert den Punkt in mm, t = 0 ist die Sollposition.
 */
function findEdge(f: Frame, m: Mat, at: (t: number) => Pt, value: (c: number[]) => number, sign: number, range: number, min: number): number | null {
  const n = Math.round(range / STEP), rgb = [0, 0, 0], v: number[] = [];
  for (let k = -n - HALF; k <= n + HALF; k++) {
    if (!sample(f, apply(m, at(k * STEP)), rgb)) return null;
    v.push(value(rgb));
  }
  const g = (k: number) => {
    let s = 0;
    for (let j = 1; j <= HALF; j++) s += v[k + HALF + n + j] - v[k + HALF + n - j];
    return (sign * s) / HALF;
  };
  let best = min, sum = 0, weight = 0, pos: number | null = null;
  for (let k = -n; k <= n; k++) if (g(k) > best) { best = g(k); pos = k; }
  if (pos === null) return null;
  // Schwerpunkt um das Maximum: genauer als eine Schrittweite.
  for (let k = Math.max(-n, pos - 3); k <= Math.min(n, pos + 3); k++) {
    const w = Math.max(0, g(k) - best * 0.5); sum += w * k; weight += w;
  }
  return (weight ? sum / weight : pos) * STEP;
}

const redGreen = (c: number[]) => Math.abs(c[0] - c[1]);
const bright = (c: number[]) => (c[0] + c[1] + c[2]) / 3;

interface Match { mm: Pt; img: Pt; spoke: boolean }
const SPOKES = 20 * 5; // so viele Messstellen an Feldgrenzen

function findMatches(f: Frame, m: Mat, range: number): { found: Match[]; tried: number } {
  const found: Match[] = [];
  let tried = 0;
  const look = (at: (t: number) => Pt, value: (c: number[]) => number, sign: number, min: number, r: number, spoke: boolean) => {
    tried++;
    const t = findEdge(f, m, at, value, sign, r, min);
    if (t !== null) found.push({ mm: at(0), img: apply(m, at(t)), spoke });
  };
  for (let i = 0; i < 20; i++) {
    // Ringe: innen beginnt Rot/Grün, außen endet es.
    for (const off of [-5, 0, 5]) {
      const u = polar(i * 18 + off, 1);
      for (const [r, sign] of [[STEEL.tripleIn, 1], [STEEL.tripleOut, -1], [STEEL.doubleIn, 1], [STEEL.doubleOut, -1]])
        look((t) => ({ x: u.x * (r + t), y: u.y * (r + t) }), redGreen, sign, 14, Math.min(range, 7), false);
    }
    // Feldgrenzen: Wechsel zwischen hell und dunkel.
    const u = polar(i * 18 + 9, 1), v = polar(i * 18 + 99, 1);
    for (const r of [60, 80, 120, 135, 150])
      look((t) => ({ x: u.x * r + v.x * t, y: u.y * r + v.y * t }), bright, i % 2 ? -1 : 1, 18, Math.min(range, r / 8), true);
  }
  return { found, tried };
}

/** Messpunkte mitten in den Feldern mit der erwarteten Farbe: 0 dunkel, 1 hell, 2 rot, 3 grün. */
const PROBES = Array.from({ length: 20 }, (_, i) => [-5, 0, 5].flatMap((off) => {
  const at = (r: number, kind: number) => ({ mm: polar(i * 18 + off, r), kind });
  const plain = i % 2, ring = i % 2 ? 3 : 2;
  return [at(45, plain), at(70, plain), at(90, plain), at(103, ring), at(116, plain), at(135, plain), at(154, plain), at(166, ring), at(178, 0)];
})).flat();

/** Wie gut die erwarteten Farben unter dem Raster liegen (höher ist besser). */
function colourScore(f: Frame, m: Mat): number {
  const c = [0, 0, 0];
  let s = 0;
  for (const p of PROBES) {
    if (!sample(f, apply(m, p.mm), c)) return -Infinity;
    const light = Math.max(c[0], c[1], c[2], 30), rg = (c[0] - c[1]) / light;
    s += p.kind === 2 ? Math.min(1, rg * 2) : p.kind === 3 ? Math.min(1, -rg * 2)
      : (p.kind === 1 ? 1 : -1) * Math.max(-1, Math.min(1, (bright(c) - 80) / 60)) - 2 * Math.max(0, Math.abs(rg) - 0.25);
  }
  return s / PROBES.length;
}

/** Grobe Ausrichtung: verschiebt die vier Ecken, bis die Farben passen. Gleicht dicke Finger aus. */
function coarse(f: Frame, start: Mat): Mat {
  let pts = CORNERS.map((c) => apply(start, c.mm)), best = start, score = colourScore(f, start);
  // Alle Ecken gemeinsam (Lage, Größe, Drehung) und jede für sich.
  const moves: ((p: Pt[], s: number) => Pt[])[] = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    moves.push((p, s) => p.map((q) => ({ x: q.x + dx * s, y: q.y + dy * s })));
    for (let i = 0; i < 4; i++) moves.push((p, s) => p.map((q, j) => (i === j ? { x: q.x + dx * s, y: q.y + dy * s } : q)));
  }
  for (const s of [12, 8, 5, 3, 2]) for (let round = 0; round < 12; round++) {
    let better: Pt[] | null = null;
    for (const move of moves) {
      const p = move(pts, s * pixelsPerMm(best)), m = fromCorners(p);
      const v = m ? colourScore(f, m) : -Infinity;
      if (m && v > score + 1e-4) { score = v; better = p; best = m; }
    }
    if (!better) break;
    pts = better;
  }
  return best;
}

export interface Refined {
  toImage: Mat;
  /** Mittlere Abweichung der gefundenen Kanten vom Raster, in mm. */
  error: number;
  /** Anteil der Kanten, die gefunden wurden und passen (0-1). */
  share: number;
  ok: boolean;
}

const WIDE = [[10, 8], [10, 6], [8, 5], [7, 4], [6, 3], [5, 2], [4, 1.5], [4, 1.2], [4, 1.2]];
const CLOSE = [[8, 5], [6, 3], [5, 2], [4, 1.5], [4, 1.2], [4, 1.2]];

/** Wie refine, aber schnell für den Normalfall, dass das Raster schon fast sitzt. */
export function follow(f: Frame, start: Mat): Refined {
  const r = align(f, start, CLOSE);
  return r.ok && r.share >= 0.8 ? r : refine(f, start);
}

/** Richtet das Raster an den Farb- und Feldgrenzen im Bild genau aus. */
export const refine = (f: Frame, start: Mat): Refined => align(f, coarse(f, start), WIDE);

function align(f: Frame, start: Mat, passes: number[][]): Refined {
  let m = start, error = Infinity, share = 0, spokes = 0;
  // Erst großzügig suchen und kaum etwas verwerfen, dann enger werden. Sonst bleibt eine
  // schief getippte Ecke hängen, weil ihre richtigen Kanten als Ausreißer gelten.
  for (const [range, keep] of passes) {
    const { found, tried } = findMatches(f, m, range);
    let use = found;
    let next: Mat | null = null;
    for (let k = 0; k < 4 && use.length >= 40; k++) {
      next = fit(use.map((a) => a.mm), use.map((a) => a.img));
      if (!next) break;
      const back = invert(next);
      const dist = (a: Match) => { const q = apply(back, a.img); return Math.hypot(q.x - a.mm.x, q.y - a.mm.y); };
      const sorted = use.map(dist).sort((a, b) => a - b);
      const limit = Math.max(keep, 2.5 * sorted[Math.floor(sorted.length / 2)]);
      use = found.filter((a) => dist(a) <= limit);
      error = Math.sqrt(use.reduce((s, a) => s + dist(a) ** 2, 0) / (use.length || 1));
      share = use.length / tried;
      spokes = use.filter((a) => a.spoke).length / SPOKES;
    }
    if (!next) return { toImage: start, error: Infinity, share: found.length / tried, ok: false };
    m = next;
  }
  return { toImage: m, error, share, // Die Ringe passen auch bei verdrehtem Raster, die Feldgrenzen nicht.
    ok: share >= 0.6 && spokes >= 0.6 && error <= 1.5 };
}

/** Kleinste Auflösung auf der Scheibe in Pixel je mm (in der gestauchten Richtung). */
export function pixelsPerMm(m: Mat): number {
  let min = Infinity;
  for (let d = 0; d < 180; d += 10) {
    const a = apply(m, polar(d, STEEL.doubleOut)), b = apply(m, polar(d + 180, STEEL.doubleOut));
    min = Math.min(min, Math.hypot(a.x - b.x, a.y - b.y) / (2 * STEEL.doubleOut));
  }
  return min;
}

/** Entzerrte Draufsicht, size x size Pixel, zeigt den Umkreis `radius` in mm. */
export function rectify(f: Frame, m: Mat, size: number, radius = 200): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(size * size * 4), rgb = [0, 0, 0], k = (2 * radius) / size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4;
    if (sample(f, apply(m, { x: (x + 0.5) * k - radius, y: (y + 0.5) * k - radius }), rgb)) { out[i] = rgb[0]; out[i + 1] = rgb[1]; out[i + 2] = rgb[2]; }
    out[i + 3] = 255;
  }
  return out;
}

/** Linien des Feldrasters in Bildpixeln. */
export function gridLines(m: Mat): { rings: Pt[][]; spokes: [Pt, Pt][]; numbers: Pt[] } {
  const d = STEEL;
  return {
    rings: [d.bull, d.outerBull, d.tripleIn, d.tripleOut, d.doubleIn, d.doubleOut].map((r) =>
      Array.from({ length: 73 }, (_, i) => apply(m, polar(i * 5, r)))),
    spokes: Array.from({ length: 20 }, (_, i) => [apply(m, polar(i * 18 + 9, d.outerBull)), apply(m, polar(i * 18 + 9, d.doubleOut))]),
    numbers: Array.from({ length: 20 }, (_, i) => apply(m, polar(i * 18, 186))),
  };
}
