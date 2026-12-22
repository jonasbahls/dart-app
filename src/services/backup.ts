import { makeBackup, missing, readBackup, readSetup } from '../core/backup';
import { archiveGame, archiveTraining, DEFAULT_SETTINGS, loadGame, loadGames, loadSettings, loadSetup, loadTrainings, saveSettings, saveSetup, Settings } from './storage';

const KEY = 'dart.backup';
export const backupInfo = (): number => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
export const markBackup = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* nur eine Anzeige */ } };

export async function prepareBackup(): Promise<File> {
  const [games, trainings] = await Promise.all([loadGames(), loadTrainings()]), now = loadGame();
  if (now?.visits.length && !games.some((g) => g.id === now.id)) games.push(now);
  const d = new Date(), two = (n: number) => String(n).padStart(2, '0');
  return new File([makeBackup(games, trainings, loadSettings(), loadSetup())],
    `dart-sicherung-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json`, { type: 'application/json' });
}

export interface Restored { games: number; trainings: number; skipped: number; settings: boolean }
export async function importBackup(file: File): Promise<Restored> {
  if (file.size > 100e6) throw new Error('Diese Datei ist zu groß für eine Sicherung.');
  const b = readBackup(await file.text());
  const [games, trainings] = await Promise.all([loadGames(), loadTrainings()]), now = loadGame();
  // Einstellungen nur auf einem leeren Gerät übernehmen, sonst gelten die eigenen.
  const fresh = !games.length && !trainings.length && !now;
  // Das laufende Spiel bleibt, wie es ist.
  const g = missing(games, b.games).filter((x) => x.id !== now?.id), t = missing(trainings, b.trainings);
  try {
    for (const x of g) await archiveGame(x);
    for (const x of t) await archiveTraining(x);
  } catch { throw new Error('Nicht alles konnte gespeichert werden. Prüfe den freien Speicher und lies die Datei noch einmal ein.'); }
  if (fresh) {
    const setup = readSetup(b.setup), s = (b.settings ?? {}) as Record<string, unknown>;
    if (setup) saveSetup(setup);
    // Nur bekannte Werte vom richtigen Typ. Die Stimme gibt es oft nur auf dem alten Gerät.
    const own: Record<string, unknown> = { ...DEFAULT_SETTINGS };
    for (const k of ['speech', 'rate', 'favourite', 'botPause']) if (typeof s[k] === typeof own[k]) own[k] = s[k];
    if (s.botStart === 'tap') own.botStart = 'tap';
    if (['keys', 'board', 'camera'].includes(s.input as string)) own.input = s.input;
    saveSettings(own as unknown as Settings);
  }
  return { games: g.length, trainings: t.length, skipped: b.skipped, settings: fresh };
}
