import type { Game, State } from './game';
import type { Entry } from './stats';

/** Stärke ohne jede Vorgeschichte. */
export const START_AVERAGE = 33;
/** So viele Pfeile wiegt die Vorgeschichte gegenüber dem laufenden Spiel. */
const KNOWN = 150, UNKNOWN = 30;
/** Zuschlag an Pfeilen für verlorene Spiele, in simulierten Duellen bestimmt. */
const LOST = 1.12;
/** Verschiebung je Sieg oder Niederlage und Zahl der Duelle, die dafür zählen. */
const STEP = 0.04, DUELS = 8;
const limit = (a: number) => Math.min(105, Math.max(8, a));

/** Average der letzten zehn Spiele. Ohne beendete Spiele zählt, was sonst da ist. */
export function form(entries: Entry[]): number | null {
  const usable = entries.filter((e) => e.scored && e.scored.darts >= 9);
  const games = usable.filter((e) => e.kind === 'game' && e.finished);
  const list = (games.length ? games : usable).slice(-10);
  // In verlorenen Spielen fehlen Würfe auf das Doppel, ihr Average ist deshalb zu hoch.
  const darts = list.reduce((n, e) => n + e.scored!.darts * (e.won === false ? LOST : 1), 0);
  return darts ? (list.reduce((n, e) => n + e.scored!.points, 0) / darts) * 3 : null;
}

/** Stärke zu Spielbeginn: deine Form, leicht verschoben nach den letzten Duellen. */
export function opponentAverage(entries: Entry[]): number | null {
  const own = form(entries);
  if (own === null) return null;
  const duels = entries.filter((e) => e.adaptive && e.won !== null).slice(-DUELS);
  return limit(own * (1 + STEP * duels.reduce((n, e) => n + (e.won ? 1 : -1), 0)));
}

/**
 * Stärke im laufenden Spiel. Sie ändert sich nur zwischen den Legs, denn mitten
 * im Leg ist der Average noch ohne die Würfe auf das Doppel und damit zu hoch.
 */
export function liveAverage(game: Game, state: State, player: number): number {
  const base = game.players[player].average;
  const legs = state.visits.map((v) => v.result).lastIndexOf('leg');
  let points = 0, darts = 0;
  for (const v of state.visits.slice(0, legs + 1))
    if (game.players[v.player].level === undefined) { points += v.scored; darts += v.used; }
  const weight = base === undefined ? UNKNOWN : KNOWN;
  return limit(((base ?? START_AVERAGE) * weight + points * 3) / (weight + darts));
}
