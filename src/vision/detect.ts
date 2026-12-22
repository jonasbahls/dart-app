import { Field, fieldAt, sameField } from '../core/board';
import type { Pt } from './homography';
import { lifted, Pose, tipLength } from './pose';

/** Der benutzte Teil von OpenCV.js. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CV = any;
export type Img = CV;

/** Entzerrte Draufsicht, mit der verglichen wird. */
export const RADIUS = 290;            // mm vom Mittelpunkt bis zum Rand
export const SCALE = 2;               // Pixel je mm
export const SIZE = RADIUS * 2 * SCALE;
const toPx = (v: number) => (v + RADIUS) * SCALE;
const toMm = (v: number) => v / SCALE - RADIUS;

const LOW = 14;    // Änderung, ab der ein Pixel überhaupt zählt
export const STRONG = 32; // Änderung, die sicher kein Rauschen ist

const FAINT = 2;   // Bildrauschen auf schwarzem Grund

export interface Found {
  tip: Pt;
  /** Richtung von der Spitze zum Flight. */
  dir: Pt;
  length: number;
  /** Geschätzte Unsicherheit der Spitze in mm. */
  sigma: number;
  /** Unsicherheit quer zum Pfeil in mm. */
  side: number;
}

export interface Change {
  /** Betrag der Änderung, unempfindlich gegen 1 Pixel Versatz. */
  map: Uint8Array;
  /** Geglättete Bilder davor (im Licht angeglichen) und danach, für schwache Spuren. */
  even: Uint8Array; now: Uint8Array;
}

/** Änderung zwischen zwei Draufsichten. Gesamter Lichtwechsel wird herausgerechnet. */
export function difference(cv: CV, before: Img, after: Img): Change {
  const rows = before.rows, cols = before.cols;
  const even = new cv.Mat(rows, cols, cv.CV_8UC3), smooth = new cv.Mat(rows, cols, cv.CV_8UC3);
  const [hi, lo, up, down] = [0, 0, 0, 0].map(() => new cv.Mat(rows, cols, cv.CV_8UC3));
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3));
  // Zeiger auf die Pixel erst jetzt holen: Neue Bilder können den Speicher von OpenCV verschieben.
  // Gesamthelligkeit und Farbton je Kanal angleichen (Median der Verhältnisse).
  const a = before.data as Uint8Array, b = after.data as Uint8Array;
  const lut = [0, 1, 2].map((c) => {
    const q: number[] = [];
    for (let i = c; i < a.length; i += 3 * 397) if (a[i] > 40 && a[i] < 245 && b[i] < 250) q.push((b[i] + 1) / (a[i] + 1));
    q.sort((x, y) => x - y);
    const gain = q.length > 50 ? q[q.length >> 1] : 1;
    return Uint8Array.from({ length: 256 }, (_, v) => Math.min(255, Math.round(v * gain)));
  });
  const e = even.data as Uint8Array;
  for (let i = 0; i < a.length; i += 3) { e[i] = lut[0][a[i]]; e[i + 1] = lut[1][a[i + 1]]; e[i + 2] = lut[2][a[i + 2]]; }

  cv.GaussianBlur(even, even, new cv.Size(3, 3), 0);
  cv.GaussianBlur(after, smooth, new cv.Size(3, 3), 0);
  cv.dilate(even, hi, kernel); cv.erode(even, lo, kernel);
  cv.subtract(smooth, hi, up); cv.subtract(lo, smooth, down);
  const u = up.data as Uint8Array, d = down.data as Uint8Array, out = new Uint8Array(rows * cols);
  for (let i = 0, k = 0; i < out.length; i++, k += 3)
    out[i] = Math.max(u[k], u[k + 1], u[k + 2], d[k], d[k + 1], d[k + 2]);
  // Die Ecken zeigen nur Wand und Hintergrund. Was sich dort ändert, geht die Scheibe nichts an.
  for (let y = 0, i = 0; y < rows; y++) for (let x = 0; x < cols; x++, i++) if ((x - cols / 2) ** 2 + (y - rows / 2) ** 2 > (cols / 2) ** 2) out[i] = 0;
  const change = { map: out, even: new Uint8Array(even.data), now: new Uint8Array(smooth.data) };
  [even, kernel, smooth, hi, lo, up, down].forEach((m) => m.delete());
  return change;
}

export interface Blob {
  pixels: Int32Array; strong: number;
  /** Deutliche Pixel, die nicht nur zu einer dünnen Linie gehören (z. B. verschobener Draht). */
  solid: number;
  x: number; y: number; w: number; h: number;
}

/** Zusammenhängende geänderte Flächen mit deutlichem Kern, größte zuerst. */
export function blobs(cv: CV, diff: Uint8Array): Blob[] {
  const mask = new cv.Mat(SIZE, SIZE, cv.CV_8UC1), m = mask.data as Uint8Array;
  for (let i = 0; i < diff.length; i++) m[i] = diff[i] >= LOW ? 255 : 0;
  // Kleine Lücken schließen, z. B. am durchsichtigen Schaft.
  const kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(5, 5));
  cv.morphologyEx(mask, mask, cv.MORPH_CLOSE, kernel);
  const thick = new cv.Mat(SIZE, SIZE, cv.CV_8UC1), th = thick.data as Uint8Array;
  for (let i = 0; i < diff.length; i++) th[i] = diff[i] >= STRONG ? 255 : 0;
  const square = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3));
  cv.erode(thick, thick, square);
  const labels = new cv.Mat(), stats = new cv.Mat(), centers = new cv.Mat();
  const n = cv.connectedComponentsWithStats(mask, labels, stats, centers, 8, cv.CV_32S);
  const l = labels.data32S as Int32Array, s = stats.data32S as Int32Array;
  const strong = new Int32Array(n), solid = new Int32Array(n), t = thick.data as Uint8Array;
  for (let i = 0; i < diff.length; i++) if (l[i] && diff[i] >= STRONG) { strong[l[i]]++; if (t[i]) solid[l[i]]++; }
  const out: Blob[] = [];
  const slot = new Int32Array(n).fill(-1), fill: number[] = [];
  for (let c = 1; c < n; c++) if (strong[c] >= 12) {
    slot[c] = out.length; fill.push(0);
    out.push({ pixels: new Int32Array(s[c * 5 + 4]), strong: strong[c], solid: solid[c], x: s[c * 5], y: s[c * 5 + 1], w: s[c * 5 + 2], h: s[c * 5 + 3] });
  }
  for (let i = 0; i < l.length; i++) { const k = slot[l[i]]; if (l[i] && k >= 0) out[k].pixels[fill[k]++] = i; }
  [mask, thick, square, kernel, labels, stats, centers].forEach((x) => x.delete());
  return out.sort((p, q) => q.solid - p.solid);
}

/** Sucht in der Änderung den neuen Pfeil und seine Spitze. */
export function findDart(change: Change, parts: Blob[], pose: Pose, faint = FAINT): Found | null {
  if (!parts.length) return null;
  const diff = change.map;
  const at = (x: number, y: number) => {
    const i = Math.round(toPx(x)), j = Math.round(toPx(y));
    return i < 0 || j < 0 || i >= SIZE || j >= SIZE ? -1 : diff[j * SIZE + i];
  };
  // Alle deutlichen Punkte einsammeln, gewichtet, damit einzelne helle Reflexe nicht dominieren.
  const px: number[] = [], py: number[] = [], pw: number[] = [];
  let mx = 0, my = 0, mw = 0;
  for (const b of parts) for (const i of b.pixels) {
    const v = diff[i];
    if (v < LOW) continue;
    const x = toMm(i % SIZE), y = toMm(Math.floor(i / SIZE)), w = Math.min(v, 80);
    px.push(x); py.push(y); pw.push(w);
    if (b === parts[0]) { mx += x * w; my += y * w; mw += w; }
  }
  mx /= mw; my /= mw;

  // Pfeile stecken ungefähr senkrecht: Ihr Bild zeigt vom Fußpunkt der Kamera weg.
  const away = Math.atan2(my - pose.foot.y, mx - pose.foot.x);
  let best = { score: 0, angle: 0, off: 0 };
  const bins = new Float32Array(260);
  for (let deg = -40; deg <= 40; deg += 0.5) {
    const a = away + (deg * Math.PI) / 180, nx = -Math.sin(a), ny = Math.cos(a);
    bins.fill(0);
    for (let i = 0; i < px.length; i++) {
      const o = Math.round((px[i] - mx) * nx + (py[i] - my) * ny) + 130;
      if (o >= 0 && o < 260) bins[o] += pw[i];
    }
    for (let o = 1; o < 259; o++) {
      const score = bins[o - 1] + bins[o] + bins[o + 1];
      if (score > best.score) best = { score, angle: a, off: o - 130 };
    }
  }
  let dir = { x: Math.cos(best.angle), y: Math.sin(best.angle) };
  let base = { x: mx - dir.y * best.off, y: my + dir.x * best.off };

  /** Stärkste Änderung quer zur Achse an Stelle s und ihr Schwerpunkt. */
  const cross = (s: number, half: number) => {
    let max = 0, sum = 0, weight = 0, inside = false;
    for (let o = -half; o <= half; o += 0.5) {
      const v = at(base.x + dir.x * s - dir.y * o, base.y + dir.y * s + dir.x * o);
      if (v < 0) continue;
      inside = true;
      if (v > max) max = v;
      if (v >= LOW) { sum += o * Math.min(v, 80); weight += Math.min(v, 80); }
    }
    return { max, center: weight ? sum / weight : 0, weight, inside };
  };
  /** Vom kräftigen Teil des Pfeils aus Richtung Spitze gehen, kurze Lücken überspringen. */
  /** Mittlere Farbe vorher und nachher auf 1 x 1 mm an Stelle s, `o` mm neben der Achse. */
  const patch = (s: number, o: number) => {
    const was = [0, 0, 0], is = [0, 0, 0]; let n = 0;
    for (let t = -0.5; t <= 0.5; t += 0.5) for (let q = -0.5; q <= 0.5; q += 0.5) {
      const i = Math.round(toPx(base.x + dir.x * (s + t) - dir.y * (o + q))), j = Math.round(toPx(base.y + dir.y * (s + t) + dir.x * (o + q)));
      if (i < 0 || j < 0 || i >= SIZE || j >= SIZE) continue;
      const k = (j * SIZE + i) * 3;
      for (let c = 0; c < 3; c++) { was[c] += change.even[k + c]; is[c] += change.now[k + c]; }
      n++;
    }
    return n ? { was: was.map((v) => v / n), is: is.map((v) => v / n) } : null;
  };
  /**
   * Passt das Bild hier besser zu „Pfeil“ (positiv) oder zu „Board unverändert“ (negativ)?
   * So bleibt auch eine dunkle Spitze auf schwarzem Grund erkennbar.
   */
  const evidence = (s: number, o: number, colour: number[], vary: number) => {
    const p = patch(s, o);
    if (!p) return -3;
    const noise = faint + p.was[1] * 0.04;
    let e = 0;
    for (let c = 0; c < 3; c++) e += (p.is[c] - p.was[c]) ** 2 / noise ** 2 - (p.is[c] - colour[c]) ** 2 / vary ** 2;
    return Math.max(-3, Math.min(3, e / 6 - Math.log(vary / noise)));
  };
  const extent = () => {
    const from = -400, to = 400;
    const v: number[] = [];
    for (let s = from; s <= to; s += 0.5) v.push(cross(s, 1.5).max);
    // Abschnitte mit starker Änderung (Lücken bis 8 mm zählen als zusammenhängend).
    const runs: { a: number; b: number; n: number }[] = [];
    v.forEach((q, i) => {
      if (q < STRONG) return;
      const last = runs[runs.length - 1];
      if (last && i - last.b <= 16) { last.b = i; last.n++; } else runs.push({ a: i, b: i, n: 1 });
    });
    if (!runs.length) return null;
    let k = runs.reduce((m, r, i) => (r.n > runs[m].n ? i : m), 0);
    const run = { ...runs[k] };
    // Dunkler Barrel vor schwarzem Feld: Dahinter kann die Spitze wieder sichtbar werden.
    for (k--; k >= 0; k--) if (runs[k].n >= 8 && run.a - runs[k].b <= 120) { run.a = runs[k].a; run.n += runs[k].n; }
    let tip = run.a;
    for (let i = run.a - 1, gap = 0; i >= 0 && gap <= 6; i--) if (v[i] >= LOW) { tip = i; gap = 0; } else gap++;
    // Farbe der Spitze am gut sichtbaren Stück messen und der Spur damit weiter folgen.
    // Gewählt wird der Endpunkt, bis zu dem die Belege in Summe am stärksten sind.
    const seen: number[][] = [];
    for (let s = 1.5; s <= 12; s += 0.5) { const q = patch(from + tip * 0.5 + s, 0); if (q) seen.push(q.is); }
    const mid = (l: number[]) => l.sort((x, y) => x - y)[l.length >> 1] ?? 0;
    const colour = [0, 1, 2].map((c) => mid(seen.map((q) => q[c])));
    const vary = Math.max(7, Math.min(20, 1.5 * mid(seen.map((q) => Math.abs(q[1] - colour[1])))));
    let weak = false;
    let far = tip, side = 0, o = 0, sum = 0, record = 0;
    for (let s = from + tip * 0.5; s > from && sum > record - 12; s -= 0.5) {
      let top = -9, to = o;
      for (const q of [o, o - 0.5, o + 0.5]) if (Math.abs(q) <= 2.5) { const t = evidence(s, q, colour, vary) - (q === o ? 0 : 0.4); if (t > top) { top = t; to = q; } }
      if (top > 0) o = to;
      sum += top;
      if (sum > record) { record = sum; far = Math.round((s - from) * 2); side = o; }
    }
    if (far < tip - 1) { tip = far; weak = true; }
    else {
      side = 0;
      // Unscharfer Rand: Die Spitze liegt dort, wo die Änderung auf die Hälfte gefallen ist.
      const inner = v.slice(tip + 4, tip + 16).sort((x, y) => x - y), level = inner[inner.length >> 1] ?? 0;
      while (tip < run.b && v[tip] < level * 0.5) tip++;
    }
    return { weak, side, tip: from + tip * 0.5, end: from + run.b * 0.5, solid: run.n / 2, v, from };
  };

  let e = extent();
  if (!e) return null;
  for (let round = 0; round < 5; round++) {
    // Achse am vorderen Teil (Spitze und Barrel) nachziehen, der Flight stört dort nicht.
    let sw = 0, ss = 0, so = 0, sss = 0, sso = 0;
    for (let s = e.tip; s <= Math.min(e.end, e.tip + 75); s += 0.5) {
      const c = cross(s, round ? 3 : 4.5);
      if (c.max < LOW) continue;
      const w = Math.min(c.max, 80);
      sw += w; ss += w * s; so += w * c.center; sss += w * s * s; sso += w * s * c.center;
    }
    const det = sw * sss - ss * ss;
    if (!sw || Math.abs(det) < 1e-6) break;
    const slope = Math.max(-0.2, Math.min(0.2, (sw * sso - ss * so) / det)), shift = (so - slope * ss) / sw;
    base = { x: base.x - dir.y * shift, y: base.y + dir.x * shift };
    const l = Math.hypot(1, slope);
    dir = { x: (dir.x - dir.y * slope) / l, y: (dir.y + dir.x * slope) / l };
    const n = extent();
    if (!n) break;
    e = n;
  }
  const tip = { x: base.x + dir.x * e.tip - dir.y * e.side, y: base.y + dir.y * e.tip + dir.x * e.side };
  const length = e.end - e.tip;
  // Wie lang ein 90 mm langes Stück eines senkrecht steckenden Pfeils hier aussehen würde.
  const p90 = lifted(pose, tip, 90), expected = Math.hypot(p90.x - tip.x, p90.y - tip.y);
  const visible = Math.min(1, (RADIUS - Math.min(RADIUS, Math.hypot(tip.x, tip.y))) / expected + 0.15);
  if (length < Math.max(8, 0.35 * expected * visible) || e.solid < 8) return null;
  // Kräftige Kante an der Spitze = genau; schwacher Kontrast = unsicher.
  const i = Math.round((e.tip - e.from) * 2);
  const contrast = Math.max(...e.v.slice(i, i + 7));
  // Blick fast von vorn: Barrel und Flight verdecken die Spitze.
  const hidden = Math.max(0, 1 - tipLength(pose, tip) / 9);
  return { tip, dir, length, side: 0.7 + 5 * hidden, sigma: 6 * hidden + (e.weak ? 2 : contrast > 45 ? 1 : contrast > 28 ? 1.6 : 2.5) };
}

export interface Guess { field: Field; p: number }

/** Wahrscheinlichkeit der Felder rund um die Spitze, wahrscheinlichstes zuerst. */
export function guesses(f: Found, spread = 1, step = 0.25): Guess[] {
  const out: Guess[] = [];
  let total = 0;
  // Entlang der Pfeilachse ist die Spitze unsicherer als quer dazu.
  for (let a = -2.5; a <= 2.5; a += step) for (let c = -2.5; c <= 2.5; c += step) {
    const w = Math.exp(-(a * a + c * c) / 2), l = a * f.sigma * spread, q = c * f.side * spread;
    const field = fieldAt(f.tip.x + f.dir.x * l - f.dir.y * q, f.tip.y + f.dir.y * l + f.dir.x * q);
    const known = out.find((g) => sameField(g.field, field));
    if (known) known.p += w; else out.push({ field, p: w });
    total += w;
  }
  return out.map((g) => ({ field: g.field, p: g.p / total })).sort((x, y) => y.p - x.p);
}
