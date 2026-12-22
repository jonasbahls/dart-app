import { useState } from 'preact/hooks';
import { MISS, Mult } from '../core/board';
import type { Dart } from '../core/game';

export function Keypad({ onDart }: { onDart: (d: Dart) => void }) {
  const [mult, setMult] = useState<Mult>(1);
  const send = (sector: number, m: Mult) => { onDart({ sector, mult: m, source: 'keys' }); setMult(1); };
  const toggle = (m: Mult) => setMult(mult === m ? 1 : m);
  return (
    <div class={`keypad m${mult}`}>
      {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
        <button key={n} class="key" onClick={() => send(n, mult)}>
          {mult > 1 && <small>{mult === 2 ? 'D' : 'T'}</small>}{n}
        </button>
      ))}
      <button class="key wide dbl" aria-pressed={mult === 2} onClick={() => toggle(2)}>Double</button>
      <button class="key wide tpl" aria-pressed={mult === 3} onClick={() => toggle(3)}>Triple</button>
      <button class="key" onClick={() => send(25, 1)}>25</button>
      <button class="key" onClick={() => send(25, 2)}>Bull</button>
      <button class="key wide miss" onClick={() => onDart({ ...MISS, source: 'keys' })}>Fehlwurf</button>
    </div>
  );
}
