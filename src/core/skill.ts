import { Field, fieldAt, isDouble, label, points } from './board';
import { aimPoint, botTarget, LEVELS } from './bot';
import { canFinish, OutRule } from './checkout';

/*
 * Vergleichswerte: Wie oft trifft ein Spieler, dessen Pfeile gleichmäßig um den
 * Zielpunkt streuen? Die Streuung (sigma, mm) ergibt sich aus dem Average.
 */

/** Average -> Streuung, simuliert über ganze 501-Legs mit Double Out. */
const CURVE: [number, number][] = [
  [7.3, 90], [10.6, 70], [14.4, 55], [19.3, 45], ...LEVELS.map((l): [number, number] => [l.average, l.sigma]), [106.5, 5.6], [113.7, 4.9],
];

export function sigmaFor(average: number): number {
  const a = Math.min(CURVE[CURVE.length - 1][0], Math.max(CURVE[0][0], average));
  const i = Math.max(1, CURVE.findIndex(([x]) => x >= a));
  const [x0, y0] = CURVE[i - 1], [x1, y1] = CURVE[i];
  return Math.exp(Math.log(y0) + ((a - x0) / (x1 - x0)) * (Math.log(y1) - Math.log(y0)));
}

export interface Odds { field: Field; p: number }
const cache = new Map<string, Odds[]>();

/** Wahrscheinlichkeit jedes Feldes, wenn auf `target` gezielt wird. */
export function odds(target: Field, sigma: number): Odds[] {
  const key = `${label(target)}|${sigma.toFixed(2)}`, hit = cache.get(key);
  if (hit) return hit;
  const c = aimPoint(target), step = Math.max(1, sigma / 10), n = Math.ceil((3.5 * sigma) / step);
  const sums = new Map<string, Odds>();
  let total = 0;
  for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
    const dx = i * step, dy = j * step, w = Math.exp(-(dx * dx + dy * dy) / (2 * sigma * sigma));
    const field = fieldAt(c.x + dx, c.y + dy), k = label(field), o = sums.get(k);
    total += w;
    if (o) o.p += w; else sums.set(k, { field, p: w });
  }
  const out = [...sums.values()].map((o) => ({ field: o.field, p: o.p / total }));
  if (cache.size > 500) cache.clear();
  cache.set(key, out);
  return out;
}

export const chance = (target: Field, sigma: number, hit: (f: Field) => boolean): number =>
  odds(target, sigma).reduce((n, o) => n + (hit(o.field) ? o.p : 0), 0);

export const expectedPoints = (target: Field, sigma: number): number =>
  odds(target, sigma).reduce((n, o) => n + o.p * points(o.field), 0);

/** Chance, `rest` mit höchstens `darts` Pfeilen auszumachen. */
export function finishChance(rest: number, darts: number, sigma: number, out: OutRule, memo = new Map<string, number>()): number {
  if (rest < 1 || !canFinish(rest, darts, out)) return 0;
  const key = `${rest}|${darts}`, hit = memo.get(key);
  if (hit !== undefined) return hit;
  let p = 0;
  for (const o of odds(botTarget(rest, darts, out), sigma)) {
    const left = rest - points(o.field);
    if (left === 0) p += out === 'single' || isDouble(o.field) ? o.p : 0;
    else if (left > 0) p += o.p * finishChance(left, darts - 1, sigma, out, memo);
  }
  memo.set(key, p);
  return p;
}
