import { follow, Frame, rectify } from './calibration';
import { blobs, Change, CV, difference, findDart, Found, Guess, guesses, Img, RADIUS, SCALE, SIZE } from './detect';
import { apply, invert, Mat } from './homography';
import { Fix, Learned, NONE, samePlace, shift, SURE } from './learn';
import { cameraPose, Pose } from './pose';

export interface Detected { found: Found; guesses: Guess[]; sure: boolean }

export type Look =
  | { kind: 'ready' }                       // leere Scheibe gemerkt
  | { kind: 'same' }                        // nichts Neues
  /** `more`: Es gibt noch eine Änderung, die ein weiterer Pfeil sein könnte. */
  | { kind: 'darts'; darts: Detected[]; more: boolean }
  | { kind: 'cleared' }                     // alle Pfeile gezogen
  | { kind: 'removed' }                     // ein Teil der Pfeile ist weg
  | { kind: 'blocked' }                     // etwas verdeckt die Scheibe
  | { kind: 'lost' };                       // Scheibe nicht am erwarteten Platz

const NOTICE = 250;   // so viel geänderte Fläche (Pixel) ist mehr als Rauschen
const EMPTY = 900;    // höchstens so viel Abweichung hat die Scheibe ohne Pfeile
const REST = 700;     // so viel Änderung neben einem gefundenen Pfeil kann ein zweiter sein
const DOUBLE = 9500; // mehr Änderung, als ein einzelner Pfeil macht
const HUGE = 20000;   // mehr ist kein Pfeil, sondern eine Hand oder Person

export function toImg(cv: CV, rgba: Uint8ClampedArray): Img {
  const img = new cv.Mat(SIZE, SIZE, cv.CV_8UC3), d = img.data as Uint8Array;
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { d[j] = rgba[i]; d[j + 1] = rgba[i + 1]; d[j + 2] = rgba[i + 2]; }
  return img;
}

export const judge = (raw: Found, fix: Fix = NONE): Detected => {
  const found = shift(raw, fix), g = guesses(found, fix.spread);
  return { found, guesses: g, sure: g[0].p >= SURE };
};

/** Entfernt einen gefundenen Pfeil samt Flight aus der Änderung, um nach einem zweiten zu suchen. */
function without(change: Change, f: Found): Change {
  const map = change.map.slice();
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const k = j * SIZE + i;
    if (!map[k]) continue;
    const x = i / SCALE - RADIUS - f.tip.x, y = j / SCALE - RADIUS - f.tip.y;
    const s = x * f.dir.x + y * f.dir.y, o = Math.abs(x * f.dir.y - y * f.dir.x);
    if (s > -8 && o < (s > 0.45 * f.length ? 32 : 9)) map[k] = 0;
  }
  return { ...change, map };
}

/** Findet einen oder mehrere neue Pfeile zwischen zwei Draufsichten. */
export function findDarts(cv: CV, before: Img, after: Img, pose: Pose, max = 3, learned: Learned | null = null): { darts: Detected[]; more: boolean } {
  let change = difference(cv, before, after), parts = blobs(cv, change.map);
  const fix = learned && samePlace(learned.pose, pose) ? learned : NONE;
  const darts: Detected[] = [], strong = parts.reduce((s, b) => s + b.strong, 0);
  if (strong > HUGE) return { darts, more: false };
  while (darts.length < max && parts.length && parts[0].solid >= (darts.length ? REST : NOTICE)) {
    const found = findDart(change, parts, pose);
    // Reste von Flights sehen manchmal wie ein weiterer Pfeil aus, dann aber neben der Scheibe.
    if (!found || (darts.length && Math.hypot(found.tip.x, found.tip.y) > 175)) break;
    const d = judge(found, fix);
    // Zwei Pfeile auf einmal sind schwerer zu trennen: den zweiten immer bestätigen lassen.
    darts.push(darts.length ? { ...d, sure: false } : d);
    change = without(change, found);
    parts = blobs(cv, change.map);
  }
  return { darts, more: darts.length > 0 && darts.length < max && ((parts[0]?.solid ?? 0) >= REST || (darts.length < 2 && strong > DOUBLE)) };
}

/** Verfolgt eine Scheibe über ruhige Bilder hinweg. */
export class Tracker {
  /** Zahl der Pfeile, die gerade stecken. */
  count = 0;
  /** Draufsichten vor und nach dem letzten Fund, für den Testmodus. */
  last: { before: Img; after: Img; pose: Pose } | null = null;
  private empty: Img | null = null;
  private ref: Img | null = null;

  constructor(private cv: CV, private toImage: Mat, private learned: Learned | null = null) {}

  reset() { this.drop(); this.count = 0; }

  private drop() {
    for (const m of new Set([this.empty, this.ref, this.last?.before, this.last?.after])) m?.delete();
    this.empty = this.ref = this.last = null;
  }
  /** Setzt die Vergleichsbilder und gibt nicht mehr gebrauchte frei. */
  private keep(ref: Img, empty: Img | null, last = this.last) {
    const old = new Set([this.empty, this.ref, this.last?.before, this.last?.after]);
    this.ref = ref; this.empty = empty; this.last = last;
    for (const m of old) if (m && m !== ref && m !== empty && m !== last?.before && m !== last?.after) m.delete();
  }

  /**
   * Wertet ein ruhiges Bild aus. `accept` false: nur darauf warten, dass die Pfeile gezogen werden.
   * `absorb`: Der neue Pfeil wurde schon von Hand eingetragen.
   */
  look(frame: Frame, accept = true, absorb = false): Look {
    const r = follow(frame, this.toImage);
    if (!r.ok) return { kind: this.ref ? 'blocked' : 'lost' };
    // Kleine Messschwankungen nicht mitmachen, echtes Verrutschen schon.
    const back = invert(this.toImage);
    const moved = [[0, -160], [160, 0], [0, 160], [-160, 0]].reduce((s, [x, y]) => {
      const q = apply(back, apply(r.toImage, { x, y })); return s + Math.hypot(q.x - x, q.y - y) / 4;
    }, 0);
    if (moved > 0.4) this.toImage = r.toImage;
    const now = toImg(this.cv, rectify(frame, this.toImage, SIZE, RADIUS));
    const pose = cameraPose(this.toImage, frame.width, frame.height);
    if (!this.ref || !this.empty) { this.keep(now, now); return { kind: 'ready' }; }

    const cv = this.cv, change = difference(cv, this.ref, now), parts = blobs(cv, change.map);
    const strong = parts.reduce((s, b) => s + b.strong, 0);
    if (!parts.length || parts[0].solid < NOTICE) {
      // Nichts Neues: Vergleichsbild auffrischen, damit langsames Tageslicht nicht stört.
      this.keep(now, this.count ? this.empty : now);
      return { kind: 'same' };
    }
    if (this.count) {
      const rest = blobs(cv, difference(cv, this.empty, now).map);
      if (rest.reduce((s, b) => s + b.solid, 0) < EMPTY) {
        this.count = 0; this.keep(now, now);
        return { kind: 'cleared' };
      }
      // Sieht die geänderte Stelle jetzt wieder aus wie die leere Scheibe, wurde etwas entfernt.
      const e = this.empty.data as Uint8Array, a = this.ref.data as Uint8Array, b = now.data as Uint8Array;
      let was = 0, is = 0;
      for (const p of parts) for (const i of p.pixels) for (let c = i * 3; c < i * 3 + 3; c++) {
        was += Math.abs(a[c] - e[c]); is += Math.abs(b[c] - e[c]);
      }
      if (is < 0.4 * was) { this.keep(now, this.empty); return { kind: 'removed' }; }
    }
    if (strong > HUGE) { now.delete(); return { kind: 'blocked' }; }
    const { darts, more } = findDarts(cv, this.ref, now, pose, 3, this.learned);
    // Von Hand eingetragen, aber für die Kamera nicht als Pfeil zu erkennen: trotzdem merken.
    if (!darts.length && accept && absorb) { this.count++; this.keep(now, this.empty); return { kind: 'same' }; }
    if (!darts.length || !accept) { now.delete(); return { kind: 'blocked' }; }
    this.count += darts.length;
    this.keep(now, this.empty, { before: this.ref, after: now, pose });
    return absorb ? { kind: 'same' } : { kind: 'darts', darts, more };
  }
}
