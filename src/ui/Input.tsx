import { useState } from 'preact/hooks';
import { Field, longLabel, MISS } from '../core/board';
import type { Dart } from '../core/game';
import type { Settings } from '../services/storage';
import { Board } from './Board';
import { Dialog } from './Dialog';
import { Keypad } from './Keypad';

export function InputPanel({ onManual, target, settings, onSettings, onDart, onUndo, canUndo }: {
  target: Field | Field[] | null; settings: Settings; onSettings: (s: Settings) => void;
  /** Kamera-Modus: Pfeil steckt, wurde aber nicht erkannt. */
  onManual: () => void;
  onDart: (d: Dart) => void; onUndo: () => void; canUndo: boolean;
}) {
  const mode = settings.input, set = (input: Settings['input']) => () => onSettings({ ...settings, input });
  return (
    <>
      {mode === 'keys' ? <Keypad onDart={onDart} /> : mode === 'camera' ? (
        <div class="row tools">
          <button onClick={() => onDart({ ...MISS, source: 'tap' })}>Fehlwurf</button>
          <button onClick={onManual}>Von Hand</button>
        </div>
      ) : (
        <div class="board-input">
          <Board target={target} onPick={onDart} />
          <button class="miss" onClick={() => onDart({ ...MISS, source: 'tap' })}>Fehlwurf</button>
        </div>
      )}
      <div class="row tools">
        <button onClick={onUndo} disabled={!canUndo}>Rückgängig</button>
        {mode !== 'keys' && <button onClick={set('keys')}>Tasten</button>}
        {mode !== 'board' && <button onClick={set('board')}>Scheibe</button>}
        {mode !== 'camera' && <button onClick={set('camera')}>Kamera</button>}
      </div>
    </>
  );
}

export function EditDialog({ index, title, initial, warning, onApply, onClose }: {
  index: number; title?: string; initial: Dart | null; warning?: (d: Dart) => string | null;
  onApply: (d: Dart) => void; onClose: () => void;
}) {
  const [choice, setChoice] = useState<Dart | null>(initial);
  const warn = choice && warning?.(choice);
  return (
    <Dialog title={title ?? `Pfeil ${index + 1} ändern`} onClose={onClose}>
      <div class="edit">
        <Board selected={choice} onPick={setChoice} />
        <div class="edit-side">
          <p class="picked">{choice ? longLabel(choice) : 'Feld antippen'}</p>
          {warn && <p class="warn">{warn}</p>}
          <button onClick={() => setChoice({ ...MISS, source: 'tap' })}>Fehlwurf</button>
          <button class="primary" disabled={!choice} onClick={() => choice && onApply(choice)}>Übernehmen</button>
        </div>
      </div>
    </Dialog>
  );
}
