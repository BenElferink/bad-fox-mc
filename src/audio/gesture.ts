// The page-wide "first click, tap or key press turns the sound on". Pure and tiny: it ships in the first page load.
const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Fn', 'OS']);

export function mutedBefore(): boolean {
  try { return localStorage.getItem('bfmc.muted') === '1'; } catch { return false; }
}

type Ev = { type: string; key?: string; target?: unknown };
interface Target {
  addEventListener(type: string, fn: (e: Ev) => void, opts?: boolean): void;
  removeEventListener(type: string, fn: (e: Ev) => void, opts?: boolean): void;
}

/**
 * Calls `start` once, synchronously inside the first pointerdown or (non-modifier) keydown on `doc`, then disarms.
 * Gestures that begin inside `skip` (the toggle) are ignored: the toggle's own click handles those, so it never counts
 * twice. Returns a disarm function.
 */
export function armFirstGesture(doc: Target, start: () => void, skip?: (target: unknown) => boolean): () => void {
  const off = () => { doc.removeEventListener('pointerdown', on, true); doc.removeEventListener('keydown', on, true); };
  const on = (e: Ev) => {
    if (e.type === 'keydown' && e.key !== undefined && MODIFIERS.has(e.key)) return;
    if (skip?.(e.target)) return;
    off();
    start();
  };
  doc.addEventListener('pointerdown', on, true);
  doc.addEventListener('keydown', on, true);
  return off;
}
