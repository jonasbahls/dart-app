import { Field, isDouble, points } from './board';
import { canFinish, OutRule } from './checkout';

/*
 * Gespeichert wird nur, was geworfen wurde. Rest, Bust, Legs, Sets und Statistik
 * werden daraus jedes Mal neu berechnet. So stimmt nach einer Korrektur alles.
 */

export interface Dart extends Field {
  /** Trefferpunkt in mm, falls bekannt (für die Heatmap). */
  x?: number; y?: number;
  source?: 'keys' | 'tap' | 'camera' | 'bot';
  /** Kamera war unsicher: mögliche Felder, bis der Spieler bestätigt hat. */
  maybe?: Field[];
}

/** level gesetzt = Computergegner, 0 = passt sich an. average: dessen Stärke zu Spielbeginn. */
export interface Player { id: string; name: string; level?: number; average?: number }
export type NewPlayer = Omit<Player, 'id'>;

export interface Config {
  start: 301 | 501 | 701;
  out: OutRule;
  legsToWin: number;
  setsToWin: number;
}

/** null = Pfeil wurde nicht erfasst (kann nach Korrekturen vorkommen), zählt 0. */
export type Visit = (Dart | null)[];

export interface Game {
  id: string;
  createdAt: number;
  config: Config;
  players: Player[];
  visits: Visit[];
  undo: UndoStep[];
}

export type UndoStep = 'dart' | { visits: Visit[] };

export type VisitResult = 'open' | 'normal' | 'bust' | 'leg';

export interface VisitInfo {
  index: number;
  player: number;
  set: number; leg: number; // ab 1
  before: number; after: number;
  scored: number; // gewertete Punkte, bei Bust 0
  used: number;   // Zahl der gewerteten Pfeile
  result: VisitResult;
  wonSet: boolean; wonMatch: boolean;
}

export interface PlayerStats {
  points: number; darts: number; average: number;
  first9: number;
  s100: number; s140: number; s180: number;
  best: number; highFinish: number;
  doubleAttempts: number; doubleHits: number;
  bestLeg: number;
}

export interface State {
  rest: number[]; legs: number[]; sets: number[];
  current: number; dartsThrown: number; dartsLeft: number;
  set: number; leg: number;
  winner: number | null;
  visits: VisitInfo[];
  stats: PlayerStats[];
}

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function newGame(config: Config, players: NewPlayer[]): Game {
  return {
    id: newId(), createdAt: Date.now(), config,
    players: players.map((p) => ({ ...p, id: newId() })),
    visits: [], undo: [],
  };
}

/** Wertet eine Aufnahme aus. */
export function scoreVisit(before: number, darts: Visit, out: OutRule):
  { after: number; used: number; result: 'open' | 'normal' | 'bust' | 'leg' } {
  let rest = before;
  for (let i = 0; i < Math.min(3, darts.length); i++) {
    const d = darts[i];
    if (!d) continue;
    rest -= points(d);
    if (rest === 0 && (out === 'single' || isDouble(d))) return { after: 0, used: i + 1, result: 'leg' };
    if (rest <= 0 || (out === 'double' && rest === 1)) return { after: before, used: i + 1, result: 'bust' };
  }
  return { after: rest, used: Math.min(3, darts.length), result: darts.length >= 3 ? 'normal' : 'open' };
}

export function replay(game: Game): State {
  const { config, players, visits } = game;
  const n = players.length;
  const fill = () => players.map(() => 0);
  const rest = players.map(() => config.start as number);
  const legs = fill(), sets = fill(), legDarts = fill(), legVisits = fill();
  const f9pts = fill(), f9darts = fill();
  const stats: PlayerStats[] = players.map(() => ({
    points: 0, darts: 0, average: 0, first9: 0, s100: 0, s140: 0, s180: 0,
    best: 0, highFinish: 0, doubleAttempts: 0, doubleHits: 0, bestLeg: 0,
  }));
  const infos: VisitInfo[] = [];
  let set = 1, leg = 1, setStarter = 0, current = 0;
  let winner: number | null = null;
  let dartsThrown = 0;

  visits.forEach((visit, index) => {
    if (winner !== null) return;
    const p = current;
    const before = rest[p];
    const isLast = index === visits.length - 1;
    // Liegt schon eine spätere Aufnahme vor, ist diese beendet, auch wenn Pfeile fehlen.
    const darts: Visit = isLast ? visit : [...visit, null, null, null].slice(0, 3);
    const r = scoreVisit(before, darts, config.out);
    const scored = before - r.after;
    const s = stats[p];

    if (config.out === 'double') {
      let left = before;
      for (let i = 0; i < r.used; i++) {
        const d = darts[i];
        if (!d) continue;
        if (canFinish(left, 1, 'double')) s.doubleAttempts++;
        left -= points(d);
      }
      if (r.result === 'leg') s.doubleHits++;
    }

    s.points += scored;
    s.darts += r.used;
    legDarts[p] += r.used;
    if (legVisits[p] < 3) { f9pts[p] += scored; f9darts[p] += r.used; }
    if (r.result !== 'open') {
      legVisits[p]++;
      s.best = Math.max(s.best, scored);
      if (scored === 180) s.s180++;
      else if (scored >= 140) s.s140++;
      else if (scored >= 100) s.s100++;
    }
    rest[p] = r.after;

    const info: VisitInfo = {
      index, player: p, set, leg, before, after: r.after, scored, used: r.used,
      result: r.result, wonSet: false, wonMatch: false,
    };
    infos.push(info);

    if (r.result === 'open') { dartsThrown = r.used; return; }
    dartsThrown = 0;

    if (r.result === 'leg') {
      s.highFinish = Math.max(s.highFinish, before);
      s.bestLeg = s.bestLeg ? Math.min(s.bestLeg, legDarts[p]) : legDarts[p];
      legs[p]++;
      if (legs[p] >= config.legsToWin) {
        info.wonSet = true;
        sets[p]++;
        if (sets[p] >= config.setsToWin) { info.wonMatch = true; winner = p; return; }
        legs.fill(0);
        set++; leg = 1;
        setStarter = (setStarter + 1) % n;
      } else leg++;
      rest.fill(config.start);
      legDarts.fill(0); legVisits.fill(0);
      current = (setStarter + leg - 1) % n;
    } else current = (p + 1) % n;
  });

  stats.forEach((s, i) => {
    s.average = s.darts ? (s.points / s.darts) * 3 : 0;
    s.first9 = f9darts[i] ? (f9pts[i] / f9darts[i]) * 3 : 0;
  });

  return {
    rest, legs, sets, current, dartsThrown, dartsLeft: 3 - dartsThrown,
    set, leg, winner, visits: infos, stats,
  };
}

export const pushUndo = (game: { undo: UndoStep[] }, step: UndoStep): UndoStep[] => {
  const all = [...game.undo, step];
  // Korrekturen speichern den ganzen Stand, deshalb nur die letzten 30 davon behalten.
  const edits = all.filter((u) => u !== 'dart').length;
  if (edits <= 30) return all;
  return all.slice(all.findIndex((u) => u !== 'dart') + 1);
};

export function addDart(game: Game, dart: Dart): Game {
  const state = replay(game);
  if (state.winner !== null) return game;
  const last = state.visits[state.visits.length - 1];
  const visits = last?.result === 'open'
    ? [...game.visits.slice(0, -1), [...game.visits[game.visits.length - 1], dart]]
    : [...game.visits, [dart]];
  return { ...game, visits, undo: pushUndo(game, 'dart') };
}

export function undo<T extends { visits: Visit[]; undo: UndoStep[] }>(game: T): T {
  const step = game.undo[game.undo.length - 1];
  if (!step) return game;
  const rest = game.undo.slice(0, -1);
  if (step !== 'dart') return { ...game, visits: step.visits, undo: rest };
  const last = game.visits[game.visits.length - 1];
  const visits = game.visits.slice(0, -1);
  if (last && last.length > 1) visits.push(last.slice(0, -1));
  return { ...game, visits, undo: rest };
}

/**
 * Rückgängig im Spiel gegen den Computer. Hat er schon geworfen, verschwinden nur seine
 * Würfe, und die letzte Aufnahme des Menschen steht wieder vollständig da.
 */
export function undoToHuman(game: Game): Game {
  const infos = replay(game).visits, bot = (i: number) => game.players[infos[i].player].level !== undefined;
  let keep = infos.length;
  while (keep > 0 && bot(keep - 1)) keep--;
  if (keep === infos.length || keep === 0) return undo(game);
  let drop = game.visits.slice(keep).reduce((n, v) => n + v.length, 0);
  const steps: UndoStep[] = [];
  for (const step of [...game.undo].reverse()) {
    if (step === 'dart') { if (drop > 0) drop--; else steps.unshift(step); }
    // Frühere Korrekturen bleiben, aber ohne die entfernten Würfe.
    else steps.unshift(drop > 0 ? { visits: step.visits.slice(0, keep) } : step);
  }
  return { ...game, visits: game.visits.slice(0, keep), undo: steps };
}

/** Löscht den zuletzt geworfenen Pfeil. Rückgängig holt ihn zurück. */
export function dropDart(game: Game): Game {
  const last = game.visits[game.visits.length - 1];
  if (!last) return game;
  const visits = game.visits.slice(0, -1);
  if (last.length > 1) visits.push(last.slice(0, -1));
  return { ...game, visits, undo: pushUndo(game, { visits: game.visits }) };
}

export interface EditResult {
  game: Game;
  /** So viele spätere Aufnahmen passen nicht mehr und entfallen. */
  dropped: number;
}

export const replaceDart = (visits: Visit[], visitIndex: number, dartIndex: number, dart: Dart): Visit[] =>
  visits.map((v, i) => {
    if (i !== visitIndex) return v;
    const copy = [...v];
    while (copy.length < dartIndex) copy.push(null);
    copy[dartIndex] = dart;
    return copy;
  });

/**
 * Ändert einen Pfeil. Verschiebt sich dadurch ein Leg-Ende, gehören die Aufnahmen
 * danach zu keinem gültigen Spielverlauf mehr und werden entfernt.
 */
export function editDart(game: Game, visitIndex: number, dartIndex: number, dart: Dart): EditResult {
  const old = replay(game);
  let visits = replaceDart(game.visits, visitIndex, dartIndex, dart);
  const next = replay({ ...game, visits });
  let dropped = 0;
  for (let i = visitIndex; i < visits.length; i++) {
    const a = old.visits[i]?.result === 'leg';
    const b = next.visits[i]?.result === 'leg';
    if (a !== b) {
      dropped = visits.length - 1 - i;
      visits = visits.slice(0, i + 1);
      break;
    }
  }
  return { game: { ...game, visits, undo: pushUndo(game, { visits: game.visits }) }, dropped };
}

/** Der älteste noch unbestätigte Pfeil der letzten beiden Aufnahmen. */
export function findDoubt(visits: Visit[]): { visit: number; dart: number; value: Dart } | null {
  for (let visit = Math.max(0, visits.length - 2); visit < visits.length; visit++) {
    const dart = visits[visit].findIndex((d) => d?.maybe);
    if (dart >= 0) return { visit, dart, value: visits[visit][dart]! };
  }
  return null;
}

/** Trägt mehrere Pfeile einer Aufnahme ein und hört auf, sobald sie beendet ist. */
export function addDarts(game: Game, darts: Dart[]): Game {
  let g = game;
  for (const d of darts) {
    g = addDart(g, d);
    if (replay(g).visits.at(-1)?.result !== 'open') break;
  }
  return g;
}
