import type { Config, Game } from '../core/game';

export interface Settings {
  speech: boolean; voice: string; rate: number;
  favourite: number; // Lieblingsdoppel, 0 = keins, 25 = Bull
  input: 'keys' | 'board';
}
export const DEFAULT_SETTINGS: Settings = { speech: true, voice: '', rate: 1, favourite: 0, input: 'keys' };

export interface Setup { config: Config; names: string[] }
export const DEFAULT_SETUP: Setup = {
  config: { start: 501, out: 'double', legsToWin: 1, setsToWin: 1 }, names: ['Spieler 1'],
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
export const loadSetup = (): Setup => read<Setup>('dart.setup') ?? DEFAULT_SETUP;
export const saveSetup = (s: Setup) => write('dart.setup', s);

export const loadGame = (): Game | null => {
  const g = read<Game>('dart.game');
  return g && Array.isArray(g.visits) && Array.isArray(g.undo) && g.players?.length ? g : null;
};
export const saveGame = (g: Game | null) => write('dart.game', g);

// Beendete Spiele liegen in IndexedDB, dort ist mehr Platz. Grundlage für die spätere Statistik.
const db = (): Promise<IDBDatabase> => new Promise((ok, fail) => {
  const req = indexedDB.open('dart', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('games', { keyPath: 'id' });
  req.onsuccess = () => ok(req.result);
  req.onerror = () => fail(req.error);
});
const onGames = async (run: (s: IDBObjectStore) => void) => {
  const d = await db();
  await new Promise<void>((ok, fail) => {
    const tx = d.transaction('games', 'readwrite');
    run(tx.objectStore('games'));
    tx.oncomplete = () => ok();
    tx.onerror = () => fail(tx.error);
  });
  d.close();
};
export const archiveGame = (g: Game) => onGames((s) => s.put({ ...g, undo: [] }));
export const unarchiveGame = (id: string) => onGames((s) => s.delete(id));
