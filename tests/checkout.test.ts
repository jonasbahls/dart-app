import { describe, expect, it } from 'vitest';
import { bestCheckout, canFinish } from '../src/core/checkout';
import { ALL_FIELDS, isDouble, label, points } from '../src/core/board';

const way = (rest: number, darts = 3, fav?: number) =>
  bestCheckout(rest, darts, 'double', fav)?.map(label).join(' ') ?? null;

describe('Finish-Wege', () => {
  it('kennt die unmöglichen Finishes bei Double Out', () => {
    const impossible = [];
    for (let r = 2; r <= 170; r++) if (!canFinish(r, 3, 'double')) impossible.push(r);
    expect(impossible).toEqual([159, 162, 163, 165, 166, 168, 169]);
    expect(canFinish(1, 3, 'double')).toBe(false);
    expect(canFinish(171, 3, 'double')).toBe(false);
  });
  it('jeder Weg ergibt genau den Rest und endet auf Doppel', () => {
    for (const fav of [undefined, 16, 20, 25, 7])
      for (let darts = 1; darts <= 3; darts++)
        for (let r = 2; r <= 170; r++) {
          const w = bestCheckout(r, darts, 'double', fav);
          if (!w) continue;
          expect(w.length).toBeLessThanOrEqual(darts);
          expect(w.reduce((s, f) => s + points(f), 0)).toBe(r);
          expect(isDouble(w[w.length - 1])).toBe(true);
        }
  });
  it('findet mit 2 Pfeilen genau das, was rechnerisch geht', () => {
    for (let r = 2; r <= 170; r++) {
      const possible = ALL_FIELDS.some((d) => isDouble(d) &&
        (points(d) === r || ALL_FIELDS.some((f) => points(f) + points(d) === r)));
      expect(canFinish(r, 2, 'double')).toBe(possible);
    }
  });
  it('schlägt die üblichen Wege vor', () => {
    expect(way(170)).toBe('T20 T20 Bull');
    expect(way(167)).toBe('T20 T19 Bull');
    expect(way(160)).toBe('T20 T20 D20');
    expect(way(110)).toBe('T20 10 D20');
    expect(way(110, 2)).toBe('T20 Bull');
    expect(way(100)).toBe('T20 D20');
    expect(way(60)).toBe('20 D20');
    expect(way(50)).toBe('10 D20');
    expect(way(50, 1)).toBe('Bull');
    expect(way(40)).toBe('D20');
    expect(way(32)).toBe('D16');
    expect(way(99, 2)).toBeNull();
  });
  it('berücksichtigt das Lieblingsdoppel', () => {
    expect(way(56, 3, 20)).toBe('16 D20');
    expect(way(52, 3, 16)).toBe('20 D16');
    expect(way(52, 3, 20)).toBe('12 D20');
  });
  it('Single Out: 180 geht, 179 nicht', () => {
    expect(bestCheckout(180, 3, 'single')!.map(label)).toEqual(['T20', 'T20', 'T20']);
    expect(canFinish(179, 3, 'single')).toBe(false);
    expect(bestCheckout(1, 1, 'single')!.map(label)).toEqual(['1']);
  });
});
