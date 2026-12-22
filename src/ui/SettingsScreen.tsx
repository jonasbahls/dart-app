import { useEffect, useState } from 'preact/hooks';
import { germanVoices, onVoices, speak, speechAvailable } from '../services/speech';
import type { Settings } from '../services/storage';
import { BackupBox } from './BackupBox';
import { Choice } from './Setup';

export function SettingsScreen({ settings, onChange, onRestored, onBack }:
  { settings: Settings; onChange: (s: Settings) => void; onRestored: () => void; onBack: () => void }) {
  const [voices, setVoices] = useState(germanVoices);
  useEffect(() => onVoices(() => setVoices(germanVoices())), []);
  const set = (s: Partial<Settings>) => onChange({ ...settings, ...s });
  return (
    <main class="page">
      <header class="bar"><button class="quiet" onClick={onBack}>Zurück</button><h1>Einstellungen</h1></header>
      <div class="form">
        <Choice label="Ansage" value={settings.speech ? 1 : 0} options={[[1, 'An'], [0, 'Aus']]} onChange={(v) => set({ speech: v === 1 })} />
        <Choice label="Tempo" value={settings.rate} options={[[0.85, 'Langsam'], [1, 'Normal'], [1.2, 'Schnell']]} onChange={(rate) => set({ rate })} />
        <label class="field">Stimme
          <select value={settings.voice} onChange={(e) => set({ voice: e.currentTarget.value })}>
            <option value="">Standard</option>
            {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
          </select>
        </label>
        <div class="field">
          <button disabled={!settings.speech || !speechAvailable()} onClick={() => speak('Einhundertachtzig! Rest 121.', settings)}>Ansage testen</button>
          {!speechAvailable() && <p>Dieser Browser hat keine Sprachausgabe.</p>}
        </div>
        <Choice label="Computer fängt an" value={settings.botStart} options={[['auto', 'Von selbst'], ['tap', 'Wenn ich tippe']]} onChange={(botStart) => set({ botStart })} />
        <Choice label="Wurftempo des Computers" value={settings.botPause} options={[[2.2, 'Langsam'], [1.3, 'Normal'], [0.6, 'Schnell']]} onChange={(botPause) => set({ botPause })} />
        <label class="field">Lieblingsdoppel
          <select value={settings.favourite} onChange={(e) => set({ favourite: Number(e.currentTarget.value) })}>
            <option value={0}>Keins</option>
            {Array.from({ length: 20 }, (_, i) => 20 - i).map((n) => <option key={n} value={n}>Double {n}</option>)}
            <option value={25}>Bull</option>
          </select>
        </label>
        <BackupBox onRestored={onRestored} />
      </div>
    </main>
  );
}
