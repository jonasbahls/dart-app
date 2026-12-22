import { Field, SECTORS } from './board';
import { Dart, Game, NewPlayer, Player, replay, Visit } from './game';
import { KINDS, replayTraining, Training, TrainingOptions } from './training';

/* Sicherungsdatei. Beim Einlesen wird jeder Wert geprüft und neu zusammengesetzt. */

export interface Backup { games: Game[]; trainings: Training[]; settings: unknown; setup: unknown; skipped: number }
const APP = 'dartzaehler', VERSION = 1;

export const makeBackup = (games: Game[], trainings: Training[], settings: unknown, setup: unknown, now = Date.now()): string =>
  JSON.stringify({ app: APP, version: VERSION, savedAt: new Date(now).toISOString(), settings, setup,
    games: games.map((g) => ({ ...g, undo: [] })), trainings: trainings.map((t) => ({ ...t, undo: [] })) });

type Raw = Record<string, unknown>;
const bad = (): never => { throw new Error('ungültig'); };
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : bad());
const list = (v: unknown, max: number): unknown[] => (Array.isArray(v) && v.length <= max ? v : bad());
const text = (v: unknown, max = 60): string => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : bad());
const num = (v: unknown, min: number, max: number): number => (typeof v === 'number' && v >= min && v <= max ? v : bad());
const int = (v: unknown, min: number, max: number): number => (Number.isInteger(v) ? num(v, min, max) : bad());
const one = <T>(v: unknown, of: readonly T[]): T => (of.includes(v as T) ? (v as T) : bad());

function field(v: Raw): Field {
  const sector = one(v.sector, [0, 25, ...SECTORS]), mult = one(v.mult, [0, 1, 2, 3] as const);
  return (sector === 0) !== (mult === 0) || (sector === 25 && mult === 3) ? bad() : { sector, mult };
}
function dart(v: unknown): Dart | null {
  if (v === null) return null;
  const o = obj(v), d: Dart = field(o);
  if (o.x !== undefined && o.y !== undefined) { d.x = num(o.x, -2000, 2000); d.y = num(o.y, -2000, 2000); }
  if (o.source !== undefined) d.source = one(o.source, ['keys', 'tap', 'camera', 'bot'] as const);
  return d;
}
const visits = (v: unknown): Visit[] => list(v, 5000).map((x) => list(x, 3).map(dart));
const player = (v: unknown): NewPlayer => {
  const o = obj(v), p: NewPlayer = { name: text(o.name) };
  if (o.level !== undefined) p.level = int(o.level, 0, 10);
  if (o.average !== undefined && o.average !== null) p.average = num(o.average, 0, 180);
  return p;
};
const config = (v: unknown): Game['config'] => {
  const o = obj(v);
  return { start: one(o.start, [301, 501, 701] as const), out: one(o.out, ['double', 'single'] as const), legsToWin: int(o.legsToWin, 1, 99), setsToWin: int(o.setsToWin, 1, 99) };
};
const time = (v: unknown) => num(v, 0, 8e15);

function game(v: unknown): Game {
  const o = obj(v), players = list(o.players, 12).map((p): Player => ({ ...player(p), id: text(obj(p).id) }));
  if (!players.length) bad();
  const g: Game = { id: text(o.id), createdAt: time(o.createdAt), config: config(o.config), players, visits: visits(o.visits), undo: [] };
  replay(g);
  return g;
}
function options(v: unknown): TrainingOptions {
  const o = obj(v), kind = one(o.kind, Object.keys(KINDS) as (keyof typeof KINDS)[]);
  if (kind === 'doubles') return { kind, pick: typeof o.pick === 'number' ? one(o.pick, [25, ...SECTORS]) : one(o.pick, ['all', 'random'] as const) };
  if (kind === 'finish') return { kind, range: one(o.range, ['easy', 'medium', 'hard'] as const) };
  if (kind === 'clock') return { kind, ring: one(o.ring, ['any', 'double', 'triple'] as const) };
  return { kind };
}
function training(v: unknown): Training {
  const o = obj(v), opts = options(o.options);
  const t: Training = { id: text(o.id), createdAt: time(o.createdAt), kind: opts.kind, options: opts, tasks: list(o.tasks, 500).map((n) => int(n, 1, 180)), visits: visits(o.visits), undo: [] };
  if (o.ended === true) t.ended = true;
  if (o.player !== undefined) t.player = text(o.player);
  replayTraining(t);
  return t;
}

/** Liest eine Sicherung. Beschädigte Einträge werden ausgelassen und gezählt. */
export function readBackup(json: string): Backup {
  let o: Raw;
  try { o = obj(JSON.parse(json)); } catch { throw new Error('Das ist keine Sicherung dieser App.'); }
  if (o.app !== APP || !Array.isArray(o.games) || !Array.isArray(o.trainings)) throw new Error('Das ist keine Sicherung dieser App.');
  if (typeof o.version !== 'number' || o.version > VERSION) throw new Error('Diese Sicherung stammt aus einer neueren Version. Lade die App neu und versuche es noch einmal.');
  let skipped = 0;
  const all = <T>(l: unknown[], read: (v: unknown) => T): T[] => l.flatMap((v) => { try { return [read(v)]; } catch { skipped++; return []; } });
  const games = all(o.games, game), trainings = all(o.trainings, training);
  return { games, trainings, settings: o.settings, setup: o.setup, skipped };
}

export const readSetup = (v: unknown): { config: Game['config']; players: NewPlayer[] } | null => {
  try {
    const o = obj(v), players = list(o.players, 6).map(player);
    return players.length ? { config: config(o.config), players } : null;
  } catch { return null; }
};

const size = (e: { visits: Visit[] }) => e.visits.reduce((n, v) => n + v.length, 0);
/** Was neu ist oder mehr Pfeile hat als der Stand auf diesem Gerät. Vorhandenes geht nie verloren. */
export function missing<T extends { id: string; visits: Visit[] }>(here: T[], incoming: T[]): T[] {
  const known = new Map(here.map((e) => [e.id, size(e)]));
  return incoming.filter((e) => size(e) > (known.get(e.id) ?? 0));
}
