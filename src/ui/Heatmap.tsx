import { useEffect, useRef, useState } from 'preact/hooks';
import { longLabel } from '../core/board';
import type { Dart } from '../core/game';
import { countOf, density, fieldCounts } from '../core/stats';
import { Board } from './Board';
import { Choice } from './Setup';

const CELLS = 200, RADIUS = 200;
// Eine Farbe von dunkel nach hell: mehr Treffer = heller.
const RAMP = [[29, 31, 25], [92, 58, 12], [178, 108, 10], [255, 193, 46], [255, 240, 200]];
const colour = (t: number) => {
  const k = Math.min(0.9999, Math.max(0, t)) * (RAMP.length - 1), i = Math.floor(k), f = k - i;
  return RAMP[i].map((c, q) => Math.round(c + (RAMP[i + 1][q] - c) * f));
};

export function Heatmap({ darts }: { darts: Dart[] }) {
  const placed = darts.filter((d): d is Dart & { x: number; y: number } => d.x !== undefined && d.y !== undefined);
  const [mode, setMode] = useState<'spots' | 'fields' | null>(null);
  const shown = mode ?? (placed.length >= 10 ? 'spots' : 'fields');
  const canvas = useRef<HTMLCanvasElement>(null);
  const counts = fieldCounts(darts), most = Math.max(1, ...counts.filter((c) => c.field.mult).map((c) => c.n));

  useEffect(() => {
    const g = canvas.current?.getContext('2d');
    if (!g) return;
    const d = density(placed, CELLS, RADIUS, placed.length < 100 ? 8 : 5.5), img = g.createImageData(CELLS, CELLS);
    d.forEach((v, i) => { const [r, b, c] = colour(v); img.data.set([r, b, c, Math.round(255 * Math.min(1, v * 5))], i * 4); });
    g.putImageData(img, 0, 0);
  }, [shown, darts]);

  return (
    <div class="heat">
      <Choice label="Ansicht" value={shown} options={[['spots', 'Trefferpunkte'], ['fields', 'Felder']]} onChange={setMode} />
      <div class="heat-body">
        <div>
          <div class="heat-board">
            <Board marks={[]} shade={shown === 'fields' ? (f) => `rgb(${colour(countOf(counts, f) / most).join()})` : () => 'rgb(29,31,25)'}
              title={shown === 'fields' ? 'Scheibe, häufig getroffene Felder sind heller' : 'Scheibe, Stellen mit vielen Treffern sind heller'} />
            {shown === 'spots' && <canvas ref={canvas} width={CELLS} height={CELLS} aria-hidden="true" />}
          </div>
          <p class="heat-key" aria-hidden="true"><span>wenige</span><i style={{ background: `linear-gradient(90deg, ${RAMP.map((c) => `rgb(${c.join()})`).join()})` }} /><span>viele Treffer</span></p>
        </div>
        <div>
          <h3>Häufigste Felder</h3>
          <ol class="bars">
            {counts.slice(0, 8).map((c) => (
              <li key={longLabel(c.field)}><span>{longLabel(c.field)}</span><i><b style={{ width: `${(100 * c.n) / counts[0].n}%` }} /></i>
                <em>{c.n} ({Math.round((100 * c.n) / darts.length)} %)</em></li>
            ))}
          </ol>
        </div>
      </div>
      <p class="hint">{shown === 'fields' ? `Alle ${darts.length} Pfeile.` : placed.length
        ? `${placed.length} von ${darts.length} Pfeilen. Nur mit der Kamera erkannte oder auf der Scheibe angetippte Pfeile haben einen genauen Punkt.`
        : 'Noch keine genauen Trefferpunkte. Spiele mit der Kamera oder tippe Treffer auf der Scheibe an.'}</p>
    </div>
  );
}
