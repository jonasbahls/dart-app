import type { Config, Game, NewPlayer } from '../core/game';
import type { Training } from '../core/training';

export interface Settings {
  speech: boolean; voice: string; rate: number;
  favourite: number; // Lieblingsdoppel, 0 = keins, 25 = Bull
  input: 'keys' | 'board';
  botPause: number; // Sekunden zwischen den Würfen des Computers
}
export const DEFAULT_SETTINGS: Settings = { speech: true, voice: '', rate: 1, favourite: 0, input: 'keys', botPause: 1.3 };

export interface Setup { config: Config; players: NewPlayer[] }
export const DEFAULT_SETUP: Setup = {
  config: { start: 501, out: 'double', legsToWin: 1, setsToWin: 1 }, players: [{ name: 'Spieler 1' }],
};

const read = <T>(key: string): T | null => {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null; } catch { return null; }
};
/** Liefert false, wenn der Browser nicht speichern kann (z. B. Speicher voll). */
const write = (key: string, value: unknown): boolean => {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
};

export const loadSettings = (): Settings => ({ ...DEFAULT_SETTINGS, ...read<Settings>('dart.settings') });
export const saveSettings = (s: Settings) => write('dart.settings', s);
export const loadSetup = (): Setup => {
  // Etappe 1 speicherte nur Namen.
  const s = read<Setup & { names?: string[] }>('dart.setup');
  if (!s?.config) return DEFAULT_SETUP;
  return { config: s.config, players: s.players ?? s.names?.map((name) => ({ name })) ?? DEFAULT_SETUP.players };
};
export const saveSetup = (s: Setup) => write('dart.setup', s);

export const loadGame = (): Game | null => {
  const g = read<Game>('dart.game');
  return g && Array.isArray(g.visits) && Array.isArray(g.undo) && g.players?.length ? g : null;
};
export const saveGame = (g: Game | null) => write('dart.game', g);

export const loadTraining = (): Training | null => {
  const t = read<Training>('dart.training');
  return t && Array.isArray(t.visits) && Array.isArray(t.undo) && Array.isArray(t.tasks) ? t : null;
};
export const saveTraining = (t: Training) => write('dart.training', t);

export interface Calibration {
  /** Bildgröße, für die sie gilt. Nach dem Drehen des Geräts passt sie nicht mehr. */
  width: number; height: number;
  toImage: number[]; error: number; lens: string; savedAt: number;
}
export const loadCalibration = (): Calibration | null => {
  const c = read<Calibration>('dart.calibration');
  return c && Array.isArray(c.toImage) && c.toImage.length === 9 ? c : null;
};
export const saveCalibration = (c: Calibration) => write('dart.calibration', c);

// Beendete Spiele liegen in IndexedDB, dort ist mehr Platz. Grundlage für die spätere Statistik.
const db = (): Promise<IDBDatabase> => new Promise((ok, fail) => {
  const req = indexedDB.open('dart', 2);
  req.onupgradeneeded = () => {
    for (const name of ['games', 'trainings'])
      if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'id' });
  };
  req.onsuccess = () => ok(req.result);
  req.onerror = () => fail(req.error);
});
const onStore = async (name: 'games' | 'trainings', run: (s: IDBObjectStore) => void) => {
  const d = await db();
  await new Promise<void>((ok, fail) => {
    const tx = d.transaction(name, 'readwrite');
    run(tx.objectStore(name));
    tx.oncomplete = () => ok();
    tx.onerror = () => fail(tx.error);
  });
  d.close();
};
export const archiveGame = (g: Game) => onStore('games', (s) => s.put({ ...g, undo: [] }));
export const unarchiveGame = (id: string) => onStore('games', (s) => s.delete(id));
export const archiveTraining = (t: Training) =>
  onStore('trainings', (s) => (t.visits.length ? s.put({ ...t, undo: [] }) : s.delete(t.id)));
