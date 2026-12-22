import { useEffect, useState } from 'preact/hooks';
import { Field, label, longLabel, MISS } from '../core/board';
import { bestCheckout, maxFinish } from '../core/checkout';
import { addDart, Dart, editDart, Game, replay, undo, VisitInfo } from '../core/game';
import { keepAwake } from '../services/wakelock';
import type { Settings } from '../services/storage';
import { Board } from './Board';
import { Dialog } from './Dialog';
import { Keypad } from './Keypad';

interface Props {
  game: Game; settings: Settings;
  onGame: (g: Game, cause: 'dart' | 'fix') => void;
  onSettings: (s: Settings) => void;
  onHome: () => void; onRematch: () => void;
}
interface Edit { visit: number; dart: number }

const num = (n: number) => n.toFixed(1).replace('.', ',');

export function GameScreen({ game, settings, onGame, onSettings, onHome, onRematch }: Props) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [choice, setChoice] = useState<Dart | null>(null);
  const [history, setHistory] = useState(false);
  useEffect(keepAwake, []);

  const s = replay(game);
  const { config, players } = game;
  const last = s.visits[s.visits.length - 1] as VisitInfo | undefined;
  const open = last?.result === 'open';
  const over = s.winner !== null;
  const shown = over ? s.winner! : s.current;
  const rest = s.rest[shown];
  const way = over ? null : bestCheckout(rest, s.dartsLeft, config.out, settings.favourite || undefined);
  const target: Field | null = way ? way[0] : null;

  const openEdit = (visit: number, dart: number) => {
    setChoice(game.visits[visit][dart] ?? null);
    setEdit({ visit, dart });
  };
  const preview = edit && choice ? editDart(game, edit.visit, edit.dart, choice) : null;
  const apply = () => { if (preview) onGame(preview.game, 'fix'); setEdit(null); };

  const slots = (v: VisitInfo | undefined, count = 3) => Array.from({ length: count }, (_, i) => {
    const d = v && game.visits[v.index][i];
    if (!v || (!d && v.result === 'open')) return <span class="slot empty" key={i}>–</span>;
    const unused = i >= v.used;
    return (
      <button class={`slot${unused ? ' unused' : ''}`} key={i} disabled={unused && !d}
        aria-label={`Pfeil ${i + 1}: ${d ? longLabel(d) : 'nicht erfasst'}, ändern`}
        onClick={() => openEdit(v.index, i)}>{d ? label(d) : '–'}</button>
    );
  });

  // Nach einer fertigen Aufnahme bleibt sie sichtbar, bis der nächste Pfeil kommt.
  const status = !last || open ? null
    : last.wonMatch ? 'Spiel gewonnen'
    : last.wonSet && config.setsToWin > 1 ? `Satz für ${players[last.player].name}`
    : last.result === 'leg' ? `Leg für ${players[last.player].name}`
    : last.result === 'bust' ? 'Überworfen' : null;
  const sum = last?.scored ?? 0;

  return (
    <main class={`game${over ? ' over' : ''}`}>
      <header class="bar">
        <button class="quiet" onClick={onHome}>Menü</button>
        <p>{config.start} {config.out === 'double' ? 'Double Out' : 'Single Out'}
          {config.setsToWin > 1 && <span>, Satz {s.set}</span>}
          {(config.legsToWin > 1 || config.setsToWin > 1) && <span>, Leg {s.leg}</span>}</p>
        <button class="quiet" onClick={() => setHistory(true)} disabled={!s.visits.length}>Verlauf</button>
        <button class="quiet" aria-pressed={settings.speech}
          onClick={() => onSettings({ ...settings, speech: !settings.speech })}>Ansage {settings.speech ? 'an' : 'aus'}</button>
      </header>

      <section class="score">
        {players.length > 1 && (
          <ol class={`players-list${players.length > 3 ? ' many' : ''}`}>
            {players.map((p, i) => (
              <li key={p.id} class={i === shown ? 'active' : ''}>
                <b>{p.name}</b>
                <strong>{s.rest[i]}</strong>
                <span>{config.setsToWin > 1 && `Sätze ${s.sets[i]}, `}{(config.legsToWin > 1 || config.setsToWin > 1) && `Legs ${s.legs[i]}, `}Ø {num(s.stats[i].average)}</span>
              </li>
            ))}
          </ol>
        )}
        <div class="now">
          <p class="who">{players[shown].name}{players.length === 1 && !over && <span> Ø {num(s.stats[0].average)}</span>}</p>
          <p class="rest" aria-live="polite">{over ? 'Sieg' : rest}</p>
          <p class={`way${way ? '' : ' none'}`}>
            {over ? `Average ${num(s.stats[shown].average)}`
              : way ? way.map((f, i) => <span key={i} class={i ? '' : 'next'}>{label(f)}</span>)
              : rest <= maxFinish(config.out)
                ? `Kein Finish mit ${s.dartsLeft === 1 ? '1 Pfeil' : `${s.dartsLeft} Pfeilen`}` : ' '}
          </p>
        </div>
        <div class={`visit ${last && !open ? last.result : ''}`}>
          {slots(last)}
          <span class="sum">{sum}</span>
          <p class="status">{status ?? (last && !open && players.length > 1 ? `Letzte Aufnahme: ${players[last.player].name}` : ' ')}</p>
        </div>
      </section>

      <section class="input">
        {over ? (
          <div class="result">
            <table>
              <thead><tr><th></th>{players.map((p) => <th key={p.id}>{p.name}</th>)}</tr></thead>
              <tbody>
                {([
                  ['Average', (i) => num(s.stats[i].average)],
                  ['Erste 9 Pfeile', (i) => num(s.stats[i].first9)],
                  ['Höchste Aufnahme', (i) => s.stats[i].best],
                  ['100+ / 140+ / 180', (i) => `${s.stats[i].s100} / ${s.stats[i].s140} / ${s.stats[i].s180}`],
                  ['Höchstes Finish', (i) => s.stats[i].highFinish || '–'],
                  ...(config.out === 'double' ? [['Doppelquote', (i: number) => {
                    const t = s.stats[i];
                    return t.doubleAttempts ? `${Math.round((100 * t.doubleHits) / t.doubleAttempts)} % (${t.doubleHits}/${t.doubleAttempts})` : '–';
                  }] as [string, (i: number) => string]] : []),
                ] as [string, (i: number) => string | number][]).map(([t, f]) => (
                  <tr key={t}><th>{t}</th>{players.map((p, i) => <td key={p.id}>{f(i)}</td>)}</tr>
                ))}
              </tbody>
            </table>
            <div class="row">
              <button class="primary" onClick={onRematch}>Revanche</button>
              <button onClick={onHome}>Zum Menü</button>
            </div>
          </div>
        ) : settings.input === 'keys'
          ? <Keypad onDart={(d) => onGame(addDart(game, d), 'dart')} />
          : <div class="board-input">
              <Board target={target} onPick={(d) => onGame(addDart(game, d), 'dart')} />
              <button class="miss" onClick={() => onGame(addDart(game, { ...MISS, source: 'tap' }), 'dart')}>Fehlwurf</button>
            </div>}
        <div class="row tools">
          <button onClick={() => onGame(undo(game), 'fix')} disabled={!game.undo.length}>Rückgängig</button>
          {!over && <button onClick={() => onSettings({ ...settings, input: settings.input === 'keys' ? 'board' : 'keys' })}>
            {settings.input === 'keys' ? 'Scheibe zeigen' : 'Tasten zeigen'}</button>}
        </div>
      </section>

      {!over && target && settings.input === 'keys' && <aside class="aim"><Board target={target} /></aside>}

      {history && (
        <Dialog title="Verlauf" onClose={() => setHistory(false)}>
          <p class="hint">Tippe einen Pfeil an, um ihn zu ändern.</p>
          <ul class="history">
            {[...s.visits].reverse().map((v, k, all) => {
              const prev = all[k - 1];
              return (
                <>
                  {(!prev || prev.leg !== v.leg || prev.set !== v.set) &&
                    <li class="leg-head" key={`h${v.index}`}>{config.setsToWin > 1 && `Satz ${v.set}, `}Leg {v.leg}</li>}
                  <li key={v.index} class={v.result}>
                    <span class="h-name">{players[v.player].name}</span>
                    <span class="h-darts">{slots(v)}</span>
                    <span class="h-sum">{v.result === 'bust' ? 'Bust' : v.scored}</span>
                    <span class="h-rest">{v.after}</span>
                  </li>
                </>
              );
            })}
          </ul>
        </Dialog>
      )}

      {edit && (
        <Dialog title={`Pfeil ${edit.dart + 1} ändern`} onClose={() => setEdit(null)}>
          <div class="edit">
            <Board selected={choice} onPick={setChoice} />
            <div class="edit-side">
              <p class="picked">{choice ? longLabel(choice) : 'Feld antippen'}</p>
              {preview && preview.dropped > 0 && (
                <p class="warn">Dadurch endet das Leg an anderer Stelle. {preview.dropped === 1
                  ? 'Die spätere Aufnahme wird' : `${preview.dropped} spätere Aufnahmen werden`} gelöscht. Rückgängig ist möglich.</p>
              )}
              <button onClick={() => setChoice({ ...MISS, source: 'tap' })}>Fehlwurf</button>
              <button class="primary" disabled={!choice} onClick={apply}>Übernehmen</button>
            </div>
          </div>
        </Dialog>
      )}
    </main>
  );
}
