import { useEffect, useState } from 'preact/hooks';
import { label, longLabel } from '../core/board';
import { undo } from '../core/game';
import { addTrainingDart, editTrainingDart, Kind, KINDS, replayTraining, targetLabel, Training, TrainingOptions } from '../core/training';
import type { Settings } from '../services/storage';
import { keepAwake } from '../services/wakelock';
import { Board } from './Board';
import { num } from './GameScreen';
import { EditDialog, InputPanel } from './Input';
import { Choice } from './Setup';

const ABOUT: Record<Kind, string> = {
  free: 'Einfach werfen. Die App zählt Punkte und Average.',
  doubles: 'Drei Pfeile auf jedes Doppel. Du siehst deine Trefferquote.',
  finish: '10 Restzahlen. Für jede hast du drei Pfeile.',
  clock: 'Triff alle Zahlen der Reihe nach mit möglichst wenigen Pfeilen.',
};

export function TrainingSetup({ onStart, onBack }: { onStart: (o: TrainingOptions) => void; onBack: () => void }) {
  const [kind, setKind] = useState<Kind>('free');
  const [pick, setPick] = useState<'all' | 'random' | 'one'>('all');
  const [double, setDouble] = useState(20);
  const [range, setRange] = useState<'easy' | 'medium' | 'hard'>('easy');
  const [ring, setRing] = useState<'any' | 'double' | 'triple'>('any');
  const start = () => onStart(
    kind === 'free' ? { kind } : kind === 'doubles' ? { kind, pick: pick === 'one' ? double : pick }
      : kind === 'finish' ? { kind, range } : { kind, ring });
  return (
    <main class="page">
      <header class="bar"><button class="quiet" onClick={onBack}>Zurück</button><h1>Training</h1></header>
      <div class="form">
        <fieldset class="kinds">
          <legend>Übung</legend>
          {(Object.keys(KINDS) as Kind[]).map((k) => (
            <button type="button" key={k} aria-pressed={k === kind} onClick={() => setKind(k)}><b>{KINDS[k]}</b><span>{ABOUT[k]}</span></button>
          ))}
        </fieldset>
        {kind === 'doubles' && <Choice label="Welche Doppel" value={pick} onChange={setPick}
          options={[['all', '1 bis Bull'], ['random', '10 zufällige'], ['one', 'Nur eins']]} />}
        {kind === 'doubles' && pick === 'one' && (
          <label class="field">Doppel
            <select value={double} onChange={(e) => setDouble(Number(e.currentTarget.value))}>
              {Array.from({ length: 20 }, (_, i) => 20 - i).map((n) => <option key={n} value={n}>Double {n}</option>)}
              <option value={25}>Bull</option>
            </select>
          </label>
        )}
        {kind === 'finish' && <Choice label="Restzahlen" value={range} onChange={setRange}
          options={[['easy', '2 bis 40'], ['medium', '41 bis 100'], ['hard', '101 bis 170']]} />}
        {kind === 'clock' && <Choice label="Was zählt" value={ring} onChange={setRing}
          options={[['any', 'Ganzes Feld'], ['double', 'Nur Double'], ['triple', 'Nur Triple']]} />}
      </div>
      <footer><button class="primary big" onClick={start}>Training starten</button></footer>
    </main>
  );
}

interface Props {
  training: Training; settings: Settings;
  onTraining: (t: Training, cause: 'dart' | 'fix') => void;
  onSettings: (s: Settings) => void; onHome: () => void; onAgain: () => void;
}

export function TrainingScreen({ training: t, settings, onTraining, onSettings, onHome, onAgain }: Props) {
  const [edit, setEdit] = useState<number | null>(null);
  useEffect(keepAwake, []);
  const s = replayTraining(t);
  const last = s.visits[s.visits.length - 1];
  const open = last && !last.done;
  const { kind } = t;
  const rate = s.darts ? `${Math.round((100 * s.hits) / s.darts)} %` : '–';
  const finished = s.visits.filter((v) => v.finished).length;
  const triesDone = s.visits.filter((v) => v.done).length;

  const big = s.done ? 'Fertig' : kind === 'free' ? (last?.scored ?? 0) : kind === 'finish' ? s.rest : targetLabel(s);
  const line = kind === 'free' ? `Average ${num(s.average)}`
    : kind === 'doubles' ? `${s.hits} Treffer mit ${s.darts} Pfeilen, ${rate}`
    : kind === 'finish' ? `${finished} von ${triesDone} geschafft` : `${s.darts} Pfeile`;
  const place = kind === 'free' ? `${s.darts} Pfeile`
    : `${kind === 'finish' ? 'Aufgabe' : 'Ziel'} ${Math.min(s.task + 1, t.tasks.length)} von ${t.tasks.length}`;
  const status = !last || open || kind === 'free' || kind === 'clock' ? ' '
    : kind === 'finish' ? `${t.tasks[last.task]} ${last.finished ? 'ausgemacht' : 'nicht geschafft'}`
    : `${last.hits} Treffer auf ${label({ sector: t.tasks[last.task], mult: 2 })}`;

  const rows: [string, string | number][] =
    kind === 'free' ? [['Average', num(s.average)], ['Pfeile', s.darts], ['Höchste Aufnahme', s.best], ['100+ / 140+ / 180', `${s.s100} / ${s.s140} / ${s.s180}`]]
    : kind === 'finish' ? [['Geschafft', `${finished} von ${t.tasks.length}`],
        ['Höchstes Finish', Math.max(0, ...s.visits.filter((v) => v.finished).map((v) => t.tasks[v.task])) || '–']]
    : kind === 'clock' ? [['Pfeile', s.darts], ['Trefferquote', rate]]
    : [['Trefferquote', rate], ...[...s.perTarget].map(([n, p]) =>
        [label({ sector: n, mult: 2 }), `${p.hits} von ${p.darts}`] as [string, string])];

  return (
    <main class={`game solo${s.done ? ' over' : ''}`}>
      <header class="bar">
        <button class="quiet" onClick={onHome}>Menü</button>
        <p>{KINDS[kind]}</p>
        {kind === 'free' && !s.done && <button class="quiet" disabled={!s.darts} onClick={() => onTraining({ ...t, ended: true }, 'fix')}>Beenden</button>}
        <button class="quiet" aria-pressed={settings.speech}
          onClick={() => onSettings({ ...settings, speech: !settings.speech })}>Ansage {settings.speech ? 'an' : 'aus'}</button>
      </header>
      <section class="score">
        <div class="now">
          <p class="who">{s.done ? KINDS[kind] : place}</p>
          <p class="rest" aria-live="polite">{big}</p>
          {kind === 'finish' && !s.done
            ? <p class={`way${s.way ? '' : ' none'}`}>{s.way ? s.way.map((f, i) => <span key={i} class={i ? '' : 'next'}>{label(f)}</span>) : 'Nicht mehr möglich'}</p>
            : <p class="way none">{line}</p>}
        </div>
        <div class={`visit ${last && !open && kind !== 'free' && kind !== 'clock' ? (last.hits ? 'leg' : 'bust') : ''}`}>
          {[0, 1, 2].map((i) => {
            const d = last && t.visits[last.index][i];
            if (!last || (!d && (open || i >= last.used))) return <span class="slot empty" key={i}>–</span>;
            return <button class="slot" key={i} aria-label={`Pfeil ${i + 1}: ${d ? longLabel(d) : 'nicht erfasst'}, ändern`} onClick={() => setEdit(i)}>{d ? label(d) : '–'}</button>;
          })}
          <span class="sum">{kind === 'doubles' || kind === 'clock' ? `${last?.hits ?? 0}×` : last?.scored ?? 0}</span>
          <p class="status">{kind === 'finish' && !s.done && status === ' ' ? line : status}</p>
        </div>
      </section>
      <section class="input">
        {s.done ? (
          <>
            <div class="result">
              <table><tbody>{rows.map(([a, b]) => <tr key={a}><th>{a}</th><td>{b}</td></tr>)}</tbody></table>
            </div>
            <div class="row tools">
              <button class="primary" onClick={onAgain}>Noch einmal</button>
              <button onClick={onHome}>Zum Menü</button>
              {t.ended ? <button onClick={() => onTraining({ ...t, ended: false }, 'fix')}>Weiter werfen</button>
                : <button onClick={() => onTraining(undo(t), 'fix')}>Rückgängig</button>}
            </div>
          </>
        ) : <InputPanel target={s.targets} settings={settings} onSettings={onSettings} canUndo={t.undo.length > 0}
              onDart={(d) => onTraining(addTrainingDart(t, d), 'dart')} onUndo={() => onTraining(undo(t), 'fix')} />}
      </section>
      {!s.done && s.targets.length > 0 && settings.input === 'keys' && <aside class="aim"><Board target={s.targets} /></aside>}
      {edit !== null && last && (
        <EditDialog index={edit} initial={t.visits[last.index][edit] ?? null} onClose={() => setEdit(null)}
          onApply={(d) => { onTraining(editTrainingDart(t, last.index, edit, d), 'fix'); setEdit(null); }} />
      )}
    </main>
  );
}
