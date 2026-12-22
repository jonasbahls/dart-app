import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Game } from '../core/game';
import { averageOf, doublesOf, entriesOf, Entry, playersOf, summarize } from '../core/stats';
import type { Training } from '../core/training';
import { archiveTraining, loadGames, loadTrainings, mainPlayer, unarchiveGame } from '../services/storage';
import { num } from './GameScreen';
import { Heatmap } from './Heatmap';
import { LineChart } from './LineChart';
import { Choice } from './Setup';

const DAY = 86400000;
const percent = (v: number) => `${Math.round(v)} %`;
const when = (t: number) => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });

export function StatsScreen({ game, onBack }: { game: Game | null; onBack: () => void }) {
  const [data, setData] = useState<{ games: Game[]; trainings: Training[] } | null>(null);
  const [error, setError] = useState('');
  const main = useMemo(mainPlayer, []);
  const [name, setName] = useState('');
  const [days, setDays] = useState<7 | 30 | 0>(0);
  const [kind, setKind] = useState<'all' | 'game' | 'training'>('all');
  const [measure, setMeasure] = useState<'average' | 'doubles'>('average');
  const [all, setAll] = useState(false);

  useEffect(() => {
    Promise.all([loadGames(), loadTrainings()]).then(([games, trainings]) => {
      // Das laufende Spiel zählt schon mit.
      setData({ games: game && !games.some((g) => g.id === game.id) ? [...games, game] : games, trainings });
    }, () => setError('Die gespeicherten Spiele können nicht gelesen werden.'));
  }, []);

  const players = useMemo(() => (data ? playersOf(data.games, main) : []), [data]);
  const player = name || players[0] || main;
  const entries = useMemo(() => {
    if (!data) return [];
    const from = days ? Date.now() - days * DAY : 0;
    return entriesOf(data.games, data.trainings, player, main).filter((e) => e.at >= from && (kind === 'all' || e.kind === kind));
  }, [data, player, days, kind]);
  const s = useMemo(() => summarize(entries), [entries]);
  const throws = useMemo(() => entries.flatMap((e) => e.throws), [entries]);
  const points = useMemo(() => {
    const f = measure === 'average' ? averageOf : doublesOf;
    return entries.flatMap((e) => { const value = f(e); return value === null ? [] : [{ value, at: e.at, text: e.title }]; }).slice(-60);
  }, [entries, measure]);

  const remove = async (e: Entry) => {
    if (!window.confirm(`${e.title} vom ${when(e.at)} endgültig löschen?`)) return;
    try {
      if (e.kind === 'game') await unarchiveGame(e.id);
      else await archiveTraining({ ...data!.trainings.find((t) => t.id === e.id)!, visits: [] });
      setData({ games: data!.games.filter((g) => g.id !== e.id), trainings: data!.trainings.filter((t) => t.id !== e.id) });
    } catch { setError('Löschen nicht möglich.'); }
  };

  const tiles: [string, string, string?][] = [
    ['Average', s.average === null ? '–' : num(s.average)],
    ['Doppelquote', s.doubles === null ? '–' : percent(s.doubles), s.doubleAttempts ? `${s.doubleHits} von ${s.doubleAttempts}` : undefined],
    ['180er', `${s.s180}`], ['140+', `${s.s140}`], ['100+', `${s.s100}`],
    ['Höchstes Finish', s.highFinish ? `${s.highFinish}` : '–'],
    ['Bestes 501-Leg', s.bestLeg ? `${s.bestLeg}` : '–', s.bestLeg ? 'Pfeile' : undefined],
    ['Siege', s.matches ? `${s.wins}` : '–', s.matches ? `von ${s.matches}` : undefined],
  ];
  const list = [...entries].reverse();

  return (
    <main class="page stats">
      <header class="bar"><button class="quiet" onClick={onBack}>Zurück</button><h1>Statistik</h1></header>
      {error && <p class="warn" role="alert">{error}</p>}
      <div class="filters">
        {players.length > 1 && <label class="field">Spieler
          <select value={player} onChange={(e) => setName(e.currentTarget.value)}>{players.map((p) => <option key={p}>{p}</option>)}</select></label>}
        <Choice label="Zeitraum" value={days} options={[[7, '7 Tage'], [30, '30 Tage'], [0, 'Alles']]} onChange={setDays} />
        <Choice label="Was zählt" value={kind} options={[['all', 'Alles'], ['game', 'Spiele'], ['training', 'Training']]} onChange={setKind} />
      </div>
      {!data ? !error && <p class="hint">Wird geladen …</p> : !entries.length ? (
        <p class="cam-text">Hier gibt es noch keine Würfe. Spiele ein Leg oder starte ein Training.</p>
      ) : (
        <>
          <dl class="tiles">
            {tiles.map(([t, v, sub]) => <div key={t}><dt>{t}</dt><dd>{v}{sub && <small> {sub}</small>}</dd></div>)}
          </dl>
          <section>
            <h2>Verlauf</h2>
            <Choice label="Wert je Spiel" value={measure} options={[['average', 'Average'], ['doubles', 'Doppelquote']]} onChange={setMeasure} />
            {points.length ? <LineChart points={points} name={measure === 'average' ? 'Average' : 'Doppelquote'} unit={measure === 'average' ? (v) => `Ø ${num(v)}` : percent} />
              : <p class="hint">{measure === 'average' ? 'Noch kein Average in dieser Auswahl.' : 'Noch keine Würfe auf ein Doppel in dieser Auswahl.'}</p>}
          </section>
          <section><h2>Heatmap</h2><Heatmap darts={throws} /></section>
          <section>
            <h2>Alle Einträge</h2>
            <table class="entries">
              <thead><tr><th>Datum</th><th>Spiel</th><th>Ø</th><th>Doppel</th><th><span class="sr">Löschen</span></th></tr></thead>
              <tbody>{(all ? list : list.slice(0, 10)).map((e) => {
                const a = averageOf(e), d = doublesOf(e);
                return (
                  <tr key={e.id}><td>{when(e.at)}</td>
                    <td>{e.title}<small>{e.won === true ? 'Gewonnen' : e.won === false ? 'Verloren' : e.finished ? '' : 'Nicht beendet'}</small></td>
                    <td>{a === null ? '–' : num(a)}</td><td>{d === null ? '–' : percent(d)}</td>
                    <td>{e.id !== game?.id && <button class="quiet" aria-label={`${e.title} vom ${when(e.at)} löschen`} onClick={() => remove(e)}>×</button>}</td></tr>
                );
              })}</tbody>
            </table>
            {!all && list.length > 10 && <button onClick={() => setAll(true)}>Alle {list.length} zeigen</button>}
          </section>
          <p class="hint">Average: Spiele und freies Werfen. Doppelquote: Würfe, mit denen du hättest ausmachen können, und das Doppel-Training. Alles bleibt auf diesem Gerät.</p>
        </>
      )}
    </main>
  );
}
