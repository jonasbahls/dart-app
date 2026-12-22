import type { Mat, Pt } from './homography';

/** Lage der Kamera vor der Scheibe: Fußpunkt auf der Scheibenebene und Abstand, in mm. */
export interface Pose { foot: Pt; distance: number }

/** Aus der Kalibrierung berechnet, unter der Annahme, dass die Bildmitte die optische Achse ist. */
export function cameraPose(m: Mat, width: number, height: number): Pose {
  const cx = width / 2, cy = height / 2, big = Math.max(width, height);
  const h = [0, 1, 2].map((c) => [m[c] - cx * m[6 + c], m[3 + c] - cy * m[6 + c], m[6 + c]]);
  const [a, b] = h;
  // Zwei Bedingungen für x = 1/f²: Achsen der Scheibe stehen senkrecht und sind gleich lang.
  const p1 = a[0] * b[0] + a[1] * b[1], q1 = -a[2] * b[2];
  const p2 = a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2, q2 = b[2] ** 2 - a[2] ** 2;
  const x = (p1 * q1 + p2 * q2) / (p1 * p1 + p2 * p2 || 1);
  let f = x > 0 ? 1 / Math.sqrt(x) : big;
  f = Math.min(3 * big, Math.max(0.5 * big, f));
  const k = h.map((v) => [v[0] / f, v[1] / f, v[2]]);
  const len = (Math.hypot(...k[0]) + Math.hypot(...k[1])) / 2;
  const [r1, r2, t] = k.map((v) => v.map((n) => n / len));
  const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const n = [r1[1] * r2[2] - r1[2] * r2[1], r1[2] * r2[0] - r1[0] * r2[2], r1[0] * r2[1] - r1[1] * r2[0]];
  return { foot: { x: -dot(r1, t), y: -dot(r2, t) }, distance: Math.abs(dot(n, t)) };
}

/** So lang (mm) erscheint eine 30 mm lange Spitze in p. Klein = Blick fast von vorn, Spitze verdeckt. */
export function tipLength(pose: Pose, p: Pt): number {
  const q = lifted(pose, p, 30);
  return Math.hypot(q.x - p.x, q.y - p.y);
}

/** Wo ein Punkt in `height` mm Höhe über p auf der Scheibenebene zu sehen ist. */
export function lifted(pose: Pose, p: Pt, height: number): Pt {
  const k = pose.distance / Math.max(1, pose.distance - height);
  return { x: pose.foot.x + (p.x - pose.foot.x) * k, y: pose.foot.y + (p.y - pose.foot.y) * k };
}
