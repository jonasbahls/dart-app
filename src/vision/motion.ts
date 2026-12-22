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
