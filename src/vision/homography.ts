export interface Pt { x: number; y: number }
/** 3x3-Matrix, zeilenweise. Bildet Scheiben-mm auf Bildpixel ab (oder umgekehrt). */
export type Mat = number[];

export function apply(m: Mat, p: Pt): Pt {
  const w = m[6] * p.x + m[7] * p.y + m[8];
  return { x: (m[0] * p.x + m[1] * p.y + m[2]) / w, y: (m[3] * p.x + m[4] * p.y + m[5]) / w };
}

const mul = (a: Mat, b: Mat): Mat =>
  Array.from({ length: 9 }, (_, i) => [0, 1, 2].reduce((s, k) => s + a[Math.floor(i / 3) * 3 + k] * b[k * 3 + (i % 3)], 0));

export function invert(m: Mat): Mat {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = c * h - b * i, C = b * f - c * e;
  const det = a * A + d * B + g * C;
  return [A, B, C, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / det);
}

/** Verschiebt und skaliert Punkte um den Ursprung, damit die Rechnung stabil bleibt. */
function normalizer(p: Pt[]): Mat {
  const cx = p.reduce((s, q) => s + q.x, 0) / p.length, cy = p.reduce((s, q) => s + q.y, 0) / p.length;
  const k = 1 / (p.reduce((s, q) => s + Math.hypot(q.x - cx, q.y - cy), 0) / p.length || 1);
  return [k, 0, -k * cx, 0, k, -k * cy, 0, 0, 1];
}

/** Homographie aus mindestens 4 Punktpaaren (kleinste Quadrate), null wenn nicht lösbar. */
export function fit(src: Pt[], dst: Pt[]): Mat | null {
  if (src.length < 4) return null;
  const ns = normalizer(src), nd = normalizer(dst);
  const M = Array.from({ length: 8 }, () => new Array<number>(9).fill(0));
  src.forEach((s0, i) => {
    const s = apply(ns, s0), d = apply(nd, dst[i]);
    for (const row of [
      [s.x, s.y, 1, 0, 0, 0, -s.x * d.x, -s.y * d.x, d.x],
      [0, 0, 0, s.x, s.y, 1, -s.x * d.y, -s.y * d.y, d.y],
    ]) for (let r = 0; r < 8; r++) for (let c = 0; c < 9; c++) M[r][c] += row[r] * row[c];
  });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-10) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 8; r++) if (r !== c) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k < 9; k++) M[r][k] -= f * M[c][k];
    }
  }
  const h = [...M.map((row, i) => row[8] / row[i]), 1];
  const out = mul(invert(nd), mul(h, ns));
  return out.every(Number.isFinite) ? out.map((v) => v / out[8]) : null;
}
