import { throwAt, botTarget, Rng } from '../src/core/bot';
import { scoreVisit } from '../src/core/game';
import type { Dart } from '../src/core/game';

export const seeded = (seed: number): Rng => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Average über ganze 501-Legs (Double Out) und Doppelquote. */
export function simulate(sigma: number, legs: number, rng: Rng) {
  let darts = 0, tries = 0;
  for (let l = 0; l < legs; l++) {
    let rest = 501;
    while (rest > 0) {
      const visit: Dart[] = [];
      let left = rest;
      let r = scoreVisit(rest, visit, 'double');
      while (r.result === 'open') {
        const t = botTarget(left, 3 - visit.length, 'double');
        if (t.mult === 2 && t.sector * 2 === left) tries++;
        const d = throwAt(t, sigma, rng);
        visit.push(d); left -= d.sector * d.mult;
        r = scoreVisit(rest, visit, 'double');
      }
      darts += r.used; rest = r.after;
    }
  }
  return { average: (501 * legs * 3) / darts, doubles: legs / tries };
}
