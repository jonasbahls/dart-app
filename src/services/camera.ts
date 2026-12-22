export interface Lens { id: string; label: string }

/** Öffnet die Rückkamera (oder die mit diesem Namen) in Full HD. Wirft einen verständlichen Text. */
export async function openCamera(label?: string): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Dieser Browser erlaubt hier keinen Kamerazugriff. Öffne die App über ihre https-Adresse.');
  const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
  const get = (video: MediaTrackConstraints) => navigator.mediaDevices.getUserMedia({ video: { ...size, ...video }, audio: false });
  try {
    const first = await get({ facingMode: { ideal: 'environment' } });
    if (!label || lensOf(first) === label) return first;
    // Kennungen können sich nach einem Neustart ändern, deshalb über den Namen suchen.
    const wanted = (await lenses()).find((l) => l.label === label);
    if (!wanted) return first;
    stopCamera(first);
    return await get({ deviceId: { exact: wanted.id } });
  } catch (e) {
    const name = (e as DOMException).name;
    throw new Error(
      name === 'NotAllowedError' ? 'Die Kamera ist nicht erlaubt. Auf dem iPhone: Einstellungen, Apps, Safari, Kamera, „Erlauben“. Danach die App neu öffnen.'
        : name === 'NotReadableError' ? 'Die Kamera wird gerade von einer anderen App benutzt. Schließe sie und versuche es erneut.'
        : name === 'NotFoundError' ? 'Es wurde keine Kamera gefunden.' : `Die Kamera konnte nicht gestartet werden (${name}).`);
  }
}
export const stopCamera = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());

/** Verfügbare Kameras. Namen gibt es erst, nachdem der Zugriff erlaubt wurde. */
export async function lenses(): Promise<Lens[]> {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, label: d.label || `Kamera ${i + 1}` }));
}
export const lensOf = (s: MediaStream): string => s.getVideoTracks()[0]?.label ?? '';
