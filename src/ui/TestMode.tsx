import { useEffect, useRef, useState } from 'preact/hooks';
import { Field, label, sameField } from '../core/board';
import { Dart, newId } from '../core/game';
import { Eye } from '../services/eye';
import { clearShots, loadShots, MAX_SHOTS, saveShot, TestShot } from '../services/storage';
import { keepAwake } from '../services/wakelock';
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

  const recheck = async () => {
    setLive(false); setNote('');
    const e = (eye.current = new Eye(null));
    let ok = 0;
    setAgain({ done: 0, right: 0, total: pictures.length });
    try {
      await e.ready;
      for (let i = 0; i < pictures.length; i++) {
        const d = await e.recheck(pictures[i].shot!);
        if (d && sameField(toDart(d), pictures[i].truth!)) ok++;
        setAgain({ done: i + 1, right: ok, total: pictures.length });
      }
    } catch { setNote('Die Prüfung wurde abgebrochen.'); }
    e.close(); eye.current = null;
  };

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
      ) : <button onClick={() => { eye.current?.close(); setAgain(null); setLive(true); }}>Weiter werfen</button>}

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
      <footer>
        <div class="row">
          <button disabled={!pictures.length || (!!again && again.done < again.total && !note)} onClick={recheck}>Bilder erneut prüfen</button>
          <button disabled={!shots.length} onClick={() => { if (window.confirm('Alle Testbilder löschen?')) clearShots().then(() => { setShots([]); setAgain(null); }, () => setNote('Löschen nicht möglich.')); }}>Bilder löschen</button>
        </div>
        <p class="hint">Die letzten {MAX_SHOTS} Würfe bleiben auf diesem Gerät gespeichert.</p>
      </footer>
      {edit && current && <EditDialog index={0} title="Welches Feld war es?" initial={current.dart} onClose={() => setEdit(false)} onApply={confirm} />}
    </main>
  );
}
