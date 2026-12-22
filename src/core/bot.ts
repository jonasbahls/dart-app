import { Field, fieldAt, SECTORS, STEEL } from './board';
import { bestCheckout, bestSetup, OutRule } from './checkout';
import type { Dart } from './game';

export type Rng = () => number;

export interface BotLevel { level: number; average: number; sigma: number }

/**
 * sigma = Streuung in mm um den Zielpunkt. Die Werte sind so bestimmt, dass der
 * Computer über ganze 501-Legs mit Double Out den genannten Average spielt.
 */
export const LEVELS: BotLevel[] = [
  { level: 1, average: 25, sigma: 34.4 },
  { level: 2, average: 33, sigma: 25.3 },
  { level: 3, average: 41, sigma: 20.2 },
  { level: 4, average: 50, sigma: 16.2 },
  { level: 5, average: 58, sigma: 13.9 },
  { level: 6, average: 67, sigma: 11.7 },
  { level: 7, average: 75, sigma: 10.2 },
  { level: 8, average: 83, sigma: 8.8 },
  { level: 9, average: 92, sigma: 7.5 },
  { level: 10, average: 100, sigma: 6.4 },
];

export const botLevel = (level: number): BotLevel => LEVELS[Math.min(LEVELS.length, Math.max(1, level)) - 1];

/** Mitte eines Feldes in mm. Bei Singles zählt die große Fläche außen. */
export function aimPoint(f: Field): { x: number; y: number } {
  const i = (SECTORS as readonly number[]).indexOf(f.sector);
  if (i < 0) return { x: 0, y: 0 };
  const d = STEEL;
  const r = f.mult === 3 ? (d.tripleIn + d.tripleOut) / 2 : f.mult === 2 ? (d.doubleIn + d.doubleOut) / 2 : (d.tripleOut + d.doubleIn) / 2;
  const a = (i * 18 * Math.PI) / 180;
  return { x: r * Math.sin(a), y: -r * Math.cos(a) };
}

export const botTarget = (rest: number, darts: number, out: OutRule): Field =>
  bestCheckout(rest, darts, out)?.[0] ?? bestSetup(rest, out);

/** Normalverteilte Zufallszahl (Box-Muller). */
const gauss = (rng: Rng) => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/** Ein Wurf: Zielpunkt plus zufällige Abweichung, danach zählt das getroffene Feld. */
export function throwAt(target: Field, sigma: number, rng: Rng = Math.random): Dart {
  const p = aimPoint(target);
  const x = p.x + gauss(rng) * sigma;
  const y = p.y + gauss(rng) * sigma;
  return { ...fieldAt(x, y), x: +x.toFixed(1), y: +y.toFixed(1), source: 'bot' };
}

export const botDart = (level: number, rest: number, darts: number, out: OutRule, rng: Rng = Math.random): Dart =>
  throwAt(botTarget(rest, darts, out), botLevel(level).sigma, rng);
