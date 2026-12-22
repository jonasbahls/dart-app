import { useEffect, useState } from 'preact/hooks';
import { announcement } from '../core/announce';
import { Game, newGame, replay } from '../core/game';
import * as store from '../services/storage';
import { speak, stopSpeech, unlockSpeech } from '../services/speech';
import { GameScreen } from './GameScreen';
import { Home } from './Home';
import { SettingsScreen } from './SettingsScreen';
import { SetupScreen } from './Setup';

export function App() {
  const [screen, setScreen] = useState<'home' | 'setup' | 'game' | 'settings'>('home');
  const [game, setGame] = useState<Game | null>(store.loadGame);
  const [settings, setSettings] = useState(store.loadSettings);
  const [unsaved, setUnsaved] = useState(false);

  useEffect(() => {
    document.addEventListener('click', unlockSpeech, { once: true, capture: true });
  }, []);

  const keep = (g: Game) => { setGame(g); setUnsaved(!store.saveGame(g)); };

  const update = (g: Game, cause: 'dart' | 'fix') => {
    const before = game && replay(game).winner !== null;
    const state = replay(g);
    const after = state.winner !== null;
    keep(g);
    if (after) store.archiveGame(g).catch(() => setUnsaved(true));
    else if (before) store.unarchiveGame(g.id).catch(() => setUnsaved(true));
    stopSpeech();
    const text = cause === 'dart' ? announcement(g, state) : null;
    if (text) speak(text, settings);
  };

  const start = (s: store.Setup) => {
    store.saveSetup(s);
    keep(newGame(s.config, s.names));
    setScreen('game');
  };
  const changeSettings = (s: store.Settings) => {
    if (!s.speech) stopSpeech();
    store.saveSettings(s); setSettings(s);
  };

  return (
    <>
      {unsaved && <p class="alert" role="alert">Der Spielstand kann gerade nicht gespeichert werden. Prüfe den freien Speicher und ob du im privaten Modus surfst.</p>}
      {screen === 'home' && <Home game={game} go={setScreen} />}
      {screen === 'setup' && <SetupScreen initial={store.loadSetup()} onStart={start} onBack={() => setScreen('home')}
        running={!!game && game.visits.length > 0 && replay(game).winner === null} />}
      {screen === 'settings' && <SettingsScreen settings={settings} onChange={changeSettings} onBack={() => setScreen('home')} />}
      {screen === 'game' && game && <GameScreen key={game.id} game={game} settings={settings} onGame={update} onSettings={changeSettings}
        onHome={() => setScreen('home')}
        onRematch={() => start({ config: game.config, names: [...game.players.slice(1), game.players[0]].map((p) => p.name) })} />}
    </>
  );
}
