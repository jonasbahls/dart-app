import { useEffect, useState } from 'preact/hooks';
import { label, longLabel, MISS } from '../core/board';
import { Dart, findDoubt, undo } from '../core/game';
import { addTrainingDart, editTrainingDart, Kind, KINDS, replayTraining, targetLabel, Training, TrainingOptions } from '../core/training';
import type { Settings } from '../services/storage';
import { keepAwake } from '../services/wakelock';
import { Board } from './Board';
import { num } from './GameScreen';
import { EditDialog, InputPanel } from './Input';
import { Doubt, Referee, settle } from './Referee';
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
  onSettings: (s: Settings) => void; onHome: () => void; onAgain: () => void; onCamera: () => void;
}

export function TrainingScreen({ training: t, settings, onTraining, onSettings, onHome, onAgain, onCamera }: Props) {
  const [edit, setEdit] = useState<{ visit: number; dart: number } | null>(null);
  const [manual, setManual] = useState(0), [adding, setAdding] = useState(false), [pulled, setPulled] = useState(false);
  useEffect(() => setPulled(false), [t]);
  useEffect(keepAwake, []);
  const s = replayTraining(t);
  const last = s.visits[s.visits.length - 1];
  const open = last && !last.done;
  const { kind } = t;
  const camera = settings.input === 'camera' && !s.done, thrown = open ? t.visits[last.index].length : 0;
  const doubt = findDoubt(t.visits);
  const add = (darts: Dart[]) => {
    let n = t;
    for (const d of darts) { n = addTrainingDart(n, d); const r = replayTraining(n); if (r.done || r.visits.at(-1)?.done) break; }
    onTraining(n, 'dart');
  };
  const fillUp = () => add(Array.from({ length: 3 - thrown }, () => ({ ...MISS, source: 'camera' as const })));
  const rate = s.darts ? `${Math.round((100 * s.hits) / s.darts)} %` : '–';
  const finished = s.visits.filter((v) => v.finished).length;
  const triesDone = s.visits.filter((v) => v.done).length;

  const big = s.done ? 'Fertig' : kind === 'free' ? (last?.scored ?? 0) : kind === 'finish' ? s.rest : targetLabel(s);
  const line = kind === 'free' ? `Average ${num(s.average)}`
    : kind === 'doubles' ? `${s.hits} Treffer mit ${s.darts} Pfeilen, ${rate}`
    : kind === 'finish' ? `${finished} von ${triesDone} geschafft` : `${s.darts} Pfeile`;
  const place = kind === 'free' ? `${s.darts} ${s.darts === 1 ? 'Pfeil' : 'Pfeile'}`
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
            return <button class={`slot${d?.maybe ? ' unsure' : ''}`} key={i} aria-label={`Pfeil ${i + 1}: ${d ? longLabel(d) : 'nicht erfasst'}, ändern`} onClick={() => setEdit({ visit: last.index, dart: i })}>{d ? label(d) + (d.maybe ? '?' : '') : '–'}</button>;
          })}
          <span class="sum">{kind === 'doubles' || kind === 'clock' ? `${last?.hits ?? 0}×` : last?.scored ?? 0}</span>
          <p class="status">{kind === 'finish' && !s.done && status === ' ' ? line : status}</p>
        </div>
      </section>
      <section class={`input${camera ? ' with-camera' : ''}`}>
        {doubt && <Doubt index={doubt.dart} dart={doubt.value} onOther={() => setEdit({ visit: doubt.visit, dart: doubt.dart })}
          onPick={(f) => onTraining(editTrainingDart(t, doubt.visit, doubt.dart, settle(doubt.value, f)),
            doubt.visit === t.visits.length - 1 ? 'dart' : 'fix')} />}
        {camera && <Referee accept thrown={thrown} manual={manual} onSetup={onCamera} closed={triesDone} onDarts={(d) => add(d)}
          onCleared={() => { if (thrown > 1) fillUp(); else if (thrown) setPulled(true); }}>
          {pulled && thrown === 1 && <button onClick={fillUp}>Gezogen: Rest als Fehlwurf</button>}
        </Referee>}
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
        ) : <InputPanel target={s.targets} settings={settings} onSettings={onSettings} canUndo={t.undo.length > 0} onManual={() => setAdding(true)}
              onDart={(d) => onTraining(addTrainingDart(t, d), 'dart')} onUndo={() => onTraining(undo(t), 'fix')} />}
      </section>
      {!s.done && s.targets.length > 0 && settings.input === 'keys' && <aside class="aim"><Board target={s.targets} /></aside>}
      {adding && !s.done && (
        <EditDialog index={thrown} title={`Pfeil ${thrown + 1} eintragen`} initial={null} onClose={() => setAdding(false)}
          onApply={(d) => { setAdding(false); if (d.mult) setManual(manual + 1); onTraining(addTrainingDart(t, d), 'dart'); }} />
      )}
      {edit && t.visits[edit.visit] && (
        <EditDialog index={edit.dart} initial={t.visits[edit.visit][edit.dart] ?? null} onClose={() => setEdit(null)}
          onApply={(d) => { onTraining(editTrainingDart(t, edit.visit, edit.dart, d), 'fix'); setEdit(null); }} />
      )}
    </main>
  );
}
