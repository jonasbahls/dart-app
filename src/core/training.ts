import { Field, isDouble, label, longLabel, Mult, points, SECTORS } from './board';
import type { Rng } from './bot';
import { bestCheckout, canFinish } from './checkout';
import { Dart, newId, pushUndo, replaceDart, scoreVisit, UndoStep, Visit } from './game';

export type Kind = 'free' | 'doubles' | 'finish' | 'clock';
export const KINDS: Record<Kind, string> = {
  free: 'Freies Werfen', doubles: 'Doppel-Training', finish: 'Finish-Training', clock: 'Around the Clock',
};

export type TrainingOptions =
  | { kind: 'free' }
  /** Alle Doppel der Reihe nach, 10 zufällige oder 10-mal dasselbe Feld (1-20, 25). */
  | { kind: 'doubles'; pick: 'all' | 'random' | number }
  | { kind: 'finish'; range: 'easy' | 'medium' | 'hard' }
  | { kind: 'clock'; ring: 'any' | 'double' | 'triple' };

export interface Training {
  id: string; createdAt: number;
  kind: Kind; options: TrainingOptions;
  /** Doppel: Sektoren. Finish: Restzahlen. Clock: Sektoren der Reihe nach. */
  tasks: number[];
  visits: Visit[]; undo: UndoStep[];
  ended?: boolean;
  /** Wer trainiert hat. Fehlt bei älteren Trainings. */
  player?: string;
}

export const FINISH_RANGES = { easy: [2, 40], medium: [41, 100], hard: [101, 170] } as const;
const ONE_TO_20 = Array.from({ length: 20 }, (_, i) => i + 1);

function makeTasks(o: TrainingOptions, rng: Rng): number[] {
  const some = (from: readonly number[]) => Array.from({ length: 10 }, () => from[Math.floor(rng() * from.length)]);
  switch (o.kind) {
    case 'free': return [];
    case 'doubles':
      if (o.pick === 'all') return [...ONE_TO_20, 25];
      return o.pick === 'random' ? some([...SECTORS, 25]) : Array<number>(10).fill(o.pick);
    case 'finish': {
      const [min, max] = FINISH_RANGES[o.range];
      return some(Array.from({ length: max - min + 1 }, (_, i) => min + i).filter((r) => canFinish(r, 3, 'double')));
    }
    case 'clock': return o.ring === 'triple' ? ONE_TO_20 : [...ONE_TO_20, 25];
  }
}

export const newTraining = (options: TrainingOptions, rng: Rng = Math.random, player?: string): Training => ({
  id: newId(), createdAt: Date.now(), kind: options.kind, options, tasks: makeTasks(options, rng), visits: [], undo: [], ...(player ? { player } : {}),
});

export interface TrainingVisit { index: number; task: number; used: number; scored: number; hits: number; done: boolean; finished: boolean }

export interface TrainingState {
  visits: TrainingVisit[];
  /** Position in tasks */
  task: number;
  rest: number; dartsLeft: number;
  /** Alle Felder, die als Treffer gelten. */
  targets: Field[];
  way: Field[] | null;
  done: boolean;
  darts: number; points: number; average: number; hits: number; best: number; s180: number; s140: number; s100: number;
  /** Doppel-Training: Treffer je Sektor. */
  perTarget: Map<number, { hits: number; darts: number }>;
}

export function targetsFor(sector: number, ring: 'any' | 'double' | 'triple'): Field[] {
  const f = (mult: Mult): Field => ({ sector, mult });
  if (ring === 'double') return [f(2)];
  if (ring === 'triple') return [f(3)];
  return sector === 25 ? [f(1), f(2)] : [f(1), f(2), f(3)];
}

const isHit = (d: Field, sector: number, ring: 'any' | 'double' | 'triple') =>
  d.sector === sector && (ring === 'any' || d.mult === (ring === 'double' ? 2 : 3));

export function replayTraining(t: Training): TrainingState {
  const s: TrainingState = {
    visits: [], task: 0, rest: 0, dartsLeft: 3, targets: [], way: null, done: false,
    darts: 0, points: 0, average: 0, hits: 0, best: 0, s180: 0, s140: 0, s100: 0, perTarget: new Map(),
  };
  const ring = t.options.kind === 'clock' ? t.options.ring : 'double';
  let open: Visit = [];

  t.visits.forEach((v, index) => {
    if (t.kind !== 'free' && s.task >= t.tasks.length) return;
    const isLast = index === t.visits.length - 1;
    const darts: Visit = isLast ? v : [...v, null, null, null].slice(0, 3);
    const info: TrainingVisit = { index, task: s.task, used: 0, scored: 0, hits: 0, done: false, finished: false };

    if (t.kind === 'finish') {
      const before = t.tasks[s.task];
      const r = scoreVisit(before, darts, 'double');
      info.used = r.used; info.scored = before - r.after;
      info.done = r.result !== 'open'; info.finished = r.result === 'leg'; info.hits = info.finished ? 1 : 0;
    } else {
      const start = s.task;
      for (const d of darts.slice(0, 3)) {
        if (t.kind === 'clock' && s.task >= t.tasks.length) break;
        info.used++;
        if (!d) continue;
        info.scored += points(d);
        if (t.kind === 'doubles' && isDouble(d) && d.sector === t.tasks[start]) info.hits++;
        if (t.kind === 'clock' && isHit(d, t.tasks[s.task], ring)) { info.hits++; s.task++; }
      }
      info.done = darts.length >= 3 || (t.kind === 'clock' && s.task >= t.tasks.length);
      if (t.kind === 'doubles') {
        const p = s.perTarget.get(t.tasks[start]) ?? { hits: 0, darts: 0 };
        s.perTarget.set(t.tasks[start], { hits: p.hits + info.hits, darts: p.darts + info.used });
      }
    }

    s.visits.push(info);
    s.darts += info.used; s.points += info.scored; s.hits += info.hits;
    if (info.done) {
      if (t.kind === 'doubles' || t.kind === 'finish') s.task++;
      s.best = Math.max(s.best, info.scored);
      if (info.scored === 180) s.s180++; else if (info.scored >= 140) s.s140++; else if (info.scored >= 100) s.s100++;
    } else open = v;
  });

  s.average = s.darts ? (s.points / s.darts) * 3 : 0;
  s.done = !!t.ended || (t.kind !== 'free' && s.task >= t.tasks.length);
  s.dartsLeft = 3 - open.length;
  if (!s.done && t.kind === 'finish') {
    s.rest = t.tasks[s.task] - open.reduce((n, d) => n + (d ? points(d) : 0), 0);
    s.way = bestCheckout(s.rest, s.dartsLeft, 'double');
    s.targets = s.way ? [s.way[0]] : [];
  } else if (!s.done && t.kind !== 'free') s.targets = targetsFor(t.tasks[s.task], ring);
  return s;
}

export function addTrainingDart(t: Training, dart: Dart): Training {
  const s = replayTraining(t);
  if (s.done) return t;
  const last = s.visits[s.visits.length - 1];
  const visits = last && !last.done
    ? [...t.visits.slice(0, -1), [...t.visits[t.visits.length - 1], dart]] : [...t.visits, [dart]];
  return { ...t, visits, undo: pushUndo(t, 'dart') };
}

export const editTrainingDart = (t: Training, visit: number, index: number, dart: Dart): Training =>
  ({ ...t, visits: replaceDart(t.visits, visit, index, dart), undo: pushUndo(t, { visits: t.visits }) });

/** Ziel in Kurzform: „D16“, „Bull“, „7“ */
export const targetLabel = (s: TrainingState): string => (s.targets.length ? label(s.targets[0]) : '');
const spoken = (s: TrainingState): string =>
  s.targets.length > 1 ? `${s.targets[0].sector}` : longLabel(s.targets[0]).replace(' (50)', '');

export function trainingAnnouncement(t: Training, s: TrainingState): string | null {
  const v = s.visits[s.visits.length - 1];
  if (!v) return null;
  const lastDart = t.visits[v.index][v.used - 1];
  if (t.kind === 'clock') {
    if (s.done) return `Geschafft mit ${s.darts} Pfeilen!`;
    const ring = t.options.kind === 'clock' ? t.options.ring : 'any';
    const hit = lastDart && s.task > 0 && v.hits > 0 && isHit(lastDart, t.tasks[s.task - 1], ring);
    return hit ? `Weiter mit ${spoken(s)}.` : null;
  }
  if (!v.done) return null;
  if (t.kind === 'free') return `${v.scored}.`;
  const result = t.kind === 'finish' ? (v.finished ? 'Ausgemacht!' : 'Nicht geschafft.')
    : v.hits === 0 ? 'Kein Treffer.' : v.hits === 1 ? 'Ein Treffer.' : `${v.hits} Treffer.`;
  if (s.done) return `${result} Training beendet.`;
  return t.kind === 'finish' ? `${result} Nächster Rest: ${s.rest}.`
    : t.tasks[s.task] === t.tasks[v.task] ? result : `${result} Weiter mit ${spoken(s)}.`;
}
