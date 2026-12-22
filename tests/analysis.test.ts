import { describe, expect, it } from 'vitest';
import { form, liveAverage, opponentAverage, START_AVERAGE } from '../src/core/adapt';
import { analyse, makePlan, unitDone } from '../src/core/analysis';
import { Field, sameField } from '../src/core/board';
import { botTarget, LEVELS, Rng, throwAt } from '../src/core/bot';
import { addDart, Dart, Game, newGame, replay } from '../src/core/game';
import { chance, finishChance, sigmaFor } from '../src/core/skill';
import { entriesOf } from '../src/core/stats';
import { addTrainingDart, newTraining } from '../src/core/training';
import { seeded } from './sim';

const config = { start: 501 as const, out: 'double' as const, legsToWin: 1, setsToWin: 1 };
type Aim = (t: Field, rng: Rng, nth: number) => Dart;
function games(n: number, aim: Aim, seed = 1): Game[] {
  const rng = seeded(seed);
  return Array.from({ length: n }, (_, k) => {
    let g = newGame(config, [{ name: 'A' }]);
    for (let s = replay(g); s.winner === null; s = replay(g)) g = addDart(g, aim(botTarget(s.rest[0], s.dartsLeft, 'double'), rng, 3 - s.dartsLeft));
    return { ...g, createdAt: k };
  });
}
const even = (sigma: number): Aim => (t, rng) => throwAt(t, sigma, rng);

describe('Vergleichswerte', () => {
  it('Average und Streuung passen zu den Stufen des Computers', () => {
    for (const l of LEVELS) expect(sigmaFor(l.average)).toBeCloseTo(l.sigma, 5);
    expect(sigmaFor(37)).toBeLessThan(25.3); expect(sigmaFor(37)).toBeGreaterThan(20.2);
    expect(Number.isFinite(sigmaFor(0)) && Number.isFinite(sigmaFor(170))).toBe(true);
  });
  it('berechnete Chancen stimmen mit gewürfelten überein', () => {
    const rng = seeded(4), D16: Field = { sector: 16, mult: 2 }, n = 20000;
    let hit = 0, out = 0;
    for (let i = 0; i < n; i++) if (sameField(throwAt(D16, 15, rng), D16)) hit++;
    expect(chance(D16, 15, (f) => sameField(f, D16))).toBeCloseTo(hit / n, 1.7);
    for (let i = 0; i < 5000; i++) {
      let left = 60;
      for (let d = 3; d > 0 && left > 1; d--) { const f = throwAt(botTarget(left, d, 'double'), 15, rng); left -= f.sector * f.mult; if (!left) { if (f.mult === 2) out++; break; } }
    }
    expect(Math.abs(finishChance(60, 3, 15, 'double') - out / 5000)).toBeLessThan(0.02);
    expect(finishChance(169, 3, 15, 'double')).toBe(0);
  });
});

describe('Schwächen-Analyse', () => {
  it('sagt bei wenigen Würfen nichts und liefert trotzdem einen Plan', () => {
    const a = analyse([], [], 'A', 'A');
    expect(a).toMatchObject({ average: null, findings: [] });
    expect(makePlan(a)).toHaveLength(3);
  });
  it('meldet bei ausgeglichenen Spielern selten Schwächen', () => {
    let found = 0;
    for (let s = 1; s <= 12; s++) found += analyse(games(20, even(16), s), [], 'A', 'A').findings.length;
    expect(found).toBeLessThanOrEqual(3);
  });
  it('erkennt schwache Doppel und plant sie zuerst', () => {
    const a = analyse(games(25, (t, rng) => throwAt(t, t.mult === 2 ? 38 : 13, rng)), [], 'A', 'A');
    expect(a.skills.find((s) => s.id === 'doubles')!.verdict).toBe('weak');
    expect(a.findings.some((f) => f.unit.options.kind === 'doubles')).toBe(true);
    expect(makePlan(a).some((u) => u.options.kind === 'doubles')).toBe(true);
  });
  it('erkennt den abfallenden dritten Pfeil', () => {
    const a = analyse(games(25, (t, rng, nth) => throwAt(t, nth === 2 ? 45 : 11, rng)), [], 'A', 'A');
    expect(a.findings.map((f) => f.title)).toContain('Dein dritter Pfeil fällt ab');
  });
  it('erkennt die Richtung einer verschobenen Gruppe', () => {
    const right: Aim = (t, rng) => { const d = throwAt(t, 13, rng); return t.mult === 3 && t.sector === 20 ? { ...throwAt({ sector: 20, mult: 3 }, 0, rng), ...shift(d, 14) } : d; };
    const a = analyse(games(15, right), [], 'A', 'A');
    expect(a.findings.map((f) => f.title)).toContain('Du wirfst auf die 20 meist rechts');
  });
  it('hakt eine Übung nach passendem Training ab', () => {
    let t = newTraining({ kind: 'doubles', pick: 16 }, Math.random, 'A');
    const u = { title: '', why: '', goal: '', options: { kind: 'doubles' as const, pick: 16 } };
    for (let i = 0; i < 29; i++) t = addTrainingDart(t, { sector: 16, mult: 1 });
    expect(unitDone(u, [t], 'A', 'A', 0)).toBe(false);
    t = addTrainingDart(t, { sector: 16, mult: 2 });
    expect(unitDone(u, [t], 'A', 'A', 0)).toBe(true);
    expect(unitDone(u, [t], 'A', 'A', Date.now() + 9)).toBe(false);
    expect(unitDone({ ...u, options: { kind: 'doubles', pick: 8 } }, [t], 'A', 'A', 0)).toBe(false);
  });
});

import { fieldAt } from '../src/core/board';
const shift = (d: Dart, mm: number): Dart => ({ ...fieldAt(d.x! + mm, d.y!), x: d.x! + mm, y: d.y });

describe('Computer passt sich an', () => {
  it('beginnt bei der Form des Spielers und reagiert auf Siege und Niederlagen', () => {
    const e = entriesOf(games(12, even(16.2)), [], 'A', 'A'), own = form(e)!;
    expect(own).toBeGreaterThan(43); expect(own).toBeLessThan(57);
    expect(opponentAverage(e)).toBeCloseTo(own);
    const duel = (won: boolean) => opponentAverage(e.map((x) => ({ ...x, won, adaptive: true })))!;
    expect(duel(true)).toBeCloseTo(own * 1.32); expect(duel(false)).toBeCloseTo((own / 1.12) * 0.68);
    expect(opponentAverage([])).toBeNull();
  });
  it('ändert die Stärke nur zwischen den Legs', () => {
    let g = newGame({ ...config, legsToWin: 3 }, [{ name: 'A' }, { name: 'C', level: 0 }]);
    const rng = seeded(2), now = () => liveAverage(g, replay(g), 1);
    expect(now()).toBe(START_AVERAGE);
    let legs = 0;
    while (legs < 1) { const s = replay(g), left = replay(g).current; expect(now()).toBe(START_AVERAGE);
      g = addDart(g, throwAt(botTarget(s.rest[left], s.dartsLeft, 'double'), left ? 30 : 8, rng)); legs = replay(g).legs[0] + replay(g).legs[1]; }
    expect(now()).toBeGreaterThan(START_AVERAGE + 10);
  });
});
