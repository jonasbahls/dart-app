import { useEffect, useMemo, useState } from 'preact/hooks';
import { analyse, Analysis, makePlan, Skill, Unit, unitDone } from '../core/analysis';
import { longLabel } from '../core/board';
import type { Game } from '../core/game';
import { playersOf } from '../core/stats';
import type { Training, TrainingOptions } from '../core/training';
import { loadGames, loadPlan, loadTrainings, mainPlayer, savePlan } from '../services/storage';
import { num } from './GameScreen';

const VERDICT = { weak: 'Schwäche', ok: 'Im Rahmen', strong: 'Stärke', few: 'Zu wenig Würfe' } as const;
const show = (s: Skill, v: number) => (s.unit === 'percent' ? `${Math.round(100 * v)} %` : num(v));

function SkillRow({ s }: { s: Skill }) {
  // Der Vergleichswert steht immer in der Mitte, damit alle Balken gleich zu lesen sind.
  const width = s.expected ? Math.min(100, (50 * s.value) / s.expected) : 0;
  return (
    <li class={s.verdict}>
      <h3>{s.name}</h3><strong>{VERDICT[s.verdict]}</strong>
      {s.verdict === 'few' ? <p>{s.n} von {s.need} nötigen {s.what}</p> : (
        <>
          <i aria-hidden="true"><b style={{ width: `${width}%` }} /><u /></i>
          <p>Du: <b>{show(s, s.value)}</b>, üblich: {show(s, s.expected)} ({s.n} {s.what})</p>
        </>
      )}
    </li>
  );
}

export function PlanScreen({ game, onStart, onBack }: { game: Game | null; onStart: (o: TrainingOptions, player: string) => void; onBack: () => void }) {
  const [data, setData] = useState<{ games: Game[]; trainings: Training[] } | null>(null);
  const [error, setError] = useState('');
  const main = useMemo(mainPlayer, []);
  const [name, setName] = useState('');
  const [plan, setPlan] = useState<{ units: Unit[]; since: number } | null>(null);

  useEffect(() => {
    Promise.all([loadGames(), loadTrainings()]).then(([games, trainings]) =>
      setData({ games: game && !games.some((g) => g.id === game.id) ? [...games, game] : games, trainings }),
    () => setError('Die gespeicherten Spiele können nicht gelesen werden.'));
  }, []);

  const players = useMemo(() => (data ? playersOf(data.games, main) : []), [data]);
  const player = name || players[0] || main;
  const a: Analysis | null = useMemo(() => data && analyse(data.games, data.trainings, player, main), [data, player]);
  const day = new Date().toDateString();
  const renew = () => {
    const next = { day, player, since: Date.now(), units: makePlan(a!) };
    savePlan(next); setPlan(next);
  };
  useEffect(() => {
    if (!a) return;
    // Der Plan bleibt den Tag über gleich, auch wenn neue Würfe die Auswertung ändern.
    const old = loadPlan();
    if (old && old.day === day && old.player === player) setPlan(old); else renew();
  }, [a]);

  const done = plan && data ? plan.units.map((u) => unitDone(u, data.trainings, player, main, plan.since)) : [];
  const next = done.indexOf(false);
  const tried = a ? a.doubles.filter((d) => d.n >= 5) : [];
  return (
    <main class="page stats">
      <header class="bar"><button class="quiet" onClick={onBack}>Zurück</button><h1>Trainingsplan</h1></header>
      {error && <p class="warn" role="alert">{error}</p>}
      {players.length > 1 && <label class="field">Spieler
        <select value={player} onChange={(e) => setName(e.currentTarget.value)}>{players.map((p) => <option key={p}>{p}</option>)}</select></label>}
      {!a || !plan ? !error && <p class="hint">Wird geladen …</p> : (
        <>
          <section>
            <h2>Heute</h2>
            <ol class="plan">
              {plan.units.map((u, i) => (
                <li key={i} class={done[i] ? 'done' : ''}>
                  <div><h3>{u.title}</h3><p>{u.why}</p><p>{u.goal}</p></div>
                  {done[i] ? <strong>✓ Erledigt</strong>
                    : <button class={i === next ? 'primary' : ''} aria-label={`${u.title} starten`} onClick={() => onStart(u.options, player)}>Starten</button>}
                </li>
              ))}
            </ol>
            {next < 0 && <p>Alles geschafft für heute!</p>}
            <button onClick={renew}>Neuen Plan erstellen</button>
          </section>
          <section>
            <h2>Deine Schwächen</h2>
            {a.average === null ? <p class="cam-text">Dafür brauche ich mehr Würfe. Spiele mindestens 60 Pfeile in normalen Spielen, am besten mehrere Legs bis zum Ende.</p>
              : a.findings.length ? <ol class="findings">{a.findings.slice(0, 4).map((f) => <li key={f.title}><h3>{f.title}</h3><p>{f.text}</p></li>)}</ol>
                : <p class="cam-text">{a.skills.some((s) => s.verdict === 'few') ? 'Bisher ist keine klare Schwäche zu erkennen. Mit mehr Würfen wird das Bild genauer.' : 'Keine klare Schwäche, dein Spiel ist ausgeglichen.'}</p>}
          </section>
          {a.average !== null && <section>
            <h2>Alle Bereiche</h2>
            <ul class="skills">{a.skills.map((s) => <SkillRow key={s.id} s={s} />)}</ul>
            <p class="hint">Der Strich in der Mitte ist der übliche Wert für einen Spieler mit deinem Average (Ø {num(a.average)}). Er ist berechnet, nicht bei echten Spielern gemessen.</p>
          </section>}
          {tried.length > 0 && <section>
            <h2>Deine Doppel</h2>
            <table class="entries"><thead><tr><th>Feld</th><th>Treffer</th><th>Quote</th></tr></thead>
              <tbody>{tried.slice(0, 10).map((d) => <tr key={d.sector}><td>{longLabel({ sector: d.sector, mult: 2 })}</td><td>{d.hits} von {d.n}</td><td>{Math.round((100 * d.hits) / d.n)} %</td></tr>)}</tbody></table>
          </section>}
          <p class="hint">Ausgewertet: deine letzten {a.sources} Spiele und Trainings auf diesem Gerät, höchstens 40.</p>
        </>
      )}
    </main>
  );
}
