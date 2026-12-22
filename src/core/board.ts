// Geometrie der Dartscheibe. Alle Maße in mm ab Mittelpunkt, x nach rechts, y nach unten.

export const SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const;

export interface BoardDims {
  bull: number; outerBull: number;
  tripleIn: number; tripleOut: number;
  doubleIn: number; doubleOut: number;
}

/** Übliche Turniermaße (Steeldart). */
export const STEEL: BoardDims = {
  bull: 6.35, outerBull: 15.9, tripleIn: 99, tripleOut: 107, doubleIn: 162, doubleOut: 170,
};

/** Verbreiterte Ringe, damit man sie mit dem Finger trifft. Nur für die Eingabe. */
export const TOUCH: BoardDims = {
  bull: 14, outerBull: 31, tripleIn: 85, tripleOut: 108, doubleIn: 146, doubleOut: 170,
};

export type Mult = 0 | 1 | 2 | 3;

/** Ein getroffenes Feld. sector 0 = Fehlwurf, 25 = Bull (mult 1 = 25, mult 2 = 50). */
export interface Field { sector: number; mult: Mult }

export const MISS: Field = { sector: 0, mult: 0 };

export const points = (f: Field): number => f.sector * f.mult;
export const isDouble = (f: Field): boolean => f.mult === 2;
export const sameField = (a: Field, b: Field): boolean => a.sector === b.sector && a.mult === b.mult;

/** Punkt auf der Scheibe (mm) -> Feld. */
export function fieldAt(x: number, y: number, d: BoardDims = STEEL): Field {
  const r = Math.hypot(x, y);
  if (r <= d.bull) return { sector: 25, mult: 2 };
  if (r <= d.outerBull) return { sector: 25, mult: 1 };
  if (r > d.doubleOut) return MISS;
  // Winkel im Uhrzeigersinn ab oben; Feld 20 liegt mittig oben, daher +9 Grad.
  const deg = (Math.atan2(x, -y) * 180) / Math.PI;
  const idx = Math.floor((((deg + 9) % 360) + 360) % 360 / 18) % 20;
  const mult: Mult =
    r >= d.doubleIn ? 2 : r >= d.tripleIn && r <= d.tripleOut ? 3 : 1;
  return { sector: SECTORS[idx], mult };
}

/** Kurzform: T20, D16, 5, 25, Bull, 0 */
export function label(f: Field): string {
  if (f.sector === 0 || f.mult === 0) return '0';
  if (f.sector === 25) return f.mult === 2 ? 'Bull' : '25';
  return (f.mult === 3 ? 'T' : f.mult === 2 ? 'D' : '') + f.sector;
}

/** Ausgeschrieben, z. B. „Triple 20“. */
export function longLabel(f: Field): string {
  if (f.sector === 0 || f.mult === 0) return 'Fehlwurf';
  if (f.sector === 25) return f.mult === 2 ? 'Bull (50)' : 'Single Bull (25)';
  return (f.mult === 3 ? 'Triple ' : f.mult === 2 ? 'Double ' : 'Single ') + f.sector;
}

/** Alle 62 zählenden Felder. */
export const ALL_FIELDS: Field[] = [
  ...SECTORS.flatMap((s) => ([1, 2, 3] as Mult[]).map((mult) => ({ sector: s as number, mult }))),
  { sector: 25, mult: 1 }, { sector: 25, mult: 2 },
];
