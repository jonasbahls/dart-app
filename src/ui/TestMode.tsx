import { useEffect, useRef, useState } from 'preact/hooks';
import { Field, label, sameField } from '../core/board';
import { Dart, newId } from '../core/game';
import { Eye } from '../services/eye';
import { clearShots, loadLearned, loadShots, MAX_SHOTS, saveLearned, saveShot, TestShot } from '../services/storage';
import { keepAwake } from '../services/wakelock';
import { learn, Lesson, MIN_SAMPLES, Sample, samePlace } from '../vision/learn';
import type { Detected } from '../vision/tracker';
import type { Shot } from '../vision/worker';
import { EditDialog } from './Input';
import { Referee, toDart } from './Referee';

const percent = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)} %` : '–');
const bare = (d: Field): Field => ({ sector: d.sector, mult: d.mult });

const hit = (s: TestShot) => !!s.seen && !!s.truth && sameField(s.seen, s.truth);

/** Misst die Trefferquote: werfen, bestätigen, später mit denselben Bildern wiederholen. */
export function TestMode({ onBack, onCamera }: { onBack: () => void; onCamera: () => void }) {
  const [shots, setShots] = useState<TestShot[]>([]);
  const [open, setOpen] = useState<{ dart: Dart; shot: Shot }[]>([]);
  const [thrown, setThrown] = useState(0), [closed, setClosed] = useState(0);
  const [edit, setEdit] = useState(false);
  const [live, setLive] = useState(true);
  const [again, setAgain] = useState<{ done: number; right: number; total: number } | null>(null);
  const [progress, setProgress] = useState(0);
  const [note, setNote] = useState('');
  const eye = useRef<Eye | null>(null);
  useEffect(keepAwake, []);
  useEffect(() => { loadShots().then(setShots, () => setNote('Gespeicherte Bilder können nicht gelesen werden.')); }, []);
  useEffect(() => () => eye.current?.close(), []);

  const right = shots.filter(hit).length;
  const seen = shots.filter((s) => s.seen), asked = seen.filter((s) => s.seen!.maybe).length;
  const wrong = seen.filter((s) => !s.seen!.maybe && !hit(s)).length;
  const pictures = shots.filter((s) => s.shot && s.truth);
  const current = open[0];

  const store = (t: TestShot) => {
    setShots((s) => [...s, t].slice(-MAX_SHOTS));
    saveShot(t).catch(() => setNote('Die Bilder konnten nicht gespeichert werden. Prüfe den freien Speicher.'));
  };
  const confirm = (truth: Field) => {
    store({ id: newId(), at: Date.now(), shot: current.shot, seen: current.dart, truth: bare(truth) });
    setOpen((o) => o.slice(1)); setEdit(false);
  };
  const [missed, setMissed] = useState(0);
  const count = (n: number) => { if (n >= 3) { setThrown(0); setClosed(closed + 1); } else setThrown(n); };

  const [learned, setLearned] = useState(loadLearned);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [learning, setLearning] = useState(false);

  /** Prüft alle Bilder erneut. `raw`: ohne den gelernten Ausgleich. */
  const rerun = async (raw: boolean, each: (d: Detected | null, t: TestShot, done: number) => void): Promise<boolean> => {
    setLive(false); setNote('');
    const e = (eye.current = new Eye(null, loadLearned()));
    let ok = true;
    try {
      await e.ready;
      for (let i = 0; i < pictures.length; i++) each(await e.recheck(pictures[i].shot!, raw), pictures[i], i + 1);
    } catch { ok = false; setNote('Die Prüfung wurde abgebrochen.'); }
    e.close(); if (eye.current === e) eye.current = null;
    return ok;
  };
  const recheck = () => {
    let ok = 0;
    setLesson(null); setAgain({ done: 0, right: 0, total: pictures.length });
    void rerun(false, (d, t, done) => {
      if (d && sameField(toDart(d), t.truth!)) ok++;
      setAgain({ done, right: ok, total: pictures.length });
    });
  };
  const study = async () => {
    const samples: Sample[] = [], place = pictures[pictures.length - 1].shot!.pose;
    setAgain(null); setLesson(null); setLearning(true); setProgress(0);
    const ok = await rerun(true, (d, t, done) => {
      if (d && samePlace(place, t.shot!.pose)) samples.push({ found: d.found, truth: t.truth!, pose: t.shot!.pose });
      setProgress(done);
    });
    if (ok && samples.length < MIN_SAMPLES) setNote(`Vom jetzigen Kameraplatz gibt es erst ${samples.length} brauchbare Bilder, nötig sind ${MIN_SAMPLES}.`);
    else if (ok) {
      await new Promise((r) => setTimeout(r, 50)); // erst die Anzeige zeichnen lassen
      const l = learn(samples), next = l.better ? { ...l.fix, pose: place, n: samples.length, savedAt: Date.now() } : null;
      // Bringt es nichts, gilt wieder die normale Erkennung.
      if (saveLearned(next)) { setLearned(next); setLesson(l); } else setNote('Der Ausgleich konnte nicht gespeichert werden.');
    }
    setLearning(false);
  };
  const busy = learning || (!!again && again.done < again.total && !note);

  return (
    <main class="page test">
      <header class="bar"><button class="quiet" onClick={onBack}>Zurück</button><h1>Trefferquote testen</h1></header>
      {note && <p class="warn" role="alert">{note}</p>}
      {live ? (
        <Referee accept closed={closed} thrown={thrown} shots manual={missed} onSetup={onCamera}
          onDarts={(d, shot) => {
            // Nur der erste Fund gehört eindeutig zu den gespeicherten Bildern.
            if (shot && d.length === 1) setOpen((o) => [...o, { dart: d[0], shot }]);
            count(thrown + d.length);
          }}
          onCleared={() => setThrown(0)}>
          <button onClick={() => { store({ id: newId(), at: Date.now() }); setMissed(missed + 1); count(thrown + 1); }}>Pfeil nicht erkannt</button>
        </Referee>
      ) : <button onClick={() => { eye.current?.close(); eye.current = null; setAgain(null); setLesson(null); setLive(true); }} disabled={learning}>Weiter werfen</button>}

      {current ? (
        <section class="check">
          <p>Erkannt{current.dart.maybe ? ', aber unsicher' : ''}:</p>
          <strong>{label(current.dart)}</strong>
          <div class="row"><button class="primary" onClick={() => confirm(current.dart)}>Stimmt</button><button onClick={() => setEdit(true)}>Falsch</button></div>
          {open.length > 1 && <p class="hint">Danach noch {open.length - 1} zu prüfen</p>}
        </section>
      ) : live && <p class="hint">Wirf einzelne Pfeile. Nach jedem fragst du dich nur: Stimmt das Feld? Am besten auf viele verschiedene Felder zielen.</p>}

      <table><tbody>
        <tr><th>Richtig erkannt</th><td>{percent(right, shots.length)} ({right} von {shots.length})</td></tr>
        <tr><th>Nachgefragt</th><td>{asked}</td></tr>
        <tr><th>Nicht erkannt</th><td>{shots.length - seen.length}</td></tr>
        <tr><th>Sicher, aber falsch</th><td>{wrong}</td></tr>
        {again && <tr><th>Bilder erneut geprüft</th><td>{percent(again.right, again.done)} ({again.done} von {again.total})</td></tr>}
      </tbody></table>
      <section class="learn">
        <h2>Aus Testwürfen lernen</h2>
        {learning ? <p role="status">{progress < pictures.length ? `Bild ${progress} von ${pictures.length} wird geprüft …` : 'Wird ausgewertet …'}</p>
          : lesson ? (
            <>
              <p role="status"><b>{lesson.better ? 'Der Ausgleich hilft und ist ab jetzt an.' : 'Ein Ausgleich bringt bei diesen Würfen nichts. Es bleibt bei der normalen Erkennung.'}</b></p>
              <table><thead><tr><th>{lesson.before.n} Würfe</th><th>Ohne</th><th>Mit</th></tr></thead><tbody>
                <tr><th>Richtig erkannt</th><td>{lesson.before.right}</td><td>{lesson.after.right}</td></tr>
                <tr><th>Nachgefragt</th><td>{lesson.before.asked}</td><td>{lesson.after.asked}</td></tr>
                <tr><th>Sicher, aber falsch</th><td>{lesson.before.wrong}</td><td>{lesson.after.wrong}</td></tr>
              </tbody></table>
              <p class="hint">Jeder Wurf wurde nur mit dem geprüft, was aus den anderen Würfen gelernt wurde.</p>
            </>
          ) : <p>{learned ? `Ausgleich an, gelernt aus ${learned.n} Würfen.` : pictures.length < MIN_SAMPLES ? `Dafür braucht es ${MIN_SAMPLES} bestätigte Bilder, bisher sind es ${pictures.length}.` : 'Prüft, ob die Kamera immer in dieselbe Richtung danebenliegt, und gleicht das aus.'}</p>}
        <div class="row">
          <button class="primary" disabled={busy || pictures.length < MIN_SAMPLES} onClick={study}>{learned ? 'Neu lernen' : 'Jetzt lernen'}</button>
          {learned && <button disabled={busy} onClick={() => { saveLearned(null); setLearned(null); setLesson(null); }}>Ausgleich ausschalten</button>}
        </div>
      </section>
      <footer>
        <div class="row">
          <button disabled={!pictures.length || busy} onClick={recheck}>Bilder erneut prüfen</button>
          <button disabled={!shots.length || busy} onClick={() => { if (window.confirm('Alle Testbilder löschen?')) clearShots().then(() => { setShots([]); setAgain(null); }, () => setNote('Löschen nicht möglich.')); }}>Bilder löschen</button>
        </div>
        <p class="hint">Die letzten {MAX_SHOTS} Würfe bleiben auf diesem Gerät gespeichert.</p>
      </footer>
      {edit && current && <EditDialog index={0} title="Welches Feld war es?" initial={current.dart} onClose={() => setEdit(false)} onApply={confirm} />}
    </main>
  );
}
