/// <reference lib="webworker" />
import type { Frame } from './calibration';
import { CV, RADIUS, SIZE } from './detect';
import type { Mat } from './homography';
import type { Pose } from './pose';
import type { Learned } from './learn';
import { Detected, findDarts, Look, toImg, Tracker } from './tracker';

/** Gespeicherter Wurf: Draufsicht davor und danach. */
export interface Shot { before: Blob; after: Blob; pose: Pose }
export type Ask =
  | { type: 'init'; url: string; toImage: Mat | null; learned: Learned | null }
  | { type: 'look'; frame: Frame; accept: boolean; absorb: boolean; shot: boolean; relit: boolean }
  | { type: 'reset' }
  | { type: 'recheck'; shot: Shot; raw: boolean };
export interface Seen { look: Look; count: number; shot?: Shot }

const scope = self as unknown as DedicatedWorkerGlobalScope;
let cv: CV, tracker: Tracker | null = null, learned: Learned | null = null;

async function load(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`OpenCV: ${r.status}`);
  // Als normales Skript ausführen; importScripts gibt es in Modul-Workern (Entwicklung) nicht.
  (0, eval)(await r.text());
  cv = await (scope as unknown as { cv: CV }).cv;
}

const canvas = () => new OffscreenCanvas(SIZE, SIZE);
async function toBlob(img: CV): Promise<Blob> {
  const c = canvas(), out = new ImageData(SIZE, SIZE), d = img.data as Uint8Array;
  for (let i = 0, j = 0; j < d.length; i += 4, j += 3) { out.data[i] = d[j]; out.data[i + 1] = d[j + 1]; out.data[i + 2] = d[j + 2]; out.data[i + 3] = 255; }
  c.getContext('2d')!.putImageData(out, 0, 0);
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.93 });
}
async function fromBlob(b: Blob): Promise<CV> {
  const g = canvas().getContext('2d')!;
  g.drawImage(await createImageBitmap(b), 0, 0);
  return toImg(cv, g.getImageData(0, 0, SIZE, SIZE).data);
}

async function answer(q: Ask): Promise<unknown> {
  if (q.type === 'init') { await load(q.url); learned = q.learned; tracker = q.toImage && new Tracker(cv, q.toImage, learned); return RADIUS; }
  if (q.type === 'reset') { tracker?.reset(); return null; }
  if (q.type === 'recheck') {
    const a = await fromBlob(q.shot.before), b = await fromBlob(q.shot.after);
    const { darts } = findDarts(cv, a, b, q.shot.pose, 1, q.raw ? null : learned);
    a.delete(); b.delete();
    return darts[0] ?? null satisfies Detected | null;
  }
  const look = q.relit ? tracker!.relit(q.frame) : tracker!.look(q.frame, q.accept, q.absorb), seen: Seen = { look, count: tracker!.count };
  const last = tracker!.last;
  if (q.shot && look.kind === 'darts' && last) seen.shot = { before: await toBlob(last.before), after: await toBlob(last.after), pose: last.pose };
  return seen;
}

// Nacheinander abarbeiten, damit sich zwei Bilder nie überholen.
let queue: Promise<void> = Promise.resolve();
scope.onmessage = (e: MessageEvent<{ id: number; ask: Ask }>) => {
  const { id, ask } = e.data;
  queue = queue.then(() => answer(ask)).then(
    (value) => scope.postMessage({ id, value }),
    (error) => scope.postMessage({ id, error: String((error as Error)?.message ?? error) }));
};
