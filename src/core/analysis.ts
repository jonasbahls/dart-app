import { Field, isDouble, longLabel, points, sameField } from './board';
import { canFinish } from './checkout';
import { Dart, Game, replay } from './game';
import { chance, expectedPoints, finishChance, sigmaFor } from './skill';
import { FINISH_RANGES, replayTraining, targetsFor, Training, TrainingOptions } from './training';

const T20: Field = { sector: 20, mult: 3 };
const RECENT = 40; // so viele Spiele und Trainings zählen

export type Verdict = 'weak' | 'ok' | 'strong' | 'few';
export interface Skill {
  id: string; name: string; verdict: Verdict;
  value: number; expected: number; unit: 'percent' | 'points';
  /** Anteil, um den der Wert unter dem Vergleich liegt (negativ = darüber). */
  gap: number;
  n: number; need: number; what: string;
}
export interface Unit { title: string; why: string; goal: string; options: TrainingOptions }
export interface Finding { title: string; text: string; gap: number; unit: Unit }
export interface Analysis {
  average: number | null; sources: number; skills: Skill[]; findings: Finding[];
  doubles: { sector: number; hits: number; n: number }[];
}

/** Trefferquote gegen Vergleich. Kleine Unterschiede und Zufall gelten nicht als Schwäche. */
function rate(id: string, name: string, what: string, hits: number, expectedHits: number, n: number, need: number): Skill & { z: number } {
  const value = n ? hits / n : 0, expected = n ? expectedHits / n : 0;
  const gap = expected ? 1 - value / expected : 0;
  const z = n ? (expectedHits - hits) / Math.sqrt(Math.max(0.5, n * expected * (1 - expected))) : 0;
  return { id, name, what, value, expected, unit: 'percent', gap, n, need, z, verdict: judge(gap, z, n, need) };
}
const judge = (gap: number, z: number, n: number, need: number): Verdict =>
  n < need ? 'few' : gap >= 0.15 && z >= 1.5 ? 'weak' : gap <= -0.15 && z <= -1.5 ? 'strong' : 'ok';

const spread = (v: number[]) => {
  const mean = v.reduce((a, b) => a + b, 0) / (v.length || 1);
  return { mean, sd: Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, v.length - 1)) };
};

const RANGE_NAMES = { easy: '2 bis 40', medium: '41 bis 100', hard: '101 bis 170' } as const;
type Range = keyof typeof RANGE_NAMES;
const rangeOf = (rest: number) => (Object.keys(FINISH_RANGES) as Range[]).find((k) => rest >= FINISH_RANGES[k][0] && rest <= FINISH_RANGES[k][1]);

export function analyse(allGames: Game[], allTrainings: Training[], name: string, main: string): Analysis {
  const mine = [
    ...allGames.filter((g) => g.players.some((p) => p.level === undefined && p.name === name)).map((g) => ({ at: g.createdAt, g, t: null })),
    ...allTrainings.filter((t) => (t.player ?? main) === name).map((t) => ({ at: t.createdAt, g: null, t })),
  ].sort((a, b) => a.at - b.at).slice(-RECENT);
  const games = mine.flatMap((m) => (m.g ? [m.g] : [])), trainings = mine.flatMap((m) => (m.t ? [m.t] : []));

  const doubles = new Map<number, { hits: number; n: number }>();
  const numbers = new Map<number, { hits: number; n: number }>();
  const count = (m: typeof doubles, sector: number, hit: boolean) => {
    const c = m.get(sector) ?? { hits: 0, n: 0 };
    m.set(sector, { hits: c.hits + +hit, n: c.n + 1 });
  };
  /** Aufnahmen, die sicher noch zum Punktesammeln dienen. */
  const scoring: Dart[][] = [];
  const finishes: { rest: number; done: boolean; out: 'double' | 'single' }[] = [];
  let pts = 0, darts = 0, allPts = 0, allDarts = 0;

  for (const g of games) {
    const s = replay(g);
    for (const v of s.visits) {
      const p = g.players[v.player];
      if (p.level !== undefined || p.name !== name) continue;
      allPts += v.scored; allDarts += v.used;
      // Abgebrochene Spiele hätten einen zu hohen Average, weil die Doppel fehlen.
      if (s.winner !== null && g.config.out === 'double') { pts += v.scored; darts += v.used; }
      const thrown = g.visits[v.index].slice(0, v.used);
      if (v.before > 230 && v.result === 'normal' && thrown.length === 3 && thrown.every(Boolean)) scoring.push(thrown as Dart[]);
      if (v.result !== 'open' && canFinish(v.before, 3, g.config.out)) finishes.push({ rest: v.before, done: v.result === 'leg', out: g.config.out });
      if (g.config.out !== 'double') continue;
      let left = v.before;
      for (const d of thrown) {
        // Bei Rest 50 zielen viele nicht aufs Bull, deshalb zählt er hier nicht.
        if (d && left <= 40 && left % 2 === 0) count(doubles, left / 2, isDouble(d) && points(d) === left);
        if (d) left -= points(d);
      }
    }
  }
  for (const t of trainings) {
    const s = replayTraining(t);
    if (t.kind === 'free') for (const v of s.visits) {
      const d = t.visits[v.index];
      if (v.done && d.length === 3 && d.every(Boolean)) scoring.push(d as Dart[]);
    }
    if (t.kind === 'finish') for (const v of s.visits) if (v.done) finishes.push({ rest: t.tasks[v.task], done: v.finished, out: 'double' });
    if (t.kind === 'doubles') for (const v of s.visits)
      for (const d of t.visits[v.index].slice(0, v.used)) if (d) count(doubles, t.tasks[v.task], isDouble(d) && d.sector === t.tasks[v.task]);
    if (t.options.kind === 'clock' && t.options.ring !== 'triple') {
      let at = 0;
      for (const d of t.visits.flat()) {
        if (!d || at >= t.tasks.length) continue;
        const hit = targetsFor(t.tasks[at], t.options.ring).some((f) => sameField(f, d));
        count(t.options.ring === 'double' ? doubles : numbers, t.tasks[at], hit);
        if (hit) at++;
      }
    }
  }

  const doubleList = [...doubles].map(([sector, c]) => ({ sector, ...c })).sort((a, b) => b.n - a.n);
  const average = darts >= 60 ? (pts / darts) * 3 : allDarts >= 60 ? (allPts / allDarts) * 3 : null;
  const base = { average, sources: mine.length, doubles: doubleList };
  if (average === null) return { ...base, skills: [], findings: [] };
  const sigma = sigmaFor(average);

  const skills: Skill[] = [], findings: Finding[] = [];
  const pct = (v: number) => `${Math.round(100 * v)} %`;

  // 1. Punkte sammeln
  const sums = scoring.map((v) => v.reduce((n, d) => n + points(d), 0)), sc = spread(sums);
  const want = 3 * expectedPoints(T20, sigma), gap = 1 - sc.mean / want;
  const score: Skill = { id: 'score', name: 'Punkte sammeln', what: 'Aufnahmen', value: sc.mean, expected: want, unit: 'points', gap, n: sums.length, need: 20,
    verdict: judge(gap, (want - sc.mean) / ((sc.sd || 1) / Math.sqrt(sums.length || 1)), sums.length, 20) };
  skills.push(score);
  if (score.verdict === 'weak') findings.push({ gap, title: 'Du sammelst zu wenig Punkte', text: `Im Schnitt ${Math.round(sc.mean)} Punkte je Aufnahme, solange du noch weit vom Ausmachen weg bist. Bei deinem Average sind etwa ${Math.round(want)} üblich.`,
    unit: { title: 'Freies Werfen auf die 20', why: 'Mehr Punkte je Aufnahme', goal: `60 Pfeile auf Triple 20, Ziel: Ø ${Math.ceil(sc.mean + 3)}`, options: { kind: 'free' } } });

  // 2. Doppel
  const sum = (f: (c: { sector: number; hits: number; n: number }) => number) => doubleList.reduce((n, c) => n + f(c), 0);
  const pDouble = (sector: number) => { const f: Field = { sector, mult: 2 }; return chance(f, sigma, (x) => sameField(x, f)); };
  const hits = sum((c) => c.hits), tries = sum((c) => c.n);
  const dbl = rate('doubles', 'Doppel treffen', 'Würfe auf ein Doppel', hits, sum((c) => c.n * pDouble(c.sector)), tries, 30);
  skills.push(dbl);
  // Ein einzelnes Doppel fällt nur auf, wenn es klar schlechter läuft als die übrigen.
  const worst = doubleList.filter((c) => c.n >= 20 && tries - c.n >= 20).map((c) => {
    const others = (hits - c.hits) / (tries - c.n), r = rate('', '', '', c.hits, others * c.n, c.n, 20);
    // Bei vielen Feldern ist immer eins zufällig das schlechteste, deshalb strenger.
    return { ...c, others, gap: r.gap, weak: r.gap >= 0.3 && r.z >= 2.3 };
  }).filter((c) => c.weak).sort((a, b) => b.gap - a.gap)[0];
  if (dbl.verdict === 'weak') findings.push({ gap: dbl.gap, title: 'Deine Doppel kosten dich Legs', text: `Du triffst ${hits} von ${tries} (${pct(dbl.value)}). Bei deinem Average sind etwa ${pct(dbl.expected)} üblich.`,
    unit: { title: 'Doppel-Training, 1 bis Bull', why: 'Doppel sicherer treffen', goal: `Ziel: mindestens ${Math.max(2, Math.ceil(63 * dbl.expected))} Treffer`, options: { kind: 'doubles', pick: 'all' } } });
  if (worst) {
    const f = longLabel({ sector: worst.sector, mult: 2 });
    findings.push({ gap: worst.gap * 0.8, title: `${f} liegt dir nicht`, text: `Hier triffst du ${worst.hits} von ${worst.n} (${pct(worst.hits / worst.n)}), auf den anderen Doppeln ${pct(worst.others)}.`,
      unit: { title: `Doppel-Training, nur ${f}`, why: 'Dein schwächstes Doppel', goal: `Ziel: mindestens ${Math.max(2, Math.ceil(30 * worst.others))} Treffer mit 30 Pfeilen`, options: { kind: 'doubles', pick: worst.sector } } });
  }

  // 3. Ausmachen nach Restzahl
  const memo = { double: new Map<string, number>(), single: new Map<string, number>() };
  for (const range of Object.keys(RANGE_NAMES) as Range[]) {
    const list = finishes.filter((f) => rangeOf(f.rest) === range);
    const exp = list.reduce((n, f) => n + finishChance(f.rest, 3, sigma, f.out, memo[f.out]), 0);
    const s = rate(`finish-${range}`, `Ausmachen von ${RANGE_NAMES[range]}`, 'Aufnahmen', list.filter((f) => f.done).length, exp, list.length, range === 'hard' ? 40 : 20);
    skills.push(s);
    if (s.verdict === 'weak') findings.push({ gap: s.gap * 0.95, title: `Zu wenige Finishes von ${RANGE_NAMES[range]}`, text: `Du machst ${pct(s.value)} davon in einer Aufnahme aus. Bei deinem Average sind etwa ${pct(s.expected)} üblich.`,
      unit: { title: `Finish-Training, ${RANGE_NAMES[range]}`, why: 'Schneller ausmachen', goal: `Ziel: mindestens ${Math.max(1, Math.ceil(10 * s.expected))} von 10`, options: { kind: 'finish', range } } });
  }

  // 4. Zahlenfelder aus Around the Clock
  const nums = [...numbers].map(([sector, c]) => {
    const near = targetsFor(sector, 'any');
    return { sector, ...c, exp: c.n * chance({ sector, mult: sector === 25 ? 2 : 1 }, sigma, (f) => near.some((x) => sameField(x, f))) };
  });
  const total = (k: 'hits' | 'n' | 'exp') => nums.reduce((n, c) => n + c[k], 0);
  const clock = rate('numbers', 'Zahlenfelder treffen', 'Würfe in Around the Clock', total('hits'), total('exp'), total('n'), 40);
  skills.push(clock);
  if (clock.verdict === 'weak') findings.push({ gap: clock.gap, title: 'Einzelne Zahlen triffst du zu selten', text: `In Around the Clock triffst du mit ${pct(clock.value)} der Pfeile. Bei deinem Average sind etwa ${pct(clock.expected)} üblich.`,
    unit: { title: 'Around the Clock', why: 'Alle Zahlen sicherer treffen', goal: `Ziel: höchstens ${Math.ceil(21 / clock.expected)} Pfeile`, options: { kind: 'clock', ring: 'any' } } });

  // 5. Fällt ein Pfeil der Aufnahme ab?
  if (scoring.length >= 30) {
    const col = [0, 1, 2].map((i) => scoring.map((v) => points(v[i])));
    const low = [0, 1, 2].map((i) => {
      const a = spread(col[i]), b = spread(col.flatMap((c, j) => (j === i ? [] : c)));
      return { i, a, b, gap: 1 - a.mean / (b.mean || 1), z: (b.mean - a.mean) / Math.sqrt(a.sd ** 2 / scoring.length + b.sd ** 2 / (2 * scoring.length) || 1) };
    }).sort((x, y) => y.gap - x.gap)[0];
    if (low.gap >= 0.15 && low.z >= 2.7) findings.push({ gap: low.gap * 0.8, title: `Dein ${['erster', 'zweiter', 'dritter'][low.i]} Pfeil fällt ab`,
      text: `Er bringt im Schnitt ${low.a.mean.toFixed(0)} Punkte, die anderen beiden ${low.b.mean.toFixed(0)}.`,
      unit: { title: 'Freies Werfen mit Ruhe', why: low.i ? 'Bis zum letzten Pfeil gleich werfen' : 'Vom ersten Pfeil an da sein', options: { kind: 'free' },
        goal: low.i ? '60 Pfeile. Vor jedem Pfeil neu zielen, Stand und Tempo gleich lassen' : '60 Pfeile. Vor dem ersten Pfeil kurz durchatmen und in Ruhe zielen' } });
  }

  // 6. Liegt die Gruppe neben der Triple 20?
  const around = scoring.flat(), near = around.filter((d) => [20, 1, 5, 12, 18].includes(d.sector));
  const placed = near.filter((d): d is Dart & { x: number; y: number } => d.x !== undefined && d.y !== undefined);
  if (placed.length >= 45 && near.length >= 0.6 * around.length) {
    const x = spread(placed.map((d) => d.x)), y = spread(placed.map((d) => d.y + 103)), root = Math.sqrt(placed.length);
    const side = Math.abs(x.mean) / (x.sd || 1) >= Math.abs(y.mean) / (y.sd || 1) ? { ...x, where: x.mean > 0 ? 'rechts' : 'links' } : { ...y, where: y.mean > 0 ? 'zu tief' : 'zu hoch' };
    const mm = Math.abs(side.mean);
    if (mm >= 8 && mm / ((side.sd || 1) / root) >= 3) findings.push({ gap: Math.min(0.5, mm / 50), title: `Du wirfst auf die 20 meist ${side.where}`,
      text: `Die Mitte deiner Treffer liegt ${Math.round(mm)} mm ${side.where === 'zu tief' ? 'unter' : side.where === 'zu hoch' ? 'über' : `${side.where} neben`} der Triple 20. Das gilt nur, wenn du auch auf die Triple 20 zielst.`,
      unit: { title: 'Freies Werfen auf die 20', why: 'Gruppe zur Mitte bringen', goal: '60 Pfeile. Stand und Zielpunkt prüfen, danach die Heatmap ansehen', options: { kind: 'free' } } });
  }

  findings.sort((a, b) => b.gap - a.gap);
  return { ...base, skills, findings };
}

/** Grundübungen, falls es weniger als drei Schwächen gibt. */
const BASICS: Unit[] = [
  { title: 'Doppel-Training, 10 zufällige', why: 'Grundübung für jedes Spiel', goal: '30 Pfeile', options: { kind: 'doubles', pick: 'random' } },
  { title: 'Finish-Training, 41 bis 100', why: 'Grundübung für jedes Spiel', goal: '10 Aufgaben', options: { kind: 'finish', range: 'medium' } },
  { title: 'Around the Clock', why: 'Grundübung für jedes Spiel', goal: 'Einmal rund um die Scheibe', options: { kind: 'clock', ring: 'any' } },
  { title: 'Freies Werfen', why: 'Grundübung für jedes Spiel', goal: '60 Pfeile auf Triple 20', options: { kind: 'free' } },
];
export const sameOptions = (a: TrainingOptions, b: TrainingOptions) =>
  a.kind === b.kind && Object.entries(a).every(([k, v]) => (b as unknown as Record<string, unknown>)[k] === v);

/** Drei Übungen: zuerst die größten Schwächen, dann Grundübungen anderer Art. */
export function makePlan(a: Analysis): Unit[] {
  const plan: Unit[] = [];
  for (const u of a.findings.map((f) => f.unit)) if (plan.length < 3 && !plan.some((p) => sameOptions(p.options, u.options))) plan.push(u);
  for (const u of BASICS) if (plan.length < 3 && !plan.some((p) => p.options.kind === u.options.kind)) plan.push(u);
  return plan;
}

export const FREE_DARTS = 60;
/** Erledigt, sobald seit `since` ein passendes Training abgeschlossen wurde. */
export const unitDone = (u: Unit, trainings: Training[], name: string, main: string, since: number): boolean =>
  trainings.some((t) => {
    if (t.createdAt < since || (t.player ?? main) !== name || !sameOptions(u.options, t.options)) return false;
    const s = replayTraining(t);
    return t.kind === 'free' ? s.darts >= FREE_DARTS : s.done;
  });
