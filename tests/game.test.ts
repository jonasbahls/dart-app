import { describe, expect, it } from 'vitest';
import { Mult } from '../src/core/board';
import { addDart, Config, Dart, editDart, Game, newGame as create, replay, undo } from '../src/core/game';
import { announcement } from '../src/core/announce';

const d = (s: string): Dart => {
  if (s === '0') return { sector: 0, mult: 0 };
  if (s === 'B') return { sector: 25, mult: 2 };
  const mult = (s[0] === 'T' ? 3 : s[0] === 'D' ? 2 : 1) as Mult;
  return { sector: Number(s.replace(/\D/g, '')), mult };
};
const play = (g: Game, s: string) => s.split(' ').reduce((x, t) => addDart(x, d(t)), g);
const newGame = (c: Config, names: string[]) => create(c, names.map((name) => ({ name })));
const cfg = (o: Partial<Config> = {}): Config => ({ start: 501, out: 'double', legsToWin: 1, setsToWin: 1, ...o });
const NINE = 'T20 T20 T20 T20 T20 T20 T20 T19 D12';

describe('Punkte und Bust', () => {
  it('zieht ab und wechselt nach 3 Pfeilen', () => {
    const s = replay(play(newGame(cfg(), ['A', 'B']), 'T20 20 5 T19'));
    expect(s.rest).toEqual([416, 444]);
    expect(s.current).toBe(1); expect(s.dartsLeft).toBe(2);
  });
  it('Neun-Darter gewinnt', () => {
    const s = replay(play(newGame(cfg(), ['A']), NINE));
    expect(s.winner).toBe(0);
    expect(s.stats[0]).toMatchObject({ average: 167, s180: 2, s140: 1, highFinish: 141, bestLeg: 9, doubleAttempts: 1, doubleHits: 1 });
  });
  const at40 = () => play(newGame(cfg({ start: 301 }), ['A', 'B']), 'T20 T20 T20 0 0 0 T20 20 1 0 0 0'); // A: 40
  it.each([
    ['zu viel', 'T20'], ['Rest 1', 'T13'], ['0 ohne Doppel', '20 20'],
  ])('Bust: %s', (_n, darts) => {
    const s = replay(play(at40(), darts));
    expect(s.visits[s.visits.length - 1].result).toBe('bust');
    expect(s.rest[0]).toBe(40); expect(s.current).toBe(1);
  });
  it('Single Out: 0 ohne Doppel gewinnt, Rest 1 ist erlaubt', () => {
    const g = play(newGame(cfg({ start: 301, out: 'single' }), ['A']), 'T20 T20 T20 T20 T20');
    expect(replay(play(g, '1')).winner).toBe(0);
    const h = play(newGame(cfg({ start: 301, out: 'single' }), ['A']), 'T20 T20 T20 T20 20 20 20');
    expect(replay(h).rest[0]).toBe(1);
  });
});

describe('Legs und Sets', () => {
  it('Anwurf wechselt je Leg und je Set', () => {
    let g = newGame(cfg({ start: 301, legsToWin: 2, setsToWin: 2 }), ['A', 'B']);
    const starters = [replay(g).current];
    const win = 'T20 T20 T20 T20 T15 D8'; // 301 = 180 + 121
    for (let i = 0; i < 3; i++) {
      const starter = replay(g).current;
      g = play(g, win.split(' ').slice(0, 3).join(' ') + ' 0 0 0 ' + win.split(' ').slice(3).join(' '));
      expect(replay(g).visits.at(-1)!).toMatchObject({ player: starter, result: 'leg' });
      starters.push(replay(g).current);
    }
    // Leg 1: A, Leg 2: B, Leg 3: A gewinnt Set 1, danach beginnt B Set 2.
    expect(starters).toEqual([0, 1, 0, 1]);
    expect(replay(g).sets).toEqual([1, 0]);
    expect(replay(g).legs).toEqual([0, 0]);
  });
});

describe('Korrektur und Rückgängig', () => {
  it('rechnet frühere Aufnahmen neu', () => {
    const g = play(newGame(cfg(), ['A', 'B']), '20 20 20 1 1 1 5');
    const e = editDart(g, 0, 1, d('T20'));
    expect(e.dropped).toBe(0);
    expect(replay(e.game).rest).toEqual([396, 498]);
    expect(replay(undo(e.game)).rest).toEqual([436, 498]);
    expect(undo(e.game).visits).toEqual(g.visits);
  });
  it('Bust korrigieren: Aufnahme geht weiter', () => {
    const g = play(newGame(cfg({ start: 301 }), ['A', 'B']), 'T20 T20 T20 0 0 0 T20 T20');
    expect(replay(g).current).toBe(1); // 121 - 120 = 1, Bust
    const s = replay(editDart(g, 2, 1, d('20')).game);
    expect(s).toMatchObject({ current: 0, dartsLeft: 1 });
    expect(s.rest[0]).toBe(41);
  });
  it('fehlende Pfeile in alten Aufnahmen zählen 0 und lassen sich nachtragen', () => {
    let g = play(newGame(cfg({ start: 301 }), ['A']), 'T20 T20 T20 T20 T20 5 5 5');
    g = editDart(g, 1, 1, d('20')).game;
    expect(replay(g).rest[0]).toBe(26);
    g = editDart(g, 1, 2, d('1')).game;
    expect(replay(g).rest[0]).toBe(25);
  });
  it('verschobenes Leg-Ende verwirft spätere Aufnahmen und meldet das', () => {
    const g = play(newGame(cfg({ legsToWin: 2 }), ['A']), NINE + ' 20 20 20 5');
    const e = editDart(g, 2, 2, d('12'));
    expect(e.dropped).toBe(2);
    expect(replay(e.game).rest[0]).toBe(12);
    expect(replay(undo(e.game)).rest[0]).toBe(436);
  });
  it('Rückgängig bis zum Anfang', () => {
    let g = play(newGame(cfg(), ['A', 'B']), 'T20 5 1 7');
    for (let i = 0; i < 6; i++) g = undo(g);
    expect(g.visits).toEqual([]);
  });
  it('auch nach Spielende rückgängig', () => {
    const g = undo(play(newGame(cfg(), ['A']), NINE));
    expect(replay(g)).toMatchObject({ winner: null, dartsLeft: 1 });
  });
});

describe('Ansage', () => {
  const say = (g: Game) => announcement(g, replay(g));
  it('sagt Summe, Bust, Rest und Gewinn', () => {
    const g = newGame(cfg({ start: 301 }), ['Anna', 'Ben']);
    expect(say(play(g, '20 5'))).toBeNull();
    expect(say(play(g, '20 5 1'))).toBe('26.');
    expect(say(play(g, 'T20 T20 T20 0 0 0'))).toBe('0. Anna, Rest 121.');
    expect(say(play(g, 'T20 T20 T20 0 0 0 T20 T20'))).toBe('Überworfen!');
    expect(say(play(newGame(cfg(), ['Anna']), NINE))).toContain('Spiel gewonnen');
  });
});
