import { useEffect, useState } from 'preact/hooks';
import { backupInfo, importBackup, markBackup, prepareBackup, Restored } from '../services/backup';

const day = (t: number) => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

export function BackupBox({ onRestored }: { onRestored: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [bad, setBad] = useState(false);
  const [last, setLast] = useState(backupInfo);
  const tell = (text: string, isBad = false) => { setNote(text); setBad(isBad); };
  // Schon beim Öffnen vorbereiten: Safari erlaubt das Teilen nur direkt nach dem Antippen.
  const prepare = () => prepareBackup().then(setFile, () => tell('Die gespeicherten Spiele können nicht gelesen werden.', true));
  useEffect(() => { void prepare(); }, []);

  const save = async () => {
    if (!file) return;
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
      else {
        const url = URL.createObjectURL(file), a = document.createElement('a');
        a.href = url; a.download = file.name; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
      markBackup(); setLast(Date.now()); tell('Sicherung übergeben. Sieh kurz nach, ob die Datei angekommen ist.');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') tell('Speichern hat nicht geklappt. Versuche es noch einmal.', true);
    }
  };
  const load = async (input: HTMLInputElement) => {
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    tell('Wird eingelesen …');
    try {
      const r: Restored = await importBackup(f);
      const parts = [`${r.games} ${r.games === 1 ? 'Spiel' : 'Spiele'} und ${r.trainings} ${r.trainings === 1 ? 'Training' : 'Trainings'} übernommen.`];
      if (!r.games && !r.trainings) parts[0] = 'Alles aus dieser Sicherung ist schon auf diesem Gerät.';
      if (r.skipped) parts.push(`${r.skipped} beschädigte Einträge ausgelassen.`);
      if (r.settings) parts.push('Einstellungen und Spielernamen wiederhergestellt.');
      tell(parts.join(' '));
      if (r.settings) onRestored();
      void prepare();
    } catch (e) { tell((e as Error).message, true); }
  };
  return (
    <fieldset class="backup">
      <legend>Datensicherung</legend>
      <p>{last ? `Letzte Sicherung: ${day(last)}` : 'Noch keine Sicherung.'}</p>
      <div class="row">
        <button type="button" disabled={!file} onClick={save}>Sicherung speichern</button>
        <label class="as-button">Sicherung einlesen<input type="file" accept=".json,application/json" onChange={(e) => load(e.currentTarget)} /></label>
      </div>
      {note && <p class={bad ? 'warn' : ''} role={bad ? 'alert' : 'status'}>{note}</p>}
      <p class="hint">Die Datei enthält Spiele, Trainings, Spielernamen und Einstellungen, aber keine Kamerabilder. Beim Einlesen kommt nur Fehlendes dazu, nichts wird gelöscht.</p>
    </fieldset>
  );
}
