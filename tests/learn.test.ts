import { describe, expect, it } from 'vitest';
import { Field, fieldAt } from '../src/core/board';
import { throwAt } from '../src/core/bot';
import type { Found } from '../src/vision/detect';
import { learn, NONE, Sample, samePlace, shift } from '../src/vision/learn';
import { seeded } from './sim';

const pose = { foot: { x: -450, y: 80 }, distance: 420 };
/** Würfe, deren Spitze um `along`/`across` versetzt und mit Rauschen gefunden wird. */
function samples(n: number, along: number, across: number, noise: number, seed: number): Sample[] {
  const rng = seeded(seed), g = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  return Array.from({ length: n }, (_, i) => {
    const aim: Field = [{ sector: 20, mult: 3 }, { sector: 16, mult: 2 }, { sector: 25, mult: 2 }, { sector: 3, mult: 3 }, { sector: 11, mult: 2 }][i % 5] as Field;
    const t = throwAt(aim, 14, rng), tip = { x: t.x!, y: t.y! }, l = Math.hypot(tip.x - pose.foot.x, tip.y - pose.foot.y);
    const dir = { x: (tip.x - pose.foot.x) / l, y: (tip.y - pose.foot.y) / l };
    const real: Found = { tip, dir, length: 100, sigma: 1.6, side: 0.7 };
    return { found: shift(real, { along: -along + g() * noise, across: -across + g() * noise * 0.4, spread: 1 }), truth: fieldAt(tip.x, tip.y), pose };
  });
}

describe('Lernen aus Testwürfen', () => {
  it('findet einen festen Versatz und verbessert die Quote', () => {
    const l = learn(samples(60, 3, -1, 0.8, 3));
    expect(l.better).toBe(true);
    expect(Math.abs(l.fix.along - 3)).toBeLessThanOrEqual(1); expect(Math.abs(l.fix.across + 1)).toBeLessThanOrEqual(1);
    expect(l.after.right).toBeGreaterThan(l.before.right);
    // Neue Würfe, die nicht zum Lernen dienten.
    const fresh = samples(300, 3, -1, 0.8, 77), hits = (f: typeof NONE) => fresh.filter((s) => { const q = shift(s.found, f).tip, x = fieldAt(q.x, q.y); return x.sector === s.truth.sector && x.mult === s.truth.mult; }).length;
    expect(hits(l.fix)).toBeGreaterThan(hits(NONE) + 15);
  });
  it('ändert nichts bei zu wenigen Würfen', () => {
    expect(learn(samples(20, 3, 0, 0.5, 1)).better).toBe(false);
    expect(learn([]).fix).toEqual(NONE);
  });
  it('gilt nur für denselben Kameraplatz', () => {
    expect(samePlace(pose, { foot: { x: -430, y: 100 }, distance: 440 })).toBe(true);
    expect(samePlace(pose, { foot: { x: 450, y: 80 }, distance: 420 })).toBe(false);
    expect(samePlace(pose, { foot: { x: -450, y: 80 }, distance: 1200 })).toBe(false);
  });
});
