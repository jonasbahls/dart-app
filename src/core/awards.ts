import { form } from './adapt';
import { label } from './board';
import type { Dart } from './game';
import type { Entry } from './stats';

/** Kalendertag des Geräts als Schlüssel, z. B. „2026-3-9“. */
export const dayOf = (t: number): string => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const before = (t: number, days: number) => { const d = new Date(t); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - days); return d.getTime(); };
const count = (list: Entry[], hit: (d: Dart) => boolean) => list.reduce((n, e) => n + e.throws.filter(hit).length, 0);
const kinds = (list: Entry[], key: (d: Dart) => string | null) => new Set(list.flatMap((e) => e.throws.map(key)).filter(Boolean)).size;

// ---------- Tagesaufgaben ----------

export interface Task { id: string; text: string; goal: number; value: number }
interface TaskKind { id: string; goals: [number, number, number]; text: (n: number) => string; value: (today: Entry[], goal: number) => number; once?: boolean }

/** Ziele für Anfänger, Fortgeschrittene und Starke. Aus jeder Gruppe kommt eine Aufgabe. */
const GROUPS: TaskKind[][] = [
  [
    { id: 'darts', goals: [60, 90, 120], text: (n) => `Wirf ${n} Pfeile`, value: (l) => count(l, () => true) },
    { id: 'games', goals: [2, 2, 3], text: (n) => `Spiele ${n} Spiele zu Ende`, value: (l) => l.filter((e) => e.kind === 'game' && e.finished).length },
    { id: 'training', goals: [1, 2, 2], text: (n) => (n === 1 ? 'Mach ein Training fertig' : `Mach ${n} Trainings fertig`), value: (l) => l.filter((e) => e.kind === 'training' && e.finished && e.throws.length >= 15).length },
  ],
  [
    { id: 'doubles', goals: [4, 8, 14], text: (n) => `Triff ${n} Doppel`, value: (l) => count(l, (d) => d.mult === 2) },
    { id: 'bull', goals: [2, 4, 6], text: (n) => `Triff ${n}-mal das Bull, der grüne Ring zählt mit`, value: (l) => count(l, (d) => d.sector === 25) },
    { id: 'doublekinds', goals: [3, 5, 8], text: (n) => `Triff ${n} verschiedene Doppel`, value: (l) => kinds(l, (d) => (d.mult === 2 ? label(d) : null)) },
  ],
  [
    { id: 't20', goals: [2, 5, 12], text: (n) => `Triff ${n}-mal die Triple 20`, value: (l) => count(l, (d) => d.sector === 20 && d.mult === 3) },
    { id: 'triples', goals: [4, 8, 15], text: (n) => `Triff ${n} Triple`, value: (l) => count(l, (d) => d.mult === 3) },
    { id: 'visit', goals: [60, 85, 121], text: (n) => `Wirf ${n} oder mehr Punkte mit drei Pfeilen`, once: true, value: (l, goal) => +(Math.max(0, ...l.map((e) => e.best)) >= goal) },
  ],
];
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 15; return (Math.imul(h, 2246822507) ^ (h >>> 13)) >>> 0; };

/** Die drei Aufgaben eines Tages. Sie hängen nur vom Datum und der Form davor ab. */
export function tasksOf(entries: Entry[], day: string): Task[] {
  const today = entries.filter((e) => dayOf(e.at) === day), start = today.length ? today[0].at : Infinity;
  const own = form(entries.filter((e) => e.at < start && dayOf(e.at) !== day)) ?? 0, step = own >= 55 ? 2 : own >= 35 ? 1 : 0;
  return GROUPS.map((g, i) => {
    const k = g[hash(`${day}/${i}`) % g.length], n = k.goals[step], goal = k.once ? 1 : n;
    return { id: k.id, text: k.text(n), goal, value: Math.min(goal, k.value(today, n)) };
  });
}

// ---------- Serie ----------

const activeDays = (entries: Entry[]) => {
  const n = new Map<string, number>();
  for (const e of entries) n.set(dayOf(e.at), (n.get(dayOf(e.at)) ?? 0) + e.throws.length);
  return new Set([...n].filter(([, c]) => c >= 9).map(([d]) => d));
};
/** Tage in Folge mit mindestens neun Pfeilen. Heute darf noch fehlen. */
export function streak(entries: Entry[], now: number): number {
  const days = activeDays(entries);
  let n = 0, back = days.has(dayOf(now)) ? 0 : 1;
  while (days.has(dayOf(before(now, back)))) { n++; back++; }
  return n;
}

// ---------- Erfolge ----------

interface Rule { id: string; name: string; text: string; goal: number; group: string; value: (list: Entry[]) => number }
export interface Award { id: string; name: string; text: string; goal: number; group: string; value: number; done: boolean }

const sum = (f: (e: Entry) => number) => (l: Entry[]) => l.reduce((n, e) => n + f(e), 0);
const max = (f: (e: Entry) => number) => (l: Entry[]) => l.reduce((n, e) => Math.max(n, f(e)), 0);
const games = sum((e) => +(e.kind === 'game' && e.finished)), wins = sum((e) => +(e.won === true));
const longest = (l: Entry[]) => Math.max(0, ...l.map((e) => streak(l, e.at)));
const tasksDone = (l: Entry[]) => [...new Set(l.map((e) => dayOf(e.at)))].reduce((n, d) => n + tasksOf(l, d).filter((t) => t.value >= t.goal).length, 0);
const darts = sum((e) => e.throws.length), finish = max((e) => e.highFinish);
const leg = (n: number) => (l: Entry[]) => +l.some((e) => e.bestLeg > 0 && e.bestLeg <= n);
const average = max((e) => (e.kind === 'game' && e.finished && e.scored && e.scored.darts >= 9 ? Math.floor((e.scored.points / e.scored.darts) * 3) : 0));

const RULES: Rule[] = [
  { id: 'games1', group: 'Spiele', name: 'Angekommen', text: 'Ein Spiel zu Ende gespielt', goal: 1, value: games },
  { id: 'games25', group: 'Spiele', name: 'Stammgast', text: '25 Spiele zu Ende gespielt', goal: 25, value: games },
  { id: 'games100', group: 'Spiele', name: 'Dauerbrenner', text: '100 Spiele zu Ende gespielt', goal: 100, value: games },
  { id: 'win1', group: 'Spiele', name: 'Erster Sieg', text: 'Ein Spiel gegen einen Gegner gewonnen', goal: 1, value: wins },
  { id: 'win10', group: 'Spiele', name: 'Siegertyp', text: '10 Siege', goal: 10, value: wins },
  { id: 'rival5', group: 'Spiele', name: 'Auf Augenhöhe', text: '5 Siege gegen den Computer, der sich anpasst', goal: 5, value: sum((e) => +(e.won === true && !!e.adaptive)) },
  { id: 'v100', group: 'Punkte', name: 'Dreistellig', text: '100 oder mehr Punkte mit drei Pfeilen', goal: 1, value: sum((e) => e.s100 + e.s140 + e.s180) },
  { id: 'v140', group: 'Punkte', name: 'Fast perfekt', text: '140 oder mehr Punkte mit drei Pfeilen', goal: 1, value: sum((e) => e.s140 + e.s180) },
  { id: 'v180', group: 'Punkte', name: 'Einhundertachtzig!', text: 'Eine 180 geworfen', goal: 1, value: sum((e) => e.s180) },
  { id: 'v180x10', group: 'Punkte', name: 'Serientäter', text: 'Zehn 180er geworfen', goal: 10, value: sum((e) => e.s180) },
  { id: 'avg40', group: 'Punkte', name: 'Vierziger', text: 'Average 40 in einem ganzen Spiel', goal: 40, value: average },
  { id: 'avg50', group: 'Punkte', name: 'Fünfziger', text: 'Average 50 in einem ganzen Spiel', goal: 50, value: average },
  { id: 'avg60', group: 'Punkte', name: 'Sechziger', text: 'Average 60 in einem ganzen Spiel', goal: 60, value: average },
  { id: 'out50', group: 'Ausmachen', name: 'Sauber beendet', text: 'Finish von 50 oder mehr', goal: 50, value: finish },
  { id: 'out100', group: 'Ausmachen', name: 'Hohes Finish', text: 'Finish von 100 oder mehr', goal: 100, value: finish },
  { id: 'out130', group: 'Ausmachen', name: 'Großes Finish', text: 'Finish von 130 oder mehr', goal: 130, value: finish },
  { id: 'leg30', group: 'Ausmachen', name: 'Flottes Leg', text: '501 mit höchstens 30 Pfeilen', goal: 1, value: leg(30) },
  { id: 'leg21', group: 'Ausmachen', name: 'Schnelles Leg', text: '501 mit höchstens 21 Pfeilen', goal: 1, value: leg(21) },
  { id: 'dbl100', group: 'Ausmachen', name: 'Doppelt hält besser', text: '100 Doppel getroffen', goal: 100, value: (l) => count(l, (d) => d.mult === 2) },
  { id: 'dblall', group: 'Ausmachen', name: 'Einmal rundherum', text: 'Jedes Doppel einmal getroffen, auch das Bull', goal: 21, value: (l) => kinds(l, (d) => (d.mult === 2 ? label(d) : null)) },
  { id: 'day3', group: 'Dranbleiben', name: 'Drei am Stück', text: '3 Tage in Folge geworfen', goal: 3, value: longest },
  { id: 'day7', group: 'Dranbleiben', name: 'Ganze Woche', text: '7 Tage in Folge geworfen', goal: 7, value: longest },
  { id: 'dart1000', group: 'Dranbleiben', name: 'Warm geworfen', text: '1000 Pfeile geworfen', goal: 1000, value: darts },
  { id: 'dart10000', group: 'Dranbleiben', name: 'Eiserner Arm', text: '10000 Pfeile geworfen', goal: 10000, value: darts },
  { id: 'clock', group: 'Dranbleiben', name: 'Rund um die Uhr', text: 'Around the Clock geschafft', goal: 1, value: sum((e) => +(e.training === 'clock' && e.finished)) },
  { id: 'task10', group: 'Dranbleiben', name: 'Pflichtbewusst', text: '10 Tagesaufgaben erledigt', goal: 10, value: tasksDone },
  { id: 'task100', group: 'Dranbleiben', name: 'Disziplin', text: '100 Tagesaufgaben erledigt', goal: 100, value: tasksDone },
];

export const awardsOf = (entries: Entry[]): Award[] => RULES.map(({ value, ...r }) => {
  const v = value(entries);
  return { ...r, value: Math.min(r.goal, v), done: v >= r.goal };
});
/** Alles Erreichte als Schlüssel und Text, um Neues zu erkennen. */
export const reached = (entries: Entry[], now: number): Map<string, string> => new Map([
  ...awardsOf(entries).filter((a) => a.done).map((a): [string, string] => [a.id, `Erfolg: ${a.name}`]),
  ...tasksOf(entries, dayOf(now)).filter((t) => t.value >= t.goal).map((t): [string, string] => [`${dayOf(now)}/${t.id}`, `Tagesaufgabe geschafft: ${t.text}`]),
]);
