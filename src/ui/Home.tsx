import type { Game } from '../core/game';
import { replay } from '../core/game';

interface Props { game: Game | null; go: (s: 'setup' | 'game' | 'settings') => void }

export function Home({ game, go }: Props) {
  const state = game && replay(game);
  const running = game && state && state.winner === null;
  return (
    <main class="home">
      <h1>Dart</h1>
      <nav>
        {running && (
          <button class="primary big" onClick={() => go('game')}>
            Weiterspielen
            <small>{game.config.start}: {game.players.map((p, i) => `${p.name} ${state.rest[i]}`).join(', ')}</small>
          </button>
        )}
        <button class={running ? 'big' : 'primary big'} onClick={() => go('setup')}>Neues Spiel</button>
        <button class="big" onClick={() => go('settings')}>Einstellungen</button>
      </nav>
    </main>
  );
}
