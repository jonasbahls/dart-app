import { Field, label, points, sameField } from './board';
import { Dart, Game, replay } from './game';
import { Kind, KINDS, replayTraining, Training } from './training';

/** Ein Spiel oder Training aus Sicht eines Spielers. */
export interface Entry {
  id: string; at: number; kind: 'game' | 'training';
  title: string;
  /** null: kein Average, weil auf Ziele geworfen wurde (z. B. Doppel-Training). */
  scored: { points: number; darts: number } | null;
  s100: number; s140: number; s180: number;
  doubleHits: number; doubleAttempts: number;
  highFinish: number; bestLeg: number;
  /** null: Training, Einzelspiel oder nicht beendet. */
  won: boolean | null; finished: boolean;
  /** Beste Aufnahme. */
  best: number;
  training?: Kind;
  /** Gegen den Computer gespielt, der sich anpasst. */
  adaptive?: boolean;
  /** Alle gewerteten Pfeile, auch ohne bekannten Trefferpunkt. */
  throws: Dart[];
}

const humans = (g: Game) => g.players.filter((p) => p.level === undefined);

/** Namen aller Menschen, die häufigsten zuerst. `main` ist immer dabei. */
export function playersOf(games: Game[], main: string): string[] {
  const n = new Map([[main, 0]]);
  for (const g of games) for (const p of humans(g)) n.set(p.name, (n.get(p.name) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

function gameEntries(g: Game, name: string): Entry[] {
  if (!humans(g).some((p) => p.name === name)) return [];
  const s = replay(g);
  return g.players.flatMap((p, i) => {
    if (p.level !== undefined || p.name !== name) return [];
    const t = s.stats[i];
    if (!t.darts) return [];
    const others = g.players.filter((_, j) => j !== i).map((o) => o.name);
    return [{
      id: g.id, at: g.createdAt, kind: 'game' as const,
      title: `${g.config.start}${others.length ? ` gegen ${others.join(', ')}` : ' allein'}`,
      scored: { points: t.points, darts: t.darts },
      s100: t.s100, s140: t.s140, s180: t.s180,
      doubleHits: t.doubleHits, doubleAttempts: t.doubleAttempts, highFinish: t.highFinish,
      bestLeg: g.config.start === 501 ? t.bestLeg : 0,
      won: s.winner === null || !others.length ? null : s.winner === i, finished: s.winner !== null, best: t.best, adaptive: g.players.some((o) => o.level === 0),
      throws: s.visits.filter((v) => v.player === i).flatMap((v) => g.visits[v.index].slice(0, v.used)).filter((d): d is Dart => !!d),
    }];
  });
}

function trainingEntry(t: Training): Entry | null {
  const s = replayTraining(t);
  if (!s.darts) return null;
  const free = t.kind === 'free', doubles = t.kind === 'doubles';
  return {
    id: t.id, at: t.createdAt, kind: 'training', title: KINDS[t.kind],
    scored: free ? { points: s.points, darts: s.darts } : null,
    s100: free ? s.s100 : 0, s140: free ? s.s140 : 0, s180: free ? s.s180 : 0,
    doubleHits: doubles ? s.hits : 0, doubleAttempts: doubles ? s.darts : 0,
    highFinish: 0, bestLeg: 0, won: null, finished: s.done, best: s.best, training: t.kind,
    throws: s.visits.flatMap((v) => t.visits[v.index].slice(0, v.used)).filter((d): d is Dart => !!d),
  };
}

/** Alle Einträge eines Spielers, ältester zuerst. Trainings ohne Namen gehören `main`. */
export function entriesOf(games: Game[], trainings: Training[], name: string, main: string): Entry[] {
  return [
    ...games.flatMap((g) => gameEntries(g, name)),
    ...trainings.filter((t) => (t.player ?? main) === name).map(trainingEntry).filter((e): e is Entry => !!e),
  ].sort((a, b) => a.at - b.at);
}

export const averageOf = (e: Entry): number | null => (e.scored?.darts ? (e.scored.points / e.scored.darts) * 3 : null);
export const doublesOf = (e: Entry): number | null => (e.doubleAttempts ? (100 * e.doubleHits) / e.doubleAttempts : null);

export function summarize(list: Entry[]) {
  const sum = (f: (e: Entry) => number) => list.reduce((n, e) => n + f(e), 0);
  const darts = sum((e) => e.scored?.darts ?? 0), attempts = sum((e) => e.doubleAttempts);
  const legs = list.map((e) => e.bestLeg).filter(Boolean);
  const matches = list.filter((e) => e.won !== null);
  return {
    average: darts ? (sum((e) => e.scored?.points ?? 0) / darts) * 3 : null,
    doubles: attempts ? (100 * sum((e) => e.doubleHits)) / attempts : null,
    doubleHits: sum((e) => e.doubleHits), doubleAttempts: attempts,
    s100: sum((e) => e.s100), s140: sum((e) => e.s140), s180: sum((e) => e.s180),
    highFinish: Math.max(0, ...list.map((e) => e.highFinish)), bestLeg: legs.length ? Math.min(...legs) : 0,
    matches: matches.length, wins: matches.filter((e) => e.won).length,
    throws: sum((e) => e.throws.length),
  };
}

/** Wie oft jedes Feld getroffen wurde, häufigstes zuerst. */
export function fieldCounts(darts: Dart[]): { field: Field; n: number }[] {
  const m = new Map<string, { field: Field; n: number }>();
  for (const d of darts) {
    const k = label(d), e = m.get(k);
    if (e) e.n++; else m.set(k, { field: { sector: points(d) ? d.sector : 0, mult: points(d) ? d.mult : 0 }, n: 1 });
  }
  return [...m.values()].sort((a, b) => b.n - a.n);
}
export const countOf = (counts: { field: Field; n: number }[], f: Field) => counts.find((c) => sameField(c.field, f))?.n ?? 0;

/**
 * Trefferdichte auf einem Raster über die Scheibe (Kantenlänge 2 x radius mm), 0 bis 1.
 * Jeder Pfeil zählt als weicher Fleck, damit wenige Würfe schon ein Bild ergeben.
 */
export function density(darts: { x: number; y: number }[], cells: number, radius: number, blur: number): Float32Array {
  const out = new Float32Array(cells * cells), step = (2 * radius) / cells, reach = Math.ceil((3 * blur) / step);
  for (const d of darts) {
    const cx = (d.x + radius) / step - 0.5, cy = (d.y + radius) / step - 0.5;
    for (let j = Math.max(0, Math.round(cy) - reach); j <= Math.min(cells - 1, Math.round(cy) + reach); j++)
      for (let i = Math.max(0, Math.round(cx) - reach); i <= Math.min(cells - 1, Math.round(cx) + reach); i++)
        out[j * cells + i] += Math.exp(-(((i - cx) * step) ** 2 + ((j - cy) * step) ** 2) / (2 * blur * blur));
  }
  let max = 0;
  for (const v of out) if (v > max) max = v;
  if (max) for (let i = 0; i < out.length; i++) out[i] /= max;
  return out;
}
