import { beforeAll, describe, expect, it } from 'vitest';
// @ts-ignore Node-Modul, nur im Test
import { createRequire } from 'module';
import { fieldAt, label, SECTORS } from '../src/core/board';
import { addDarts, findDoubt, newGame, replay } from '../src/core/game';
import type { Frame } from '../src/vision/calibration';
import { apply, invert, Mat, Pt } from '../src/vision/homography';
import { Motion, Settle } from '../src/vision/motion';
import { cameraPose, lifted, Pose } from '../src/vision/pose';
import { Look, Tracker } from '../src/vision/tracker';
import { seeded } from './sim';

const W = 900, H = 1000;
/** Lochkamera an Position (x, y, z) in mm vor der Scheibe, auf die Mitte gerichtet. */
function camera(x: number, y: number, z: number, f = 1000): Mat {
  const l = Math.hypot(x, y, z), n = [-x / l, -y / l, -z / l];
  const up = [0, 1, 0], dot = up[1] * n[1], v0 = up.map((u, i) => u - dot * n[i]), vl = Math.hypot(...v0), v = v0.map((u) => u / vl);
  const u = [v[1] * n[2] - v[2] * n[1], v[2] * n[0] - v[0] * n[2], v[0] * n[1] - v[1] * n[0]];
  // Bildachsen: x nach rechts, y nach unten.
  const s = u[0] < 0 ? -1 : 1;
  const row = (a: number[], c: number, k: number) => [k * a[0] + c * n[0], k * a[1] + c * n[1], c * l];
  const m = [...row(u, W / 2, s * f), ...row(v, H / 2, f), n[0], n[1], l];
  return m.map((q) => q / l);
}
let truth: Mat, pose: Pose, back: Mat;
const place = (m: Mat) => { truth = m; pose = cameraPose(m, W, H); back = invert(m); };
place(camera(480, 0, 540));

function segment(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
/** Künstliches Kamerabild mit steckenden Pfeilen (dunkle Spitze und Barrel, heller Flight). */
function picture(darts: Pt[], { light = 1, seed = 1, hand = false } = {}): Frame {
  const rng = seeded(seed), data = new Uint8ClampedArray(W * H * 4), m: Mat = back;
  const parts = darts.map((d) => [0, 30, 85, 150].map((h) => lifted(pose, d, h)));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = apply(m, { x, y }), f = fieldAt(p.x, p.y), i = SECTORS.indexOf(f.sector as 20);
    let c = f.sector === 25 ? (f.mult === 2 ? [190, 40, 45] : [40, 130, 60])
      : f.mult === 0 ? (Math.hypot(p.x, p.y) < 226 ? [22, 22, 24] : [150, 148, 142])
      : f.mult === 1 ? (i % 2 ? [205, 180, 145] : [25, 24, 26]) : i % 2 ? [40, 130, 60] : [190, 40, 45];
    for (const [a, b, e, g] of parts) {
      if (segment(p, e, g) < 9) c = [170, 165, 160];
      if (segment(p, b, e) < 3.5) c = [75, 70, 68];
      if (segment(p, a, b) < 1.4) c = [62, 55, 50];
    }
    if (hand && Math.hypot(p.x + 60, p.y - 40) < 95) c = [200, 150, 125];
    const k = (y * W + x) * 4, n = (rng() - 0.5) * 8;
    c.forEach((v, q) => { data[k + q] = v * light + n; });
    data[k + 3] = 255;
  }
  return { data, width: W, height: H };
}
const A = { x: 5, y: -130 }, B = { x: -80, y: 90 }, C = { x: 70, y: 60 };
const fields = (l: Look) => (l.kind === 'darts' ? l.darts.map((d) => label(d.guesses[0].field)) : l.kind);

describe('Pfeilerkennung', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let cv: any;
  beforeAll(async () => { cv = await createRequire(import.meta.url)('@techstark/opencv-js'); }, 30000);

  it('kennt die Lage der Kamera', () => {
    expect(pose.distance).toBeCloseTo(540, 0); expect(pose.foot.x).toBeCloseTo(480, 0); expect(pose.foot.y).toBeCloseTo(0, 0);
    expect(lifted(pose, A, 0)).toEqual(A);
  });
  it('erkennt drei Pfeile nacheinander, ignoriert Hand und Licht, merkt das Ziehen', () => {
    const t = new Tracker(cv, truth);
    expect(t.look(picture([])).kind).toBe('ready');
    expect(t.look(picture([], { seed: 2, light: 0.9 })).kind).toBe('same');
    const first = t.look(picture([A], { seed: 3 }));
    expect(fields(first)).toEqual([label(fieldAt(A.x, A.y))]);
    if (first.kind === 'darts') expect(Math.hypot(first.darts[0].found.tip.x - A.x, first.darts[0].found.tip.y - A.y)).toBeLessThan(3);
    expect(t.look(picture([A], { seed: 4, hand: true })).kind).toBe('blocked');
    expect(fields(t.look(picture([A, B], { seed: 5, light: 1.1 })))).toEqual([label(fieldAt(B.x, B.y))]);
    expect(fields(t.look(picture([A, B, C], { seed: 6 })))).toEqual([label(fieldAt(C.x, C.y))]);
    expect(t.count).toBe(3);
    expect(t.look(picture([A, B], { seed: 7 }), false).kind).toBe('removed');
    expect(t.look(picture([], { seed: 8 }), false).kind).toBe('cleared');
    expect(t.count).toBe(0);
  }, 30000);
  it('meldet nach dem Schalten der Lampe keine Pfeile und merkt danach das Ziehen', () => {
    const t = new Tracker(cv, truth), a = { x: -40, y: -90 }, b = { x: 60, y: 40 };
    t.look(picture([]));
    expect(t.relit(picture([], { light: 1.4 })).kind).toBe('ready');
    expect(t.look(picture([a], { light: 1.4 })).kind).toBe('darts');
    expect(t.relit(picture([a], { light: 0.8 })).kind).toBe('same');
    for (let i = 0; i < 2; i++) expect(t.look(picture([a], { light: 0.8, seed: i + 2 })).kind).toBe('same');
    expect(t.look(picture([a, b], { light: 0.8 })).kind).toBe('darts');
    expect(t.count).toBe(2);
    expect(t.look(picture([], { light: 0.8 }), false).kind).toBe('cleared');
    t.look(picture([a], { light: 0.8 }));
    expect(t.relit(picture([], { light: 1.4 })).kind).toBe('cleared');
    expect(t.count).toBe(0);
  }, 30000);

  it('zählt einen von Hand eingetragenen Pfeil nicht noch einmal', () => {
    const t = new Tracker(cv, truth);
    t.look(picture([]));
    expect(t.look(picture([A], { hand: true, seed: 2 }), true, true).kind).toBe('blocked');
    expect(t.look(picture([A], { seed: 3 }), true, true).kind).toBe('same');
    expect(t.count).toBe(1);
    expect(t.look(picture([A], { seed: 4 })).kind).toBe('same');
    expect(fields(t.look(picture([A, B], { seed: 5 })))).toEqual([label(fieldAt(B.x, B.y))]);
  }, 30000);
  it('merkt das Ziehen auch, wenn sofort der nächste Pfeil steckt', () => {
    const t = new Tracker(cv, truth), D = { x: -60, y: -100 };
    [[], [A], [A, B], [A, B, C]].forEach((d, i) => t.look(picture(d, { seed: i + 1 })));
    expect(t.count).toBe(3);
    // Fast dieselbe Stelle wie vorher und eine ganz andere.
    for (const next of [{ x: A.x + 3, y: A.y - 4 }, D]) {
      expect(t.look(picture([next], { seed: 8 }), false).kind).toBe('cleared');
      expect(fields(t.look(picture([next], { seed: 9 })))).toEqual([label(fieldAt(next.x, next.y))]);
      expect(t.count).toBe(1);
    }
  }, 40000);
  it('hält die Scheibe nicht für leer, solange ein Pfeil steckt', () => {
    const t = new Tracker(cv, truth);
    [[], [A], [A, B], [A, B, C]].forEach((d, i) => t.look(picture(d, { seed: i + 1 })));
    expect(t.look(picture([B], { seed: 6 }), false).kind).toBe('removed');
    expect(t.look(picture([B], { seed: 7 }), false).kind).toBe('same');
    expect(t.look(picture([B], { seed: 8, hand: true }), false).kind).toBe('blocked');
    expect(t.count).toBe(1);
    expect(t.look(picture([], { seed: 9 }), false).kind).toBe('cleared');
  }, 40000);
  it('fragt nach, wenn die Spitze am Draht steckt', () => {
    const t = new Tracker(cv, truth), a = (9 * Math.PI) / 180, p = { x: 130 * Math.sin(a), y: -130 * Math.cos(a) };
    t.look(picture([]));
    const l = t.look(picture([p], { seed: 2 }));
    expect(l.kind).toBe('darts');
    if (l.kind === 'darts') {
      expect(l.darts[0].sure).toBe(false);
      expect(l.darts[0].guesses.slice(0, 2).map((g) => g.field.sector).sort()).toEqual([1, 20]);
    }
  }, 30000);
});

describe('Bewegung und unsichere Pfeile', () => {
  it('wartet, bis die Helligkeit nach dem Schalten ruhig ist', () => {
    const s = new Settle(), at = (v: number) => new Uint8ClampedArray(64).fill(v);
    expect(s.wait(at(100), 5000)).toBe(false);
    s.start(5200);
    let t = 5200;
    for (; t < 7600; t += 130) expect(s.wait(at(100 + (t - 5200) / 40), t)).toBe(true);
    let n = 0; while (s.wait(at(160), t)) { t += 130; n++; }
    expect(n).toBeGreaterThan(3); expect(n).toBeLessThan(10);
  });

  it('unterscheidet Bewegung von Lichtwechsel', () => {
    const m = new Motion(), img = (g: number, blob: boolean) => {
      const d = new Uint8ClampedArray(100 * 100 * 4);
      for (let i = 0; i < 10000; i++) d.fill((blob && i % 100 < 8 && i < 800 ? 220 : 90 + (i % 7) * 5) * g, i * 4, i * 4 + 3);
      return d;
    };
    expect(m.push(img(1, false))).toBe(true);
    expect(m.push(img(1, false))).toBe(false);
    expect(m.push(img(1.2, false))).toBe(false);
    expect(m.push(img(1.2, true))).toBe(true);
  });
  it('findet den offenen Zweifel und verteilt Pfeile nicht über das Ende der Aufnahme', () => {
    const g = newGame({ start: 501, out: 'double', legsToWin: 1, setsToWin: 1 }, [{ name: 'A' }, { name: 'B' }]);
    const d = { sector: 20, mult: 1 as const }, n = addDarts(g, [d, { ...d, maybe: [d] }, d, d]);
    expect(replay(n).visits).toHaveLength(1);
    expect(findDoubt(n.visits)).toMatchObject({ visit: 0, dart: 1 });
    expect(findDoubt(g.visits)).toBeNull();
  });
});
