/** Erkennt an kleinen Vorschaubildern (RGBA), ob sich gerade etwas bewegt. */
export class Motion {
  private last: Uint8Array | null = null;
  /** true, solange sich etwas bewegt. Gleichmäßige Helligkeitsänderungen zählen nicht. */
  push(rgba: Uint8ClampedArray): boolean {
    const n = rgba.length / 4, grey = new Uint8Array(n);
    for (let i = 0, k = 0; i < n; i++, k += 4) grey[i] = (rgba[k] * 3 + rgba[k + 1] * 6 + rgba[k + 2]) / 10;
    const old = this.last;
    this.last = grey;
    if (!old || old.length !== n) return true;
    let a = 1, b = 1;
    for (let i = 0; i < n; i++) { a += old[i]; b += grey[i]; }
    const gain = b / a;
    let changed = 0;
    for (let i = 0; i < n; i++) if (Math.abs(grey[i] - old[i] * gain) > 20) changed++;
    return changed > n * 0.0012;
  }
}

/** Wartet nach dem Schalten der Lampe, bis die Kamera Helligkeit und Farbe fertig angepasst hat. */
export class Settle {
  private from = 0;
  private seen: { at: number; c: number[] }[] = [];
  start(at: number) { this.from = at; this.seen = []; }
  stop() { this.from = 0; }
  /** true, solange noch gewartet werden muss. */
  wait(rgba: Uint8ClampedArray, at: number): boolean {
    if (!this.from) return false;
    if (at < this.from) return true;
    const c = [0, 0, 0];
    for (let i = 0; i < rgba.length; i += 16) for (let q = 0; q < 3; q++) c[q] += rgba[i + q];
    this.seen = [...this.seen.filter((s) => at - s.at < 1000), { at, c }];
    const calm = at - this.seen[0].at > 700 && this.seen.every((s) => s.c.every((v, q) => Math.abs(v - c[q]) < 0.015 * c[q] + 1));
    if (at - this.from < 1500 || (!calm && at - this.from < 6000)) return true;
    this.from = 0;
    return false;
  }
}
