import { describe, expect, it } from 'vitest';
import { awardsOf, dayOf, reached, streak, tasksOf } from '../src/core/awards';
import { makeBackup, missing, readBackup, readSetup } from '../src/core/backup';
import type { Field } from '../src/core/board';
import { addDart, newGame } from '../src/core/game';
import { Entry, entriesOf } from '../src/core/stats';
import { addTrainingDart, newTraining } from '../src/core/training';

const T20: Field = { sector: 20, mult: 3 }, f = (sector: number, mult: 1 | 2 | 3): Field => ({ sector, mult });
const at = (y: number, m: number, d: number, h = 20) => new Date(y, m - 1, d, h).getTime();
const game = (when: number, ...darts: Field[]) => ({ ...darts.reduce(addDart, newGame({ start: 301, out: 'double', legsToWin: 1, setsToWin: 1 }, [{ name: 'A' }])), createdAt: when });
const win = (when: number) => game(when, T20, T20, T20, T20, f(19, 3), f(2, 2));
const entries = (...g: ReturnType<typeof game>[]): Entry[] => entriesOf(g, [], 'A', 'A');

describe('Erfolge', () => {
  it('zählt, was wirklich geworfen wurde', () => {
    const a = new Map(awardsOf(entries(win(at(2026, 3, 1)))).map((x) => [x.id, x]));
    for (const id of ['games1', 'v100', 'v140', 'v180', 'out50', 'out100']) expect(a.get(id)!.done, id).toBe(true);
    for (const id of ['games25', 'win1', 'out130', 'v180x10', 'leg30', 'day3']) expect(a.get(id)!.done, id).toBe(false);
    expect(a.get('games25')).toMatchObject({ value: 1, goal: 25 });
    expect(awardsOf([]).every((x) => !x.done && x.value === 0)).toBe(true);
  });
  it('Serie läuft über Monatsende und Zeitumstellung, reißt bei einer Lücke', () => {
    const e = entries(...[26, 27, 28, 29, 30, 31].map((d) => win(at(2026, 3, d))), win(at(2026, 4, 1)));
    // Sechs Pfeile reichen nicht für einen Tag.
    expect(streak(e, at(2026, 4, 1))).toBe(0);
    const two = [...e, ...e.map((x) => ({ ...x, at: x.at + 1000 }))].sort((x, y) => x.at - y.at);
    expect(streak(two, at(2026, 4, 1, 23))).toBe(7);
    expect(streak(two, at(2026, 4, 2, 1))).toBe(7);
    expect(streak(two, at(2026, 4, 3))).toBe(0);
  });
  it('Tagesaufgaben bleiben den Tag über gleich und wechseln', () => {
    const now = at(2026, 5, 4), day = dayOf(now), old = entries(win(at(2026, 5, 1)));
    const a = tasksOf(old, day), b = tasksOf(entries(win(at(2026, 5, 1)), win(now)), day);
    expect(b.map((t) => t.text)).toEqual(a.map((t) => t.text));
    expect(a.every((t) => t.value === 0)).toBe(true);
    const seen = new Set(Array.from({ length: 40 }, (_, i) => tasksOf([], dayOf(at(2026, 5, 1 + i))).map((t) => t.id).join()));
    expect(seen.size).toBeGreaterThan(12);
    expect([...reached(old, now).keys()]).toContain('v180');
  });
});

describe('Datensicherung', () => {
  const g = win(at(2026, 3, 1));
  let t = newTraining({ kind: 'clock', ring: 'any' }, Math.random, 'A');
  t = addTrainingDart(t, { ...f(1, 1), x: 10.5, y: -80, source: 'camera' });
  const text = makeBackup([g], [t], { speech: true }, { config: g.config, players: [{ name: 'A' }, { name: 'Computer', level: 0 }] });
  it('stellt alles unverändert wieder her', () => {
    const b = readBackup(text);
    expect(b.skipped).toBe(0);
    expect(b.games).toEqual([{ ...g, undo: [] }]); expect(b.trainings).toEqual([{ ...t, undo: [] }]);
    expect(readSetup(b.setup)!.players).toEqual([{ name: 'A' }, { name: 'Computer', level: 0 }]);
  });
  it('lehnt fremde Dateien ab und überspringt beschädigte Einträge', () => {
    for (const s of ['', '{}', '[]', 'null', '{"app":"x","version":1,"games":[],"trainings":[]}']) expect(() => readBackup(s)).toThrow('keine Sicherung');
    expect(() => readBackup(text.replace('"version":1', '"version":9'))).toThrow('neueren Version');
    const o = JSON.parse(text), broken = [null, {}, { ...g, visits: [[{ sector: 21, mult: 1 }]] }, { ...g, players: [] }, { ...g, config: { ...g.config, start: 1e9 } },
      { ...g, visits: [[1, 2, 3, 4]] }, { ...g, id: { a: 1 } }];
    const b = readBackup(JSON.stringify({ ...o, games: [...broken, g], trainings: [{ ...t, options: { kind: 'x' } }, t] }));
    expect(b.games).toHaveLength(1); expect(b.trainings).toHaveLength(1); expect(b.skipped).toBe(broken.length + 1);
    expect(readSetup({ players: 'x' })).toBeNull();
  });
  it('übernimmt nur Fehlendes oder Vollständigeres', () => {
    const short = { ...g, visits: g.visits.slice(0, 1) };
    expect(missing([], [g])).toHaveLength(1);
    expect(missing([g], [g])).toHaveLength(0); expect(missing([g], [short])).toHaveLength(0); expect(missing([short], [g])).toHaveLength(1);
  });
});
