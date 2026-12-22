import { useEffect, useRef, useState } from 'preact/hooks';

export interface Point { value: number; at: number; text: string }

const date = (t: number) => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });

/** Runde Achsenwerte, die alle Punkte einschließen. */
export function ticks(min: number, max: number): number[] {
  const span = Math.max(max - min, 4), raw = span / 3, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((k) => k >= raw)!;
  const from = Math.max(0, Math.floor(min / step) * step), out = [from];
  while (out[out.length - 1] < max || out.length < 2) out.push(out[out.length - 1] + step);
  return out;
}

/** Eine Linie, ein Punkt je Spiel. Antippen oder Pfeiltasten zeigen den Wert. */
export function LineChart({ points, unit, name }: { points: Point[]; unit: (v: number) => string; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pick, setPick] = useState(points.length - 1);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  useEffect(() => setPick(points.length - 1), [points]);

  const H = 220, left = 42, right = 14, top = 12, bottom = 30;
  const y = ticks(Math.min(...points.map((p) => p.value)), Math.max(...points.map((p) => p.value)));
  const lo = y[0], hi = y[y.length - 1];
  const px = (i: number) => (points.length === 1 ? (left + width - right) / 2 : left + (i / (points.length - 1)) * (width - left - right));
  const py = (v: number) => top + (1 - (v - lo) / (hi - lo)) * (H - top - bottom);
  const at = Math.min(pick, points.length - 1), p = points[at];
  const choose = (e: PointerEvent) => {
    const x = e.clientX - box.current!.getBoundingClientRect().left;
    setPick(Math.max(0, Math.min(points.length - 1, Math.round(((x - left) / Math.max(1, width - left - right)) * (points.length - 1)))));
  };
  const key = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (d) { e.preventDefault(); setPick(Math.max(0, Math.min(points.length - 1, at + d))); }
  };
  return (
    <div class="chart">
      <p class="readout" aria-live="polite"><b>{unit(p.value)}</b><span>{date(p.at)}, {p.text}</span></p>
      <div ref={box} class="plot" tabIndex={0} role="img" aria-label={`${name}: ${points.length} Werte, zuletzt ${unit(points[points.length - 1].value)}. Mit den Pfeiltasten durchgehen.`}
        onPointerDown={choose} onPointerMove={choose} onKeyDown={key}>
        {width > 0 && (
          <svg width={width} height={H} aria-hidden="true">
            {y.map((v) => <g key={v}><line class="gridline" x1={left} x2={width - right} y1={py(v)} y2={py(v)} /><text x={left - 8} y={py(v)} class="tick-y">{v}</text></g>)}
            <line class="cross" x1={px(at)} x2={px(at)} y1={top} y2={H - bottom} />
            {points.length > 1 && <path class="line" d={'M' + points.map((q, i) => `${px(i).toFixed(1)} ${py(q.value).toFixed(1)}`).join('L')} />}
            {points.length <= 30 && points.map((q, i) => <circle key={i} class="dot" cx={px(i)} cy={py(q.value)} r={4} />)}
            <circle class="dot now" cx={px(at)} cy={py(p.value)} r={7} />
            <text class="tick-x" x={points.length === 1 ? px(0) : left} y={H - 6} text-anchor={points.length === 1 ? 'middle' : 'start'}>{date(points[0].at)}</text>
            {points.length > 1 && <text class="tick-x" x={width - right} y={H - 6} text-anchor="end">{date(points[points.length - 1].at)}</text>}
          </svg>
        )}
      </div>
    </div>
  );
}
