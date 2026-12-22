import { describe, expect, it } from 'vitest';
import { fieldAt, label, SECTORS } from '../src/core/board';
import { CORNERS, fieldInImage, Frame, fromCorners, plausible, refine, rectify } from '../src/vision/calibration';
import { apply, fit, invert, Mat } from '../src/vision/homography';
import { seeded } from './sim';

/** Künstliches Kamerabild einer Scheibe: schräg, verrauscht, Licht von einer Seite. */
function picture(toImage: Mat, width = 700, height = 900, noise = 12): Frame {
  const rng = seeded(3), back = invert(toImage), data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = apply(back, { x, y }), f = fieldAt(p.x, p.y), i = SECTORS.indexOf(f.sector as 20);
    const c = f.sector === 25 ? (f.mult === 2 ? [190, 40, 45] : [40, 130, 60])
      : f.mult === 0 ? (Math.hypot(p.x, p.y) < 226 ? [22, 22, 24] : [200, 198, 192])
      : f.mult === 1 ? (i % 2 ? [205, 180, 145] : [25, 24, 26]) : i % 2 ? [40, 130, 60] : [190, 40, 45];
    const light = 0.55 + (0.45 * x) / width, n = (rng() - 0.5) * 2 * noise;
    c.forEach((v, k) => { data[(y * width + x) * 4 + k] = v * light + n; });
    data[(y * width + x) * 4 + 3] = 255;
  }
  return { data, width, height };
}
const truth = fromCorners([{ x: 380, y: 180 }, { x: 590, y: 520 }, { x: 320, y: 730 }, { x: 120, y: 420 }])!;

describe('Kalibrierung', () => {
  it('Homographie: hin und zurück', () => {
    const q = apply(invert(truth), apply(truth, { x: 33, y: -120 }));
    expect(q.x).toBeCloseTo(33, 6); expect(q.y).toBeCloseTo(-120, 6);
    expect(fit([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }], CORNERS.map((c) => c.mm))).toBeNull();
  });
  it('die vier Punkte liegen an den genannten Feldgrenzen', () => {
    for (const c of CORNERS) {
      const at = (d: number) => { const a = ((c.deg + d) * Math.PI) / 180; return fieldAt(166 * Math.sin(a), -166 * Math.cos(a)).sector; };
      expect([at(-1), at(1)].sort()).toEqual([...c.between].sort());
    }
  });
  it('lehnt falsche Reihenfolge ab', () => {
    const p = CORNERS.map((c) => apply(truth, c.mm));
    expect(plausible(p)).toBe(true);
    expect(plausible([p[0], p[2], p[1], p[3]])).toBe(false);
    expect(plausible([p[3], p[2], p[1], p[0]])).toBe(false);
  });
  const image = picture(truth);
  it('gleicht ungenaues Tippen aus', () => {
    const rng = seeded(8);
    for (let k = 0; k < 4; k++) {
      const taps = CORNERS.map((c) => { const p = apply(truth, c.mm); return { x: p.x + (rng() - 0.5) * 14, y: p.y + (rng() - 0.5) * 14 }; });
      const r = refine(image, fromCorners(taps)!);
      expect(r.ok).toBe(true); expect(r.error).toBeLessThan(0.7);
      for (const c of CORNERS) {
        const q = apply(invert(truth), apply(r.toImage, c.mm));
        expect(Math.hypot(q.x - c.mm.x, q.y - c.mm.y)).toBeLessThan(0.7);
      }
    }
  });
  it('verkraftet auch grobes Tippen (12 mm daneben)', () => {
    for (let k = 0; k < 8; k++) {
      const taps = CORNERS.map((c, i) => { const a = i * 2.4 + k * 0.8; return apply(truth, { x: c.mm.x + 12 * Math.cos(a), y: c.mm.y + 12 * Math.sin(a) }); });
      const r = refine(image, fromCorners(taps)!);
      expect(r.ok).toBe(true); expect(r.error).toBeLessThan(0.7);
    }
  });
  it('meldet, wenn um ein Feld versetzt getippt wurde oder keine Scheibe da ist', () => {
    const shifted = CORNERS.map((c) => { const a = ((c.deg + 18) * Math.PI) / 180; return apply(truth, { x: 170 * Math.sin(a), y: -170 * Math.cos(a) }); });
    expect(refine(image, fromCorners(shifted)!).ok).toBe(false);
    const grey: Frame = { width: 700, height: 900, data: new Uint8ClampedArray(700 * 900 * 4).fill(120) };
    expect(refine(grey, truth).ok).toBe(false);
  });
  it('findet Felder im Bild und entzerrt', () => {
    expect(label(fieldInImage(truth, apply(truth, { x: 0, y: -103 })))).toBe('T20');
    const px = rectify(image, truth, 200), at = (x: number, y: number) => [...px.slice((y * 200 + x) * 4, (y * 200 + x) * 4 + 3)];
    const [r, g] = at(100, 48); // T20, rot
    expect(r).toBeGreaterThan(g * 2);
  });
});
