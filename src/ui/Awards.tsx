import { useEffect, useMemo, useState } from 'preact/hooks';
import { awardsOf, dayOf, streak, tasksOf } from '../core/awards';
import type { Game } from '../core/game';
import { entriesOf, playersOf } from '../core/stats';
import type { Training } from '../core/training';
import { loadGames, loadTrainings, mainPlayer } from '../services/storage';

const Progress = ({ value, goal }: { value: number; goal: number }) => (
  <i class="progress" aria-hidden="true"><b style={{ width: `${(100 * value) / goal}%` }} /></i>
);

export function AwardsScreen({ game, onBack }: { game: Game | null; onBack: () => void }) {
  const [data, setData] = useState<{ games: Game[]; trainings: Training[] } | null>(null);
  const [error, setError] = useState('');
  const main = useMemo(mainPlayer, []);
  const [name, setName] = useState('');
  useEffect(() => {
    Promise.all([loadGames(), loadTrainings()]).then(([games, trainings]) =>
      setData({ games: game && !games.some((g) => g.id === game.id) ? [...games, game] : games, trainings }),
    () => setError('Die gespeicherten Spiele können nicht gelesen werden.'));
  }, []);
  const players = useMemo(() => (data ? playersOf(data.games, main) : []), [data]);
  const player = name || players[0] || main;
  const view = useMemo(() => {
    if (!data) return null;
    const entries = entriesOf(data.games, data.trainings, player, main), now = Date.now();
    return { tasks: tasksOf(entries, dayOf(now)), days: streak(entries, now), awards: awardsOf(entries) };
  }, [data, player]);

  return (
    <main class="page stats">
      <header class="bar"><button class="quiet" onClick={onBack}>Zurück</button><h1>Erfolge</h1></header>
      {error && <p class="warn" role="alert">{error}</p>}
      {players.length > 1 && <label class="field">Spieler
        <select value={player} onChange={(e) => setName(e.currentTarget.value)}>{players.map((p) => <option key={p}>{p}</option>)}</select></label>}
      {!view ? !error && <p class="hint">Wird geladen …</p> : (
        <>
          <section>
            <h2>Aufgaben für heute</h2>
            <ul class="awards tasks">{view.tasks.map((t) => (
              <li key={t.id} class={t.value >= t.goal ? 'done' : ''}><h3>{t.text}</h3>
                <strong>{t.value >= t.goal ? '✓ Geschafft' : `${t.value} von ${t.goal}`}</strong><Progress value={t.value} goal={t.goal} /></li>
            ))}</ul>
            <p>{view.days ? `Serie: ${view.days} ${view.days === 1 ? 'Tag' : 'Tage'} in Folge.` : 'Wirf heute mindestens 9 Pfeile und starte eine Serie.'}</p>
            <p class="hint">Spiele und Trainings zählen, die du heute beginnst. Morgen gibt es neue Aufgaben.</p>
          </section>
          <section>
            <h2>{view.awards.filter((a) => a.done).length} von {view.awards.length} Erfolgen</h2>
            {[...new Set(view.awards.map((a) => a.group))].map((g) => (
              <div key={g} class="award-group">
                <h3>{g}</h3>
                <ul class="awards">{view.awards.filter((a) => a.group === g).map((a) => (
                  <li key={a.id} class={a.done ? 'done' : ''}><h3>{a.name}</h3><strong>{a.done ? '✓ Geschafft' : a.goal > 1 ? `${a.value} von ${a.goal}` : 'Offen'}</strong>
                    <p>{a.text}</p>{!a.done && a.goal > 1 && <Progress value={a.value} goal={a.goal} />}</li>
                ))}</ul>
              </div>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
