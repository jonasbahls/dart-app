import { describe, expect, it } from 'vitest';
import { ALL_FIELDS, fieldAt, label, sameField } from '../src/core/board';
import { aimPoint, botTarget, LEVELS, throwAt } from '../src/core/bot';
import { addDart, Dart, dropDart, editDart, newGame, replay, undoToHuman } from '../src/core/game';
import { seeded, simulate } from './sim';

describe('Computergegner', () => {
  it('Zielpunkte liegen im richtigen Feld', () => {
    for (const f of ALL_FIELDS) if (!(f.sector === 25 && f.mult === 1)) {
      const p = aimPoint(f);
      expect(sameField(fieldAt(p.x, p.y), f)).toBe(true);
    }
  });
  it.each(LEVELS)('Level $level spielt etwa Average $average', ({ average, sigma }) => {
    expect(Math.abs(simulate(sigma, 600, seeded(5)).average - average)).toBeLessThan(average * 0.05);
  });
  it('streut um den Zielpunkt', () => {
    const rng = seeded(1), n = 4000, c = aimPoint({ sector: 16, mult: 2 });
    const t = Array.from({ length: n }, () => throwAt({ sector: 16, mult: 2 }, 10, rng));
    const mean = t.reduce((a, d) => a + d.x! - c.x, 0) / n;
    const sd = Math.sqrt(t.reduce((a, d) => a + (d.x! - c.x) ** 2, 0) / n);
    expect(Math.abs(mean)).toBeLessThan(0.6); expect(sd).toBeGreaterThan(9.5); expect(sd).toBeLessThan(10.5);
  });
  it('zielt sinnvoll', () => {
    expect(label(botTarget(501, 3, 'double'))).toBe('T20');
    expect(label(botTarget(40, 3, 'double'))).toBe('D20');
    // Ohne mögliches Finish nie auf ein Feld zielen, das direkt zum Bust führt.
    for (let r = 2; r <= 230; r++) for (const n of [1, 2, 3]) {
      const t = botTarget(r, n, 'double'), left = r - t.sector * t.mult;
      expect(left === 0 ? t.mult === 2 : left >= 2).toBe(true);
    }
  });
  it('Rückgängig springt zur vollständigen Aufnahme des Menschen', () => {
    const d = (n: number): Dart => ({ sector: n, mult: 1 });
    let g = newGame({ start: 501, out: 'double', legsToWin: 1, setsToWin: 1 }, [{ name: 'A' }, { name: 'C', level: 1 }]);
    for (const n of [20, 20, 20, 1, 1, 1, 5]) g = addDart(g, d(n));
    g = undoToHuman(g);
    expect(replay(g)).toMatchObject({ current: 0, dartsLeft: 3 });
    g = undoToHuman(g);
    // Nur die Würfe des Computers sind weg, die eigenen drei Pfeile stehen noch da.
    expect(g.visits).toEqual([[d(20), d(20), d(20)]]);
    expect(replay(g)).toMatchObject({ current: 1, dartsLeft: 3, rest: [441, 501] });
    g = undoToHuman(g);
    expect(replay(g)).toMatchObject({ current: 0, dartsLeft: 1, rest: [461, 501] });
  });
  it('Rückgängig mitten im Wurf des Computers behält eine Korrektur', () => {
    const d = (n: number): Dart => ({ sector: n, mult: 1 });
    let g = newGame({ start: 501, out: 'double', legsToWin: 1, setsToWin: 1 }, [{ name: 'A' }, { name: 'C', level: 1 }]);
    for (const n of [20, 20, 20, 1]) g = addDart(g, d(n));
    g = editDart(g, 0, 1, d(5)).game;
    g = undoToHuman(addDart(g, d(1)));
    expect(g.visits).toEqual([[d(20), d(5), d(20)]]);
    const less = dropDart(g);
    expect(less.visits).toEqual([[d(20), d(5)]]);
    expect(undoToHuman(less).visits).toEqual(g.visits);
    g = undoToHuman(g);
    expect(g.visits).toEqual([[d(20), d(20), d(20)]]);
    g = undoToHuman(g);
    expect(g.visits).toEqual([[d(20), d(20)]]);
  });
});
