import type { Config, Game, NewPlayer } from '../core/game';
import { opponentAverage } from '../core/adapt';
import { reached } from '../core/awards';
import type { Unit } from '../core/analysis';
import { entriesOf } from '../core/stats';
import type { Training } from '../core/training';
import type { Dart } from '../core/game';
import type { Field } from '../core/board';
import type { Learned } from '../vision/learn';
import type { Shot } from '../vision/worker';

export interface Settings {
  speech: boolean; voice: string; rate: number;
  favourite: number; // Lieblingsdoppel, 0 = keins, 25 = Bull
  input: 'keys' | 'board' | 'camera';
  botPause: number; // Sekunden zwischen den Würfen des Computers
  /** Wann der Computer nach einem Menschen anfängt: von selbst oder erst nach dem Antippen. */
  botStart: 'auto' | 'tap';
}
export const DEFAULT_SETTINGS: Settings = { speech: true, voice: '', rate: 1, favourite: 0, input: 'keys', botPause: 1.3, botStart: 'auto' };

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

/** Der erste Mensch in der Aufstellung. Ihm werden Trainings zugeordnet. */
export const mainPlayer = (): string => loadSetup().players.find((p) => p.level === undefined)?.name ?? 'Spieler 1';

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

/** Trainingsplan des Tages. */
export interface Plan { day: string; player: string; since: number; units: Unit[] }
export const loadPlan = (): Plan | null => { const p = read<Plan>('dart.plan'); return p && Array.isArray(p.units) ? p : null; };
export const savePlan = (p: Plan) => write('dart.plan', p);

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

/** Taschenlampe der Kamera beim Spielen. */
export const loadLight = (): boolean => read<boolean>('dart.light') === true;
export const saveLight = (on: boolean) => write('dart.light', on);

/** Aus Testwürfen gelernter Ausgleich der Kamera. */
export const loadLearned = (): Learned | null => {
  const l = read<Learned>('dart.learned');
  return l && [l.along, l.across, l.spread, l.pose?.distance].every(Number.isFinite) ? l : null;
};
export const saveLearned = (l: Learned | null) => write('dart.learned', l);

// Beendete Spiele liegen in IndexedDB, dort ist mehr Platz. Grundlage für die spätere Statistik.
const db = (): Promise<IDBDatabase> => new Promise((ok, fail) => {
  const req = indexedDB.open('dart', 3);
  req.onupgradeneeded = () => {
    for (const name of ['games', 'trainings', 'shots'])
      if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'id' });
  };
  req.onsuccess = () => ok(req.result);
  req.onerror = () => fail(req.error);
});
const onStore = async (name: 'games' | 'trainings' | 'shots', run: (s: IDBObjectStore) => void) => {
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

/** Wurf aus dem Testmodus: Bilder, Ergebnis der Kamera und das bestätigte Feld. Ohne Bilder: nicht erkannt. */
export interface TestShot { id: string; at: number; shot?: Shot; seen?: Dart; truth?: Field }
export const MAX_SHOTS = 60;
export const saveShot = (t: TestShot) => onStore('shots', (s) => {
  s.put(t);
  const keys = s.getAllKeys(); // nach id sortiert, also nach Zeit
  keys.onsuccess = () => keys.result.slice(0, Math.max(0, keys.result.length - MAX_SHOTS)).forEach((k) => s.delete(k));
});
export const clearShots = () => onStore('shots', (s) => s.clear());
const loadAll = async <T>(name: 'games' | 'trainings' | 'shots'): Promise<T[]> => {
  const d = await db();
  try {
    return await new Promise((ok, fail) => {
      const q = d.transaction(name).objectStore(name).getAll();
      q.onsuccess = () => ok(q.result as T[]); q.onerror = () => fail(q.error);
    });
  } finally { d.close(); }
};
export const loadShots = () => loadAll<TestShot>('shots');
export const loadGames = () => loadAll<Game>('games');
export const loadTrainings = () => loadAll<Training>('trainings');

/** Stärke für den Computer, der sich anpasst: Mittel über alle Mitspieler mit Vorgeschichte. */
export async function estimateOpponent(names: string[]): Promise<number | null> {
  const [games, trainings] = await Promise.all([loadGames(), loadTrainings()]), main = mainPlayer();
  const all = names.map((n) => opponentAverage(entriesOf(games, trainings, n, main))).filter((a) => a !== null);
  return all.length ? all.reduce((a, b) => a + b, 0) / all.length : null;
}

/** Texte zu allem, was seit dem letzten Aufruf neu geschafft wurde. */
export async function newAwards(names: string[]): Promise<string[]> {
  const [games, trainings] = await Promise.all([loadGames(), loadTrainings()]), main = mainPlayer();
  const seen = read<Record<string, string[]>>('dart.awards') ?? {}, out: string[] = [];
  for (const name of new Set(names)) {
    const all = reached(entriesOf(games, trainings, name, main), Date.now()), old = seen[name];
    // Beim ersten Mal nur merken, sonst käme alles Frühere auf einmal.
    if (old || games.length + trainings.length <= 1)
      for (const [k, text] of all) if (!old?.includes(k)) out.push(names.length > 1 ? `${name}: ${text}` : text);
    seen[name] = [...all.keys()];
  }
  write('dart.awards', seen);
  return out;
}
