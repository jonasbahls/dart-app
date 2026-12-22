import { useEffect, useState } from 'preact/hooks';
import { LEVELS } from '../core/bot';
import type { Config, NewPlayer } from '../core/game';
import { START_AVERAGE } from '../core/adapt';
import { estimateOpponent, Setup } from '../services/storage';

export function Choice<T extends string | number>({ label, value, options, onChange }:
  { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <fieldset class="choice">
      <legend>{label}</legend>
      <div>{options.map(([v, text]) => (
        <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>
      ))}</div>
    </fieldset>
  );
}

function Stepper({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <fieldset class="stepper">
      <legend>{label}</legend>
      <div>
        <button type="button" aria-label={`${label} weniger`} disabled={value <= 1} onClick={() => onChange(value - 1)}>−</button>
        <output>{value}</output>
        <button type="button" aria-label={`${label} mehr`} disabled={value >= 15} onClick={() => onChange(value + 1)}>+</button>
      </div>
    </fieldset>
  );
}

interface Props { initial: Setup; running: boolean; onStart: (s: Setup) => void; onBack: () => void }

export function SetupScreen({ initial, running, onStart, onBack }: Props) {
  const [config, setConfig] = useState(initial.config);
  const [players, setPlayers] = useState(initial.players);
  const patch = (i: number, p: Partial<NewPlayer>) => setPlayers(players.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const humans = players.filter((p) => p.level === undefined).length;
  const adapts = players.some((p) => p.level === 0), names = players.filter((p) => p.level === undefined).map((p) => p.name.trim()).join('\n');
  const [strength, setStrength] = useState<number | null>(null);
  useEffect(() => {
    if (!adapts) return;
    let live = true;
    estimateOpponent(names.split('\n')).then((a) => { if (live) setStrength(a); }, () => {});
    return () => { live = false; };
  }, [adapts, names]);
  const set = (c: Partial<Config>) => setConfig({ ...config, ...c });
  // Gleiche Namen würden in der Statistik zusammengezählt.
  const freeName = () => { let n = players.length + 1; while (players.some((p) => p.name.trim() === `Spieler ${n}`)) n++; return `Spieler ${n}`; };
  const start = () => onStart({ config, players: players.map((p, i) => ({ ...p, name: p.name.trim() || `Spieler ${i + 1}` })) });
  return (
    <main class="page">
      <header class="bar"><button class="quiet" onClick={onBack}>Zurück</button><h1>Neues Spiel</h1></header>
      <div class="form">
        <Choice label="Punkte" value={config.start} options={[[301, '301'], [501, '501'], [701, '701']]} onChange={(start) => set({ start })} />
        <Choice label="Ausmachen" value={config.out} options={[['double', 'Double Out'], ['single', 'Single Out']]} onChange={(out) => set({ out })} />
        <Stepper label="Legs zum Satzgewinn" value={config.legsToWin} onChange={(legsToWin) => set({ legsToWin })} />
        <Stepper label="Sätze zum Sieg" value={config.setsToWin} onChange={(setsToWin) => set({ setsToWin })} />
        <fieldset class="players">
          <legend>Spieler (der erste beginnt)</legend>
          {players.map((p, i) => (
            <div class="player-row" key={i}>
              {p.level === undefined
                ? <input value={p.name} maxLength={16} aria-label={`Name Spieler ${i + 1}`} autocomplete="off"
                    onFocus={(e) => e.currentTarget.select()} onInput={(e) => patch(i, { name: e.currentTarget.value })} />
                : <select value={p.level} aria-label={`Stärke ${p.name}`} onChange={(e) => {
                    const level = Number(e.currentTarget.value); patch(i, { level, name: level ? `Computer ${level}` : 'Computer' });
                  }}>
                    <option value={0}>Passt sich an</option>
                    {LEVELS.map((l) => <option key={l.level} value={l.level}>Computer {l.level} (Ø {l.average})</option>)}
                  </select>}
              {i > 0 && <button type="button" onClick={() => {
                const c = [...players]; [c[i - 1], c[i]] = [c[i], c[i - 1]]; setPlayers(c);
              }} aria-label={`${p.name} nach oben`}>↑</button>}
              {(p.level !== undefined || humans > 1) && <button type="button" onClick={() => setPlayers(players.filter((_, j) => j !== i))}>Entfernen</button>}
            </div>
          ))}
          {players.length < 6 && <div class="row">
            <button type="button" onClick={() => setPlayers([...players, { name: freeName() }])}>Spieler hinzufügen</button>
            <button type="button" onClick={() => setPlayers([...players, { name: 'Computer', level: 0 }])}>Computer hinzufügen</button>
          </div>}
          {adapts && <p class="hint">{strength === null ? `Der Computer kennt dich noch nicht. Er beginnt mit Ø ${START_AVERAGE} und passt sich nach jedem Leg an.`
            : `Der Computer spielt etwa so stark wie du, zurzeit Ø ${Math.round(strength)}. Er passt sich nach jedem Leg an.`}</p>}
        </fieldset>
      </div>
      <footer>
        {running && <p>Das laufende Spiel wird dabei beendet.</p>}
        <button class="primary big" onClick={start}>Spiel starten</button>
      </footer>
    </main>
  );
}
