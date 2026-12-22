import { useEffect, useState } from 'preact/hooks';
import { announcement } from '../core/announce';
import { longLabel } from '../core/board';
import { findDoubt, Game, newGame, replay, Visit } from '../core/game';
import { newTraining, replayTraining, Training, trainingAnnouncement, TrainingOptions } from '../core/training';
import * as store from '../services/storage';
import { speak, stopSpeech, unlockSpeech } from '../services/speech';
import { CameraScreen } from './Camera';
import { GameScreen } from './GameScreen';
import { Home } from './Home';
import { SettingsScreen } from './SettingsScreen';
import { SetupScreen } from './Setup';
import { TrainingScreen, TrainingSetup } from './Training';
import { AwardsScreen } from './Awards';
import { PlanScreen } from './Plan';
import { StatsScreen } from './Stats';
import { TestMode } from './TestMode';
import { HostScreen, PairScreen } from './Devices';
import { cameraLink, isHost } from '../services/remote';
import { atScreen, screenBefore } from '../services/update';

/** Unsicherer Pfeil: nachfragen, statt ein vielleicht falsches Ergebnis anzusagen. */
const doubtText = (visits: Visit[]) => {
  const d = findDoubt(visits);
  return d && `Pfeil ${d.dart + 1} unsicher. ${d.value.maybe!.slice(0, 2).map(longLabel).join(' oder ')}?`;
};

const last = screenBefore();

export function App() {
  const [screen, setScreen] = useState<'home' | 'setup' | 'game' | 'settings' | 'training' | 'trainingSetup' | 'camera' | 'test' | 'devices' | 'host' | 'stats' | 'plan' | 'awards'>(() => (isHost() ? 'host' : last === 'game' || last === 'training' ? last : 'home'));
  useEffect(() => atScreen(screen), [screen]);
  const [back, setBack] = useState<'home' | 'game' | 'training' | 'test' | 'host'>('home');
  const toCamera = (from: typeof back) => () => { setBack(from); setScreen('camera'); };
  const [game, setGame] = useState<Game | null>(store.loadGame);
  const [training, setTraining] = useState<Training | null>(store.loadTraining);
  const [settings, setSettings] = useState(store.loadSettings);
  const [unsaved, setUnsaved] = useState(false);

  const [news, setNews] = useState<string[]>([]);
  useEffect(() => {
    if (!news.length) return;
    const t = setTimeout(() => setNews([]), 4000 + 2500 * news.length);
    return () => clearTimeout(t);
  }, [news]);
  /** Erst speichern, dann nach neuen Erfolgen sehen. */
  const celebrate = (saved: Promise<unknown>, names: string[]) => {
    saved.then(() => store.newAwards(names).then((n) => { if (n.length) setNews(n); }, () => {}), () => setUnsaved(true));
  };
  // Bisher Erreichtes merken, damit später nur Neues gemeldet wird.
  useEffect(() => { store.newAwards([store.mainPlayer()]).catch(() => {}); }, []);
  useEffect(() => { if (!isHost()) cameraLink(); }, []);
  useEffect(() => {
    document.addEventListener('click', unlockSpeech, { once: true, capture: true });
  }, []);

  const keep = (g: Game) => { setGame(g); setUnsaved(!store.saveGame(g)); };

  const update = (g: Game, cause: 'dart' | 'fix') => {
    const before = game && replay(game).winner !== null;
    const state = replay(g);
    const after = state.winner !== null;
    keep(g);
    if (after) {
      const saved = store.archiveGame(g);
      if (before) saved.catch(() => setUnsaved(true)); else celebrate(saved, g.players.filter((p) => p.level === undefined).map((p) => p.name));
    }
    else if (before) store.unarchiveGame(g.id).catch(() => setUnsaved(true));
    // Würfe des Computers sollen die laufende Ansage nicht abschneiden.
    if (g.visits.at(-1)?.at(-1)?.source !== 'bot') stopSpeech();
    const text = doubtText(g.visits) ?? (cause === 'dart' ? announcement(g, state) : null);
    if (text) speak(text, settings);
  };

  const start = async (s: store.Setup) => {
    // Bittet den Browser, die Spiele nicht von selbst zu löschen.
    navigator.storage?.persist?.().catch(() => {});
    store.saveSetup(s);
    // Ein abgebrochenes Spiel bleibt für die Statistik erhalten.
    if (game) { const old = replay(game); if (old.winner === null && old.visits.some((v) => game.players[v.player].level === undefined)) store.archiveGame(game).catch(() => setUnsaved(true)); }
    let players = s.players;
    if (players.some((p) => p.level === 0)) {
      const names = players.filter((p) => p.level === undefined).map((p) => p.name);
      const average = await store.estimateOpponent(names).catch(() => null);
      if (average !== null) players = players.map((p) => (p.level === 0 ? { ...p, average } : p));
    }
    keep(newGame(s.config, players));
    setScreen('game');
  };
  const updateTraining = (t: Training, cause: 'dart' | 'fix') => {
    setTraining(t);
    setUnsaved(!store.saveTraining(t));
    const saved = store.archiveTraining(t);
    if (replayTraining(t).done && !(training && replayTraining(training).done)) celebrate(saved, [t.player ?? store.mainPlayer()]);
    else saved.catch(() => setUnsaved(true));
    stopSpeech();
    const text = doubtText(t.visits) ?? (cause === 'dart' ? trainingAnnouncement(t, replayTraining(t)) : null);
    if (text) speak(text, settings);
  };
  const startTraining = (o: TrainingOptions, player = store.mainPlayer()) => {
    const t = newTraining(o, Math.random, player);
    setTraining(t); setUnsaved(!store.saveTraining(t));
    setScreen('training');
  };
  const changeSettings = (s: store.Settings) => {
    if (!s.speech) stopSpeech();
    store.saveSettings(s); setSettings(s);
  };

  return (
    <>
      {unsaved && <p class="alert" role="alert">Der Spielstand kann gerade nicht gespeichert werden. Prüfe den freien Speicher und ob du im privaten Modus surfst.</p>}
      {news.length > 0 && <div class="news" role="status" onClick={() => setNews([])}>{news.slice(0, 3).map((n) => <p key={n}>{n}</p>)}{news.length > 3 && <p>und {news.length - 3} weitere</p>}</div>}
      {screen === 'home' && <Home game={game} training={training} go={(s) => (s === 'camera' ? toCamera('home')() : setScreen(s))} />}
      {screen === 'setup' && <SetupScreen initial={store.loadSetup()} onStart={start} onBack={() => setScreen('home')}
        running={!!game && game.visits.length > 0 && replay(game).winner === null} />}
      {screen === 'settings' && <SettingsScreen settings={settings} onChange={changeSettings} onRestored={() => setSettings(store.loadSettings())} onBack={() => setScreen('home')} />}
      {screen === 'game' && game && <GameScreen key={game.id} game={game} settings={settings} onGame={update} onSettings={changeSettings}
        onHome={() => setScreen('home')} onCamera={toCamera('game')}
        onRematch={() => start({ config: game.config, players: [...game.players.slice(1), game.players[0]].map(({ name, level }) => ({ name, level })) })} />}
      {screen === 'camera' && <CameraScreen onBack={() => setScreen(back)} onTest={() => setScreen('test')} />}
      {screen === 'awards' && <AwardsScreen game={game} onBack={() => setScreen('home')} />}
      {screen === 'plan' && <PlanScreen game={game} onStart={startTraining} onBack={() => setScreen('home')} />}
      {screen === 'stats' && <StatsScreen game={game} onBack={() => setScreen('home')} />}
      {screen === 'devices' && <PairScreen onBack={() => setScreen('home')} onHost={() => setScreen('host')}
        onPaired={() => changeSettings({ ...settings, input: 'camera' })} />}
      {screen === 'host' && <HostScreen onBack={() => setScreen('home')} onCamera={toCamera('host')} />}
      {screen === 'test' && <TestMode onBack={() => setScreen('home')} onCamera={toCamera('test')} />}
      {screen === 'trainingSetup' && <TrainingSetup onStart={(o) => startTraining(o)} onBack={() => setScreen('home')} />}
      {screen === 'training' && training && <TrainingScreen key={training.id} training={training} settings={settings}
        onTraining={updateTraining} onSettings={changeSettings} onHome={() => setScreen('home')} onAgain={() => startTraining(training.options, training.player)} onCamera={toCamera('training')} />}
    </>
  );
}
