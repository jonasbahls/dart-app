import { describe, expect, it } from 'vitest';
import { Field, MISS } from '../src/core/board';
import { addDart, Game, newGame } from '../src/core/game';
import { averageOf, density, entriesOf, fieldCounts, playersOf, summarize } from '../src/core/stats';
import { addTrainingDart, newTraining } from '../src/core/training';

const T20: Field = { sector: 20, mult: 3 }, D20: Field = { sector: 20, mult: 2 }, S1: Field = { sector: 1, mult: 1 };
const play = (g: Game, ...d: Field[]) => d.reduce(addDart, g);
const config = { start: 301 as const, out: 'double' as const, legsToWin: 1, setsToWin: 1 };

describe('Statistik', () => {
  // Anna: 180, dann 121 mit T20 T19 D2; Computer wirft dazwischen.
  const won = play(newGame(config, [{ name: 'Anna' }, { name: 'Computer 3', level: 3 }]), T20, T20, T20, S1, S1, S1, T20, { sector: 19, mult: 3 }, { sector: 2, mult: 2 });
  const open = play(newGame(config, [{ name: 'Anna' }, { name: 'Ben' }]), S1, S1, MISS, T20);
  it('wertet nur die Pfeile des Spielers', () => {
    const e = entriesOf([won, open], [], 'Anna', 'Anna');
    expect(e).toHaveLength(2);
    expect(e[0]).toMatchObject({ won: true, finished: true, highFinish: 121, s180: 1, doubleHits: 1, doubleAttempts: 1 });
    expect(e[0].throws).toHaveLength(6);
    expect(averageOf(e[0])).toBeCloseTo(150.5);
    expect(e[1]).toMatchObject({ won: null, finished: false });
    const s = summarize(e);
    expect(s).toMatchObject({ matches: 1, wins: 1, s180: 1, highFinish: 121 });
    expect(s.average).toBeCloseTo((303 / 9) * 3);
  });
  it('lässt den Computer aus der Spielerliste und ordnet Trainings zu', () => {
    expect(playersOf([won, open], 'Anna')).toEqual(['Anna', 'Ben']);
    let t = newTraining({ kind: 'doubles', pick: 20 }, Math.random, 'Ben');
    for (const d of [D20, S1, S1]) t = addTrainingDart(t, d);
    const [b] = entriesOf([], [t], 'Ben', 'Anna');
    expect(b).toMatchObject({ kind: 'training', scored: null, doubleHits: 1, doubleAttempts: 3 });
    expect(entriesOf([], [t], 'Anna', 'Anna')).toHaveLength(0);
    expect(entriesOf([], [{ ...t, player: undefined }], 'Anna', 'Anna')).toHaveLength(1);
  });
  it('zählt Felder und berechnet die Trefferdichte', () => {
    expect(fieldCounts([T20, S1, T20]).map((c) => c.n)).toEqual([2, 1]);
    const d = density([{ x: 0, y: -103 }, { x: 0, y: -103 }, { x: 100, y: 0 }], 200, 200, 6);
    const at = (x: number, y: number) => d[Math.floor((y + 200) / 2) * 200 + Math.floor((x + 200) / 2)];
    expect(at(0, -103)).toBeGreaterThan(0.95); expect(at(100, 0)).toBeCloseTo(0.5, 1); expect(at(-100, 0)).toBe(0);
    expect(density([], 10, 200, 6).every((v) => v === 0)).toBe(true);
  });
  it('kommt mit leeren Daten zurecht', () => {
    expect(summarize([])).toMatchObject({ average: null, doubles: null, bestLeg: 0, highFinish: 0 });
  });
});
