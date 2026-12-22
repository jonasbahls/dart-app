/** Hält den Bildschirm an, solange ein Spiel offen ist (falls der Browser das kann). */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let active = true;
  const get = async () => {
    if (!active || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
    try {
      const l = await navigator.wakeLock.request('screen');
      if (active) lock = l; else void l.release();
    } catch { /* z. B. Stromsparmodus: dann eben ohne */ }
  };
  void get();
  document.addEventListener('visibilitychange', get);
  return () => {
    active = false;
    document.removeEventListener('visibilitychange', get);
    void lock?.release();
  };
}
