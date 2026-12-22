import { canFinish, maxFinish } from './checkout';
import { Game, State } from './game';

/** Text für die Sprachausgabe, nachdem eine Aufnahme beendet wurde. Sonst null. */
export function announcement(game: Game, state: State): string | null {
  const v = state.visits[state.visits.length - 1];
  if (!v || v.result === 'open') return null;
  const name = game.players[v.player].name;
  if (v.wonMatch) return `${v.before} ausgemacht. Spiel gewonnen! Glückwunsch, ${name}!`;
  if (v.wonSet && game.config.setsToWin > 1) return `${v.before} ausgemacht. Satz für ${name}!`;
  if (v.result === 'leg') return `${v.before} ausgemacht. Leg für ${name}!`;

  const said = v.result === 'bust' ? 'Überworfen!' : v.scored === 180 ? 'Einhundertachtzig!' : `${v.scored}.`;
  const rest = state.rest[state.current];
  if (rest > maxFinish(game.config.out) || !canFinish(rest, 3, game.config.out)) return said;
  const who = game.players.length > 1 ? `${game.players[state.current].name}, ` : '';
  return `${said} ${who}Rest ${rest}.`;
}
