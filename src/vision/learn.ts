import { Field, sameField } from '../core/board';
import { Found, guesses } from './detect';
import type { Pose } from './pose';

/*
 * Lernt aus bestätigten Testwürfen, ob die Spitze immer in dieselbe Richtung
 * versetzt gefunden wird und ob die Erkennung zu oft oder zu selten nachfragt.
 */

export interface Fix {
  /** Versatz der Spitze in mm: entlang des Pfeils (zum Flight hin positiv) und quer dazu. */
  along: number; across: number;
  /** Faktor auf die geschätzte Unsicherheit. */
  spread: number;
}
/** Gilt nur, solange die Kamera ungefähr am selben Platz steht. */
export interface Learned extends Fix { pose: Pose; n: number; savedAt: number }
export interface Sample { found: Found; truth: Field; pose: Pose }
export interface Score { right: number; asked: number; wrong: number; n: number }

export const NONE: Fix = { along: 0, across: 0, spread: 1 };
/** Ab dieser Wahrscheinlichkeit wird nicht nachgefragt. */
export const SURE = 0.9;
/** Strenger, wenn das Bild schwieriger ist: Licht verändert oder zwei Pfeile auf einmal. */
export const STRICT = 0.95;
export const MIN_SAMPLES = 30;
const FLOOR = 0.01; // einzelne grobe Fehler sollen nicht alles bestimmen

export const shift = (f: Found, x: Fix): Found => ({ ...f, tip: {
  x: f.tip.x + f.dir.x * x.along - f.dir.y * x.across, y: f.tip.y + f.dir.y * x.along + f.dir.x * x.across } });

/** Steht die Kamera noch etwa dort, wo gelernt wurde? */
export function samePlace(a: Pose, b: Pose): boolean {
  const u = [a.foot.x, a.foot.y, a.distance], v = [b.foot.x, b.foot.y, b.distance];
  const lu = Math.hypot(...u), lv = Math.hypot(...v), cos = u.reduce((s, q, i) => s + q * v[i], 0) / (lu * lv || 1);
  return cos > Math.cos((15 * Math.PI) / 180) && Math.max(lu, lv) < 1.4 * Math.min(lu, lv);
}

const range = (a: number, b: number, step: number) => Array.from({ length: Math.round((b - a) / step) + 1 }, (_, i) => +(a + i * step).toFixed(2));
const FIXES: Fix[] = range(-4, 4, 0.5).flatMap((along) => range(-2.5, 2.5, 0.5).flatMap((across) => [0.6, 0.75, 1, 1.3, 1.7].map((spread) => ({ along, across, spread }))));
/** Große Korrekturen brauchen mehr Belege. */
const prior = FIXES.map((f) => -(f.along ** 2 + f.across ** 2) / (2 * 2 ** 2) - Math.log(f.spread) ** 2 / (2 * 0.3 ** 2));
const IDLE = FIXES.findIndex((f) => !f.along && !f.across && f.spread === 1);

export function score(samples: Sample[], fix: (i: number) => Fix): Score {
  const s: Score = { right: 0, asked: 0, wrong: 0, n: samples.length };
  samples.forEach((q, i) => {
    const x = fix(i), g = guesses(shift(q.found, x), x.spread)[0], ok = sameField(g.field, q.truth);
    if (ok) s.right++;
    if (g.p < SURE) s.asked++; else if (!ok) s.wrong++;
  });
  return s;
}

export interface Lesson { fix: Fix; before: Score; after: Score; better: boolean }

/**
 * Sucht den besten Ausgleich. `after` ist ehrlich gemessen: Jeder Wurf wird mit dem
 * bewertet, was nur aus den anderen Würfen gelernt wurde.
 */
export function learn(samples: Sample[]): Lesson {
  const total = Float64Array.from(prior), rows: Float32Array[] = [];
  for (const s of samples) {
    const row = Float32Array.from(FIXES, (f) => Math.log(FLOOR + (1 - FLOOR) * (guesses(shift(s.found, f), f.spread, 0.5).find((g) => sameField(g.field, s.truth))?.p ?? 0)));
    rows.push(row);
    for (let k = 0; k < total.length; k++) total[k] += row[k];
  }
  const best = (skip?: Float32Array) => {
    let at = IDLE, top = -Infinity;
    for (let k = 0; k < total.length; k++) { const v = total[k] - (skip ? skip[k] : 0); if (v > top) { top = v; at = k; } }
    return at;
  };
  const others = rows.map(best), before = score(samples, () => NONE), after = score(samples, (i) => FIXES[others[i]]);
  const gain = rows.reduce((n, r, i) => n + r[others[i]] - r[IDLE], 0);
  const better = samples.length >= MIN_SAMPLES && gain > 1 && after.right >= before.right && after.wrong <= before.wrong
    && (after.right > before.right || after.asked < before.asked || after.wrong < before.wrong);
  return { fix: FIXES[best()], before, after, better };
}
