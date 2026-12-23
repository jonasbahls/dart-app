import cvUrl from '@techstark/opencv-js/dist/opencv.js?url';
import type { Frame } from '../vision/calibration';
import type { Mat } from '../vision/homography';
import type { Learned } from '../vision/learn';
import type { Detected } from '../vision/tracker';
import type { Ask, Seen, Shot } from '../vision/worker';

/** Pfeilerkennung in einem Hintergrundprozess, damit die Oberfläche flüssig bleibt. */
export class Eye {
  private worker = new Worker(new URL('../vision/worker.ts', import.meta.url), { type: 'module' });
  private open = new Map<number, { ok: (v: never) => void; fail: (e: Error) => void }>();
  private id = 0;
  readonly ready: Promise<unknown>;

  constructor(toImage: Mat | null, learned: Learned | null = null) {
    this.worker.onmessage = (e: MessageEvent<{ id: number; value?: unknown; error?: string }>) => {
      const w = this.open.get(e.data.id);
      this.open.delete(e.data.id);
      if (e.data.error !== undefined) w?.fail(new Error(e.data.error)); else w?.ok(e.data.value as never);
    };
    this.worker.onerror = (e) => { for (const w of this.open.values()) w.fail(new Error(e.message || 'Hintergrundprozess')); this.open.clear(); };
    this.ready = this.ask({ type: 'init', url: new URL(cvUrl, location.href).href, toImage, learned });
  }
  private ask<T>(ask: Ask, move: Transferable[] = []): Promise<T> {
    const id = ++this.id;
    return new Promise<T>((ok, fail) => { this.open.set(id, { ok, fail }); this.worker.postMessage({ id, ask }, move); });
  }
  look(frame: Frame, accept: boolean, absorb: boolean, shot: boolean, relit = false): Promise<Seen> {
    return this.ask({ type: 'look', frame, accept, absorb, shot, relit }, [frame.data.buffer]);
  }
  reset() { return this.ask<null>({ type: 'reset' }); }
  /** `raw`: ohne gelernten Ausgleich. */
  recheck(shot: Shot, raw = false) { return this.ask<Detected | null>({ type: 'recheck', shot, raw }); }
  close() { this.worker.terminate(); this.open.clear(); }
}
