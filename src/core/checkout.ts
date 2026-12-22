import { ALL_FIELDS, Field, isDouble, points } from './board';

export type OutRule = 'double' | 'single';

/** Höchstes mögliches Finish mit drei Pfeilen. */
export const maxFinish = (out: OutRule): number => (out === 'double' ? 170 : 180);

/** Wie unangenehm ein Feld als Zwischenwurf ist (kleiner = lieber). */
function setupCost(f: Field): number {
  if (f.sector === 25) return f.mult === 2 ? 4.5 : 2.8;
  if (f.mult === 1) return 2 + (20 - f.sector) * 0.003 + (f.sector < 5 ? 0.1 : 0);
  if (f.mult === 2) return 3.2 + (20 - f.sector) * 0.003;
  const triple: Record<number, number> = { 20: 3, 19: 3.05, 18: 3.1, 17: 3.12, 16: 3.2, 15: 3.22 };
  return triple[f.sector] ?? 3.35 + (20 - f.sector) * 0.003;
}

/** Bewertung der Schluss-Doppel: 20/16 am besten, ungerade am schlechtesten. */
function doubleCost(f: Field, favourite?: number): number {
  if (f.sector === favourite) return f.sector === 25 ? 2 : 1.2;
  if (f.sector === 25) return 4.5;
  const good: Record<number, number> = {
    20: 1.97, 16: 2, 8: 2.1, 18: 2.15, 12: 2.15, 10: 2.2, 4: 2.2, 14: 2.3, 6: 2.3, 2: 2.4,
  };
  return good[f.sector] ?? 2.6;
}

interface Way { path: Field[]; cost: number }
const cache = new Map<string, Way | null>();

/**
 * Bester Weg, um `rest` mit höchstens `darts` Pfeilen auszumachen, oder null.
 * Es werden alle Kombinationen verglichen, nicht nur eine feste Tabelle.
 */
export function bestCheckout(rest: number, darts: number, out: OutRule, favourite?: number): Field[] | null {
  return search(rest, darts, out, favourite)?.path ?? null;
}

function search(rest: number, darts: number, out: OutRule, favourite?: number): Way | null {
  if (rest < 1 || darts < 1 || rest > maxFinish(out)) return null;
  const key = `${rest}|${darts}|${out}|${favourite ?? ''}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;

  let best: Way | null = null;
  let bestCost = Infinity;
  const consider = (path: Field[], cost: number) => {
    if (cost < bestCost - 1e-9) { best = { path, cost }; bestCost = cost; }
  };

  for (const f of ALL_FIELDS) {
    if (points(f) === rest && (out === 'single' || isDouble(f))) {
      consider([f], out === 'double' ? doubleCost(f, favourite) : setupCost(f));
    }
  }
  if (darts > 1) {
    for (const f of ALL_FIELDS) {
      const left = rest - points(f);
      if (left < (out === 'double' ? 2 : 1)) continue;
      const tail = search(left, darts - 1, out, favourite);
      if (!tail) continue;
      const next = tail.path;
      const cost = setupCost(f) + tail.cost;
      // Bei gleichem Aufwand zuerst das höhere Feld.
      const orderPenalty = next.length > 1 && points(next[0]) > points(f) ? 0.01 : 0;
      consider([f, ...next], cost + orderPenalty);
    }
  }
  cache.set(key, best);
  return best;
}

export const canFinish = (rest: number, darts: number, out: OutRule): boolean =>
  bestCheckout(rest, darts, out) !== null;

/** Ziel, wenn mit den übrigen Pfeilen kein Finish geht: hoch punkten oder einen guten Rest stellen. */
export function bestSetup(rest: number, out: OutRule, favourite?: number): Field {
  let best: Field = { sector: 20, mult: 3 };
  if (rest - 60 > maxFinish(out)) return best;
  let bestCost = Infinity;
  for (const f of ALL_FIELDS) {
    if (f.mult === 2) continue;
    const next = search(rest - points(f), 3, out, favourite);
    if (!next) continue;
    const cost = setupCost(f) + next.cost;
    if (cost < bestCost) { best = f; bestCost = cost; }
  }
  return best;
}
