import type { Game } from '../core/game';
import { replay } from '../core/game';
import { KINDS, replayTraining, Training } from '../core/training';

interface Props { game: Game | null; training: Training | null; go: (s: 'setup' | 'game' | 'settings' | 'training' | 'trainingSetup' | 'camera' | 'devices' | 'stats' | 'plan' | 'awards') => void }

export function Home({ game, training, go }: Props) {
  const state = game && replay(game);
  const running = game && state && state.winner === null;
  const practising = training && training.visits.length > 0 && !replayTraining(training).done;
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
        {practising && (
          <button class="big" onClick={() => go('training')}>Training fortsetzen<small>{KINDS[training.kind]}</small></button>
        )}
        <div class="pair">
          <button class="big" onClick={() => go('trainingSetup')}>Training</button>
          <button class="big" onClick={() => go('plan')}>Trainingsplan</button>
          <button class="big" onClick={() => go('stats')}>Statistik</button>
          <button class="big" onClick={() => go('awards')}>Erfolge</button>
          <button class="big" onClick={() => go('camera')}>Kamera einrichten</button>
          <button class="big" onClick={() => go('devices')}>Zweites Gerät</button>
          <button class="big wide" onClick={() => go('settings')}>Einstellungen</button>
        </div>
      </nav>
    </main>
  );
}
