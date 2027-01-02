// Bindings and prompt glyphs for keyboard, gamepad and touch. Gamepad glyphs are generic: face buttons by position
// (south, east, west, north), no console names or colours. Views never name a key: they ask for an action.
import type { InputMode } from './state';

export interface Binding { label: string; key: string[]; pad: string[]; touch: string }
export type ActionId =
  | 'gas' | 'brake' | 'steer' | 'boost' | 'hop' | 'swing' | 'confirm' | 'back' | 'map' | 'phone' | 'crew' | 'jobs' | 'garage'
  | 'call' | 'rally' | 'lookback' | 'wheelUp' | 'wheelDown' | 'swap' | 'recover' | 'pause' | 'left' | 'right' | 'straight' | 'turnback' | 'tabL' | 'tabR';

export const ACTIONS: Record<ActionId, Binding> = {
  gas: { label: 'Throttle', key: ['W'], pad: ['RT'], touch: 'Right thumb up' },
  brake: { label: 'Brake', key: ['S'], pad: ['LT'], touch: 'Right thumb down' },
  steer: { label: 'Steer', key: ['A', 'D'], pad: ['LS'], touch: 'Left thumb' },
  boost: { label: 'Boost', key: ['Shift'], pad: ['LB'], touch: 'Boost' },
  hop: { label: 'Hop on / off', key: ['E'], pad: ['north'], touch: 'Hop' },
  swing: { label: 'Swing', key: ['Space'], pad: ['west'], touch: 'Swing' },
  confirm: { label: 'Select', key: ['Enter'], pad: ['south'], touch: 'Tap' },
  back: { label: 'Back', key: ['Esc'], pad: ['east'], touch: 'Back' },
  map: { label: 'Map', key: ['M'], pad: ['view'], touch: 'Phone › Map' },
  phone: { label: 'Burner', key: ['P'], pad: ['DU'], touch: 'Phone button' },
  crew: { label: 'Crew', key: ['C'], pad: ['DL'], touch: 'Phone › Crew' },
  jobs: { label: 'Objectives', key: ['O'], pad: ['DR'], touch: 'Phone › Jobs' },
  garage: { label: 'Garage', key: ['G'], pad: ['DD'], touch: 'Phone › Garage' },
  call: { label: 'Rally the crew', key: ['R'], pad: ['RB'], touch: 'Phone › Crew › Rally' },
  /** the same call inside the Crew app, where RB already means next app */
  rally: { label: 'Rally', key: ['R'], pad: ['north'], touch: 'Rally' },
  lookback: { label: 'Look back', key: ['B'], pad: ['RS●'], touch: 'Look back' },
  wheelUp: { label: 'Front wheel up', key: ['F'], pad: ['LS↑'], touch: 'Front wheel up' },
  wheelDown: { label: 'Front wheel down', key: ['V'], pad: ['LS↓'], touch: 'Front wheel down' },
  swap: { label: 'Swap traits', key: ['T'], pad: ['LS●'], touch: 'Swap traits' },
  /** in the pause menu on every input; Backspace on a keyboard */
  recover: { label: 'Back on the road', key: ['Backspace'], pad: ['Pause menu'], touch: 'Pause menu' },
  pause: { label: 'Pause', key: ['Esc'], pad: ['menu'], touch: 'Phone › Settings' },
  left: { label: 'Take the left', key: ['A'], pad: ['LS←'], touch: 'Steer left' },
  right: { label: 'Take the right', key: ['D'], pad: ['LS→'], touch: 'Steer right' },
  straight: { label: 'Go straight', key: ['1'], pad: ['east'], touch: 'Hold straight' },
  turnback: { label: 'Turn back', key: ['2'], pad: ['south'], touch: 'Brake and turn' },
  tabL: { label: 'Previous tab', key: ['Q'], pad: ['LB'], touch: 'Swipe' },
  tabR: { label: 'Next tab', key: ['E'], pad: ['RB'], touch: 'Swipe' },
};

export const esc = (s: string | number): string =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const FACE: Record<string, [number, number]> = { south: [0, 1], east: [1, 0], west: [-1, 0], north: [0, -1] };
const NAMES: Record<string, string> = {
  south: 'bottom button', east: 'right button', west: 'left button', north: 'top button',
  DU: 'D-pad up', DL: 'D-pad left', DR: 'D-pad right', DD: 'D-pad down', view: 'View button', menu: 'Menu button',
  RT: 'right trigger', LT: 'left trigger', RB: 'right bumper', LB: 'left bumper', LS: 'left stick',
  'LS←': 'left stick left', 'LS→': 'left stick right', 'LS↑': 'left stick up', 'LS↓': 'left stick down', 'LS●': 'left stick click', 'RS●': 'right stick click',
};

function padSVG(b: string): string {
  const face = FACE[b];
  if (face) {
    const dots = Object.values(FACE).map(([x, y]) => {
      const on = x === face[0] && y === face[1];
      return `<circle cx="${12 + x * 6.5}" cy="${12 + y * 6.5}" r="${on ? 4.6 : 3}" class="${on ? 'on' : ''}"/>`;
    }).join('');
    return `<svg viewBox="0 0 24 24" class="pad-face" aria-hidden="true">${dots}</svg>`;
  }
  if (/^D[ULRD]$/.test(b)) {
    const on = ({ DU: 'M9 2h6v7H9z', DD: 'M9 15h6v7H9z', DL: 'M2 9h7v6H2z', DR: 'M15 9h7v6h-7z' } as Record<string, string>)[b];
    return `<svg viewBox="0 0 24 24" class="pad-dpad" aria-hidden="true"><path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" class="base"/><path d="${on}" class="on"/></svg>`;
  }
  if (b === 'view') return '<svg viewBox="0 0 24 24" class="pad-sys" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="6" class="base"/><rect x="7.5" y="9.5" width="5" height="5" rx="1" class="on"/><rect x="11.5" y="9.5" width="5" height="5" rx="1" class="on" opacity=".6"/></svg>';
  if (b === 'menu') return '<svg viewBox="0 0 24 24" class="pad-sys" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="6" class="base"/><path d="M8 10h8M8 12h8M8 14h8" class="ln"/></svg>';
  const stick = /^(LS|RS)(.)?$/.exec(b);
  if (stick) return `<span class="pad-stick" aria-hidden="true">${stick[1]![0]}${stick[2] ? `<i>${stick[2]}</i>` : ''}</span>`;
  return `<span class="pad-trig" aria-hidden="true">${esc(b)}</span>`;
}

/** The prompt glyph for an action in the current input mode: keycaps, a generic gamepad glyph, or the touch control's name. */
export function glyph(action: ActionId, input: InputMode): string {
  const a = ACTIONS[action];
  const name = accessibleName(action, input);
  if (input === 'pad') return `<span class="g g-pad" role="img" aria-label="${esc(name)}">${a.pad.map(padSVG).join('')}</span>`;
  if (input === 'touch') return `<span class="g g-touch" role="img" aria-label="${esc(name)}">${esc(a.touch)}</span>`;
  return `<span class="g g-key" role="img" aria-label="${esc(name)}">${a.key.map((k) => `<kbd>${esc(k)}</kbd>`).join('')}</span>`;
}

/** what a screen reader says for a glyph, e.g. "Map: M" or "Burner: D-pad up" */
export function accessibleName(action: ActionId, input: InputMode): string {
  const a = ACTIONS[action];
  if (input === 'pad') return a.pad.map((p) => NAMES[p] ?? p).join(' ');
  if (input === 'touch') return a.touch;
  return a.key.join(' ');
}

export const prompt = (action: ActionId, input: InputMode, label: string = ACTIONS[action].label): string =>
  `<span class="prompt">${glyph(action, input)}<span>${esc(label)}</span></span>`;

/** the actions that are live on each screen, so a test can prove no screen binds one key to two meanings.
 *  The junction's four roads stand in for steering, and Esc is one key for pause and back. */
export const SCREEN_ACTIONS: Record<string, ActionId[]> = {
  ride: ['lookback', 'wheelUp', 'wheelDown', 'swap', 'gas', 'brake', 'steer', 'boost', 'hop', 'map', 'jobs', 'crew', 'garage', 'phone', 'call', 'pause'],
  junction: ['left', 'right', 'straight', 'turnback', 'boost', 'map', 'jobs', 'crew', 'garage', 'phone', 'call', 'pause'],
  turf: ['lookback', 'wheelUp', 'wheelDown', 'swap', 'gas', 'brake', 'steer', 'boost', 'hop', 'swing', 'map', 'jobs', 'crew', 'garage', 'phone', 'call', 'pause'],
  alert: ['lookback', 'wheelUp', 'wheelDown', 'swap', 'gas', 'brake', 'steer', 'boost', 'map', 'jobs', 'crew', 'garage', 'phone', 'call', 'pause'],
  map: ['tabL', 'tabR', 'map', 'jobs', 'crew', 'garage', 'phone', 'confirm', 'pause'],
  jobs: ['tabL', 'tabR', 'map', 'jobs', 'crew', 'garage', 'phone', 'confirm', 'pause'],
  crew: ['tabL', 'tabR', 'map', 'jobs', 'crew', 'garage', 'phone', 'confirm', 'rally', 'pause'],
  burner: ['tabL', 'tabR', 'map', 'jobs', 'crew', 'garage', 'phone', 'confirm', 'pause'],
  garage: ['tabL', 'tabR', 'map', 'jobs', 'crew', 'garage', 'phone', 'confirm', 'pause'],
  pause: ['confirm', 'recover', 'pause'],
};
