import { cleanCode, CODE_LENGTH, Link, newCode } from './link';

// Kennungen für die Verbindung mit einem zweiten Gerät.
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ohne Speicher gilt es nur bis zum Schließen */ } };
const once = (k: string, make: () => string) => { let v = get(k); if (!v) { v = make(); put(k, v); } return v; };
const token = () => once('dart.link.token', () => newCode() + newCode());

/** Code, unter dem dieses Gerät als Kamera erreichbar ist. */
export const hostCode = () => once('dart.link.host', newCode);
export const renewHostCode = () => { put('dart.link.host', null); put('dart.link.token', null); return hostCode(); };
/** War dieses Gerät zuletzt die Kamera? Dann startet die App wieder so. */
export const isHost = () => get('dart.link.active') === '1';
export const setHost = (on: boolean) => put('dart.link.active', on ? '1' : null);
export const openHost = (code: string) => new Link('host', code, token());

/** Anzeige-Gerät: Code der gekoppelten Kamera. */
export const pairedCode = () => { const c = cleanCode(get('dart.link.camera') ?? ''); return c.length === CODE_LENGTH ? c : null; };
let link: Link | null = null;
/** Die eine Verbindung zur Kamera; bleibt über alle Bildschirme hinweg bestehen. */
export function cameraLink(): Link | null {
  const code = pairedCode();
  if (code && !link) link = new Link('screen', code, newCode() + newCode());
  return link;
}
export function pair(code: string | null) {
  link?.close(); link = null;
  put('dart.link.camera', code);
  return cameraLink();
}

/** Wie oft die Kamera in der letzten Stunde gestartet wurde. Viele Starts: Der Browser hat die Seite neu geladen. */
export function countStart(): number {
  let old: number[] = [];
  try { const v = JSON.parse(get('dart.link.starts') ?? '[]'); if (Array.isArray(v)) old = v; } catch { /* unlesbar: von vorn zählen */ }
  const now = Date.now(), all = [...old.filter((t) => now - t < 3600000), now].slice(-50);
  put('dart.link.starts', JSON.stringify(all));
  return all.length;
}
