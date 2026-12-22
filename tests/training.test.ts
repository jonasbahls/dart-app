import { describe, expect, it } from 'vitest';
import { Mult } from '../src/core/board';
import { canFinish } from '../src/core/checkout';
import { Dart, undo } from '../src/core/game';
import { addTrainingDart, editTrainingDart, newTraining, replayTraining, Training, trainingAnnouncement } from '../src/core/training';
import { seeded } from './sim';

const d = (sector: number, mult: Mult = 1): Dart => ({ sector, mult });
const play = (t: Training, ...darts: Dart[]) => darts.reduce(addTrainingDart, t);
const say = (t: Training) => trainingAnnouncement(t, replayTraining(t));

describe('Training', () => {
  it('Freies Werfen: Summe, Average, Ansage', () => {
    const t = play(newTraining({ kind: 'free' }), d(20, 3), d(20, 3), d(20, 3), d(5));
    expect(replayTraining(t)).toMatchObject({ s180: 1, darts: 4, points: 185, dartsLeft: 2 });
    expect(say(play(newTraining({ kind: 'free' }), d(20), d(5), d(1)))).toBe('26.');
  });
  it('Doppel: 3 Pfeile je Ziel, Quote je Feld', () => {
    const t = play(newTraining({ kind: 'doubles', pick: 'all' }), d(1, 2), d(1), d(1, 2), d(2, 2));
    const s = replayTraining(t);
    expect(s).toMatchObject({ task: 1, hits: 3, darts: 4 });
    expect(s.perTarget.get(1)).toEqual({ hits: 2, darts: 3 });
    expect(s.targets).toEqual([d(2, 2)]);
    expect(say(play(newTraining({ kind: 'doubles', pick: 'all' }), d(1, 2), d(1), d(3)))).toBe('Ein Treffer. Weiter mit Double 2.');
  });
  it('Finish: geschafft, Bust, Ende nach 10 Aufgaben', () => {
    let t: Training = { ...newTraining({ kind: 'finish', range: 'easy' }), tasks: [40, 32, ...Array(8).fill(2)] };
    t = play(t, d(20), d(10, 2));
    expect(say(t)).toBe('Ausgemacht! Nächster Rest: 32.');
    t = play(t, d(20, 3));
    expect(replayTraining(t)).toMatchObject({ task: 2, hits: 1, rest: 2 });
    for (let i = 0; i < 8; i++) t = play(t, d(1, 2));
    expect(replayTraining(t)).toMatchObject({ done: true, hits: 9 });
    expect(play(t, d(1)).visits).toHaveLength(10);
  });
  it('Finish-Aufgaben sind immer lösbar', () => {
    for (const range of ['easy', 'medium', 'hard'] as const) for (let i = 0; i < 50; i++)
      for (const r of newTraining({ kind: 'finish', range }, seeded(i)).tasks) expect(canFinish(r, 3, 'double')).toBe(true);
  });
  it('Around the Clock: nur das aktuelle Ziel zählt', () => {
    let t = play(newTraining({ kind: 'clock', ring: 'any' }), d(1, 3), d(3), d(2));
    expect(replayTraining(t)).toMatchObject({ task: 2, darts: 3 });
    expect(say(t)).toBe('Weiter mit 3.');
    t = editTrainingDart(t, 0, 0, d(5));
    expect(replayTraining(t).task).toBe(0);
    expect(replayTraining(undo(t)).task).toBe(2);
  });
  it('Around the Clock: Ende beim Bull, Varianten', () => {
    let t = newTraining({ kind: 'clock', ring: 'any' });
    for (const n of [...Array(20).keys()]) t = play(t, d(n + 1));
    t = play(t, d(25));
    expect(replayTraining(t)).toMatchObject({ done: true, darts: 21 });
    expect(say(t)).toBe('Geschafft mit 21 Pfeilen!');
    expect(replayTraining(play(newTraining({ kind: 'clock', ring: 'double' }), d(1), d(1, 2))).task).toBe(1);
    expect(newTraining({ kind: 'clock', ring: 'triple' }).tasks).not.toContain(25);
  });
});
