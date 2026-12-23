import { sameField } from '../core/board';
import { follow, Frame, rectify } from './calibration';
import { Blob, blobs, Change, CV, difference, findDart, Found, Guess, guesses, Img, RADIUS, SCALE, SIZE, STRONG } from './detect';
import { apply, invert, Mat } from './homography';
import { Fix, Learned, NONE, samePlace, shift, STRICT, SURE } from './learn';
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
const CLEAR = 1000;   // echte Pfeile ändern mindestens so viel, meist das Doppelte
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

const stricter = (d: Detected): Detected => ({ ...d, sure: d.sure && d.guesses[0].p >= STRICT });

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
    // Neben der Scheibe steckt kein Pfeil.
    if (!found || Math.hypot(found.tip.x, found.tip.y) > 235 || (darts.length && Math.hypot(found.tip.x, found.tip.y) > 175)) break;
    const d = judge(found, fix);
    // Zwei Pfeile auf einmal sind schwerer zu trennen.
    darts.push(darts.length ? stricter(d) : d);
    change = without(change, found);
    parts = blobs(cv, change.map);
  }
  return { darts, more: darts.length > 0 && darts.length < max && ((parts[0]?.solid ?? 0) >= REST || (darts.length < 2 && strong > DOUBLE)) };
}

const total = (parts: { strong: number }[]) => parts.reduce((s, b) => s + b.strong, 0);

/** Stelle, die ein Pfeil verändert hat: alle Pixel und die deutlichen davon. */
interface Spot { area: Int32Array; core: Int32Array }
const spotOf = (change: Change, parts: Blob[]): Spot => {
  const area: number[] = [], core: number[] = [];
  for (const b of parts) for (const i of b.pixels) { area.push(i); if (change.map[i] >= STRONG) core.push(i); }
  return { area: Int32Array.from(area), core: Int32Array.from(core) };
};

/** Mittlere Abweichung an den Pixeln, Helligkeit vorher angeglichen: Ein Schatten zählt so nicht. */
function unlike(now: Uint8Array, old: Uint8Array, at: Int32Array): number {
  let sum = 0;
  for (let c = 0; c < 3; c++) {
    const q: number[] = [];
    for (let k = 0; k < at.length; k += 3) q.push((now[at[k] * 3 + c] + 4) / (old[at[k] * 3 + c] + 4));
    q.sort((x, y) => x - y);
    const gain = Math.min(1.6, Math.max(0.4, q[q.length >> 1] ?? 1));
    for (const i of at) sum += Math.abs(now[i * 3 + c] - gain * old[i * 3 + c]);
  }
  return sum / (at.length * 3 || 1);
}

const CELL = 58; // Kantenlänge der Felder für den Lichtausgleich in Pixeln (29 mm)
/** `old` im Licht von `now`: je Feld der mittlere Helligkeitsunterschied, dazwischen fließend. */
export function relight(cv: CV, old: Img, now: Img): Img {
  const out = new cv.Mat(SIZE, SIZE, cv.CV_8UC3), a = old.data as Uint8Array, b = now.data as Uint8Array, d = out.data as Uint8Array;
  const n = SIZE / CELL, gain = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q: number[] = [];
    for (let y = 2; y < CELL; y += 4) for (let x = 2; x < CELL; x += 4) {
      const k = ((j * CELL + y) * SIZE + i * CELL + x) * 3;
      q.push((b[k] + b[k + 1] + b[k + 2] + 12) / (a[k] + a[k + 1] + a[k + 2] + 12));
    }
    q.sort((x, y) => x - y);
    gain[j * n + i] = Math.min(2.5, Math.max(0.4, q[q.length >> 1]));
  }
  for (let y = 0; y < SIZE; y++) {
    const v = Math.min(n - 1, Math.max(0, (y + 0.5) / CELL - 0.5)), j = Math.min(n - 2, Math.floor(v)), fy = v - j;
    for (let x = 0; x < SIZE; x++) {
      const u = Math.min(n - 1, Math.max(0, (x + 0.5) / CELL - 0.5)), i = Math.min(n - 2, Math.floor(u)), fx = u - i, g = j * n + i;
      const w = (gain[g] * (1 - fx) + gain[g + 1] * fx) * (1 - fy) + (gain[g + n] * (1 - fx) + gain[g + n + 1] * fx) * fy, k = (y * SIZE + x) * 3;
      d[k] = Math.min(255, a[k] * w); d[k + 1] = Math.min(255, a[k + 1] * w); d[k + 2] = Math.min(255, a[k + 2] * w);
    }
  }
  return out;
}

/** Echte Kopie. `clone()` von OpenCV.js teilt sich den Speicher mit dem Original. */
function copy(cv: CV, m: Img): Img {
  const out = new cv.Mat(SIZE, SIZE, cv.CV_8UC3);
  (out.data as Uint8Array).set(m.data as Uint8Array);
  return out;
}

/** Verfolgt eine Scheibe über ruhige Bilder hinweg. */
export class Tracker {
  /** Zahl der Pfeile, die gerade stecken. */
  count = 0;
  /** Draufsichten vor und nach dem letzten Fund, für den Testmodus. */
  last: { before: Img; after: Img; pose: Pose } | null = null;
  /** Wo die steckenden Pfeile sind. */
  private spots: Spot[] = [];
  /** Nach dem Ziehen: So oft war etwas anders, ohne dass es ein Pfeil war. */
  private odd = -1;
  /** Die Scheibe hat sich deutlich bewegt, seit sie zuletzt leer zu sehen war. */
  private jolt = false;
  private empty: Img | null = null;
  private ref: Img | null = null;

  constructor(private cv: CV, private toImage: Mat, private learned: Learned | null = null) {}

  reset() { this.drop(); this.count = 0; this.spots = []; }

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

  private free(m: Img) { if (m !== this.empty && m !== this.ref && m !== this.last?.before && m !== this.last?.after && !m.isDeleted()) m.delete(); }

  /** Zweite Messung mit umgekehrtem Lichtausgleich. Nur was beide Male gleich ist, gilt als sicher. */
  private twice(darts: Detected[], now: Img, pose: Pose): Detected[] {
    if (!darts.some((d) => d.sure)) return darts;
    const lit = relight(this.cv, now, this.ref!), again = findDarts(this.cv, this.ref!, lit, pose, 3, this.learned).darts;
    lit.delete();
    return darts.map((d) => ({ ...d, sure: d.sure && again.some((o) => sameField(o.guesses[0].field, d.guesses[0].field)
      && Math.hypot(o.found.tip.x - d.found.tip.x, o.found.tip.y - d.found.tip.y) < 6) }));
  }

  /**
   * Prüft jeden gemerkten Pfeil einzeln: Sieht seine Stelle wieder aus wie die leere Scheibe?
   * Was sonst im Bild passiert (Schatten, schon der nächste Pfeil), stört dabei nicht.
   */
  private pulled(now: Img, pose: Pose): Look | null {
    const cv = this.cv, n = now.data as Uint8Array, e = this.empty!.data as Uint8Array, r = this.ref!.data as Uint8Array;
    const state = this.spots.map((s) => {
      const free = unlike(n, e, s.core), stuck = unlike(n, r, s.core);
      return free < 0.5 * stuck ? 'gone' : stuck < 0.6 * free ? 'here' : 'unclear';
    });
    if (!state.includes('gone')) return null;
    if (!state.includes('here')) {
      const lit = relight(cv, this.empty!, now), change = difference(cv, lit, now), parts = blobs(cv, change.map);
      const clean = parts.reduce((s, b) => s + b.solid, 0) < EMPTY;
      // Unklare Stellen: nur frei, wenn dort nichts mehr ist oder schon ein neuer Pfeil steckt.
      const sure = clean || !state.includes('unclear') || (total(parts) < HUGE && findDarts(cv, lit, now, pose, 1).darts.length > 0);
      if (sure) {
        this.count = 0; this.spots = []; this.odd = clean && !this.jolt ? -1 : 0;
        if (clean) { lit.delete(); this.keep(now, now); } else { this.keep(lit, lit); now.delete(); }
        return { kind: 'cleared' };
      }
      lit.delete();
      return null;
    }
    // Nur ein Teil ist weg: diese Stellen im Vergleichsbild wieder leer machen.
    const ref = copy(cv, this.ref!), d = ref.data as Uint8Array, from = this.empty!.data as Uint8Array;
    this.spots.forEach((s, k) => { if (state[k] === 'gone') for (const i of s.area) for (let c = i * 3; c < i * 3 + 3; c++) d[c] = from[c]; });
    this.spots = this.spots.filter((_, k) => state[k] !== 'gone');
    this.count = Math.max(1, this.spots.length);
    this.keep(ref, this.empty); now.delete();
    return { kind: 'removed' };
  }

  /**
   * Die Lampe wurde gerade geschaltet: Alles sieht anders aus, neue Pfeile gibt es dabei nicht.
   * Merkt sich die Scheibe in diesem Licht und prüft nur, ob Pfeile gezogen wurden.
   */
  relit(frame: Frame): Look {
    const r = follow(frame, this.toImage);
    if (!r.ok) return { kind: this.ref ? 'blocked' : 'lost' };
    this.toImage = r.toImage;
    const now = toImg(this.cv, rectify(frame, this.toImage, SIZE, RADIUS));
    const n = now.data as Uint8Array, had = this.count;
    if (this.ref && this.empty) {
      const e = this.empty.data as Uint8Array, d = this.ref.data as Uint8Array;
      this.spots = this.spots.filter((s) => !(unlike(n, e, s.core) < 0.5 * unlike(n, d, s.core)));
    }
    this.count = this.spots.length; this.odd = -1; this.jolt = false;
    let empty = now;
    if (this.count && this.empty) {
      // Nur hinter den Pfeilen ist die leere Scheibe geschätzt, sonst gilt das neue Bild.
      const lit = relight(this.cv, this.empty, now), from = lit.data as Uint8Array;
      empty = copy(this.cv, now);
      const to = empty.data as Uint8Array;
      for (const s of this.spots) for (const i of s.area) for (let c = i * 3; c < i * 3 + 3; c++) to[c] = from[c];
      lit.delete();
    }
    this.keep(now, empty);
    return { kind: this.count === had ? (had ? 'same' : 'ready') : this.count ? 'removed' : 'cleared' };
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
    if (moved > 2.5) this.jolt = true;
    const now = toImg(this.cv, rectify(frame, this.toImage, SIZE, RADIUS));
    const pose = cameraPose(this.toImage, frame.width, frame.height);
    if (!this.ref || !this.empty) { this.jolt = false; this.keep(now, now); return { kind: 'ready' }; }

    const cv = this.cv;
    if (this.count) {
      const l = this.pulled(now, pose);
      if (l) return l;
    }
    let ref = this.ref, change = difference(cv, ref, now), parts = blobs(cv, change.map);
    if (!parts.length || parts[0].solid < NOTICE) {
      if (!this.count) { this.odd = -1; this.jolt = false; }
      // Nichts Neues: Vergleichsbild auffrischen, damit langsames Tageslicht nicht stört.
      this.keep(now, this.count ? this.empty : now);
      return { kind: 'same' };
    }
    let strong = total(parts);
    if (strong > DOUBLE) {
      // Viel Änderung: vielleicht nur ein Schatten, der gekommen oder gegangen ist.
      const lit = relight(cv, ref, now), c = difference(cv, lit, now), p = blobs(cv, c.map);
      if (!p.length || p[0].solid < NOTICE) {
        lit.delete();
        this.keep(now, this.count ? relight(cv, this.empty, now) : now);
        return { kind: 'same' };
      }
      if (total(p) < 0.5 * strong) { ref = lit; change = c; parts = p; strong = total(p); } else lit.delete();
    }
    const drop = () => { now.delete(); if (ref !== this.ref) ref.delete(); };
    if (strong > HUGE) { drop(); return { kind: 'blocked' }; }
    // Ist die Scheibe beim Ziehen verrutscht, bleiben kleine Reste: Nur Deutliches ist ein Pfeil.
    const faint = this.odd >= 0 && this.jolt && parts[0].solid < CLEAR;
    const { darts: seen, more } = faint ? { darts: [], more: false } : findDarts(cv, ref, now, pose, 3, this.learned);
    // Verrutschte Scheibe: immer nachfragen. Wechselnder Schatten: nur, wenn es nicht ganz klar ist.
    const darts = this.odd >= 0 && this.jolt ? seen.map((d) => ({ ...d, sure: false })) : ref !== this.ref ? this.twice(seen.map(stricter), now, pose) : seen;
    // Direkt nach dem Ziehen bleibt manchmal ein Rest, z. B. weil die Scheibe verrutscht ist: neues leeres Bild.
    if (!darts.length && !absorb && this.odd >= 0 && ++this.odd >= 2) {
      if (ref !== this.ref) ref.delete();
      this.odd = -1; this.jolt = false; this.keep(now, now);
      return { kind: 'same' };
    }
    if (!accept || (!darts.length && !absorb)) { drop(); return { kind: 'blocked' }; }
    this.spots.push(spotOf(change, parts));
    // Von Hand eingetragen, aber für die Kamera nicht als Pfeil zu erkennen: trotzdem merken.
    if (!darts.length) { this.odd = -1; this.count++; this.keep(now, this.empty); this.free(ref); return { kind: 'same' }; }
    this.odd = -1;
    this.count += darts.length;
    this.keep(now, this.empty, { before: ref, after: now, pose });
    return absorb ? { kind: 'same' } : { kind: 'darts', darts, more };
  }
}
