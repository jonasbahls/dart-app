/*
 * Neue Version: Der Browser lädt sie im Hintergrund, zeigt aber noch die alte.
 * Kurz nach dem Start sofort umschalten, später erst im Menü, damit kein Spiel gestört wird.
 */
const YOUNG = 15000, KEY = 'dart.screen';
let ready = false, screen = 'home';

function apply() {
  if (!ready || !(screen === 'home' || (performance.now() < YOUNG && ['host', 'game', 'training'].includes(screen)))) return;
  ready = false;
  try { sessionStorage.setItem(KEY, screen); } catch { /* dann beginnt die App im Menü */ }
  location.reload();
}
export function watchUpdates() {
  const sw = navigator.serviceWorker;
  if (!sw?.controller) return; // erster Besuch: schon die neueste Version
  sw.addEventListener('controllerchange', () => { ready = true; apply(); });
}
export const atScreen = (s: string) => { screen = s; apply(); };
/** Bildschirm, der vor dem Umschalten offen war. */
export function screenBefore(): string | null {
  try { const s = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); return s; } catch { return null; }
}
