// Navigation rules, kept pure so they can be tested without a browser: which key or gamepad button opens which
// screen, how Esc steps back, how Q and E move between Burner apps, and which button moves focus.
import type { Direction, InputMode, Screen } from './state';
import { BURNER_APPS, ROAD_SCREENS } from './state';

export type Intent =
  | { t: 'open'; screen: Screen }       // open this overlay, or close it when it is already open
  | { t: 'back' }                       // Esc / east button: step back, or pause from the road
  | { t: 'pause' }                      // menu button: pause, or resume
  | { t: 'branch'; dir: Direction }     // choose a road at the fork
  | { t: 'tab'; delta: 1 | -1 }         // previous / next Burner app
  | { t: 'focus'; delta: 1 | -1 }
  | { t: 'rally' }                      // Rally, on the road and inside the Crew app
  | { t: 'recover' };                   // Backspace in the pause menu: the same as its "Back on the road" button

/** "Back on the road" sends the menu closing first and the tap second: the ride drops every tap while it thinks a menu is open */
export function recoverEvents(menuOpen: boolean): ({ menu: false } | { tap: 'recover' })[] {
  return menuOpen ? [{ menu: false }, { tap: 'recover' }] : [{ tap: 'recover' }];
}
/** a phone in landscape: up to 900 px wide, or (an iPhone Pro Max is 932 to 956) no more than 500 px tall; the CSS container queries say the same */
export const COMPACT_W = 900, COMPACT_H = 500;
export const isCompact = (w: number, h: number): boolean => w > 0 && (w <= COMPACT_W || h <= COMPACT_H);
export const isRoad = (s: Screen): boolean => ROAD_SCREENS.includes(s);
export const isApp = (s: Screen): boolean => BURNER_APPS.includes(s);

const OPEN: Record<string, Screen> = { m: 'map', p: 'burner', c: 'crew', o: 'jobs', g: 'garage' };
/** W and S (and the up and down arrows) are the bike's gas and brake, so they never choose at a fork: 1 and 2 do */
const BRANCH: Record<string, Direction> = { a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right', '1': 'straight', '2': 'back' };

/** the key a letter or digit press means whatever the keyboard layout (`e.code`, as the ride reads it), else `e.key` */
export function keyName(key: string, code = ''): string {
  const m = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(code);
  return (m ? m[1] ?? m[2]! : key).toLowerCase();
}

/** a keyboard key on a screen, as an intent (or none: the engine's own controls handle the rest); `code` is `e.code` */
export function keyIntent(key: string, screen: Screen, repeat = false, code = ''): Intent | null {
  const k = keyName(key, code);
  if (repeat) return null;
  if (k === 'escape') return { t: 'back' };
  if (k === 'backspace' && screen === 'pause') return { t: 'recover' };
  if (screen === 'junction' && BRANCH[k]) return { t: 'branch', dir: BRANCH[k]! };
  if (OPEN[k]) return { t: 'open', screen: OPEN[k]! };
  if ((screen === 'crew' || isRoad(screen)) && k === 'r') return { t: 'rally' };
  if (isApp(screen) && screen !== 'pause') {
    if (k === 'q') return { t: 'tab', delta: -1 };
    if (k === 'e') return { t: 'tab', delta: 1 };
  }
  if (!isRoad(screen) && (k === 'arrowdown' || k === 'arrowright')) return { t: 'focus', delta: 1 };
  if (!isRoad(screen) && (k === 'arrowup' || k === 'arrowleft')) return { t: 'focus', delta: -1 };
  return null;
}

/** standard-mapping gamepad: button indices (south 0, east 1, west 2, north 3, LB 4, RB 5, view 8, menu 9, D-pad 12..15) */
export function padIntents(prev: readonly boolean[], now: readonly boolean[], axes: readonly [number, number], screen: Screen, prevAxes: readonly [number, number] = [0, 0]): Intent[] {
  const edge = (i: number): boolean => !!now[i] && !prev[i];
  const out: Intent[] = [];
  if (edge(8)) out.push({ t: 'open', screen: 'map' });
  if (edge(9)) out.push({ t: 'pause' });
  if (isRoad(screen)) {
    // on the road the D-pad opens things
    if (edge(12)) out.push({ t: 'open', screen: 'burner' });
    if (edge(14)) out.push({ t: 'open', screen: 'crew' });
    if (edge(15)) out.push({ t: 'open', screen: 'jobs' });
    if (edge(13)) out.push({ t: 'open', screen: 'garage' });
  } else {
    // in a menu it steps focus
    if (edge(13) || edge(15)) out.push({ t: 'focus', delta: 1 });
    if (edge(12) || edge(14)) out.push({ t: 'focus', delta: -1 });
    if (edge(1)) out.push({ t: 'back' });
  }
  if (screen === 'crew' && edge(3)) out.push({ t: 'rally' });
  if (isRoad(screen) && edge(5)) out.push({ t: 'rally' });
  if (isApp(screen) && screen !== 'pause') { if (edge(4)) out.push({ t: 'tab', delta: -1 }); if (edge(5)) out.push({ t: 'tab', delta: 1 }); }
  const [ax, ay] = axes, [px, py] = prevAxes, T = 0.6;
  if (screen === 'junction') {
    // (the left stick up and down are the bike's wheel controls, so straight and back are the right and bottom buttons)
    // (a fresh push only: a stick already over when the fork appears, or still held after a choice, chooses nothing)
    const dir: Direction | null = ax < -T && px >= -T ? 'left' : ax > T && px <= T ? 'right' : edge(1) ? 'straight' : edge(0) ? 'back' : null;
    if (dir) out.push({ t: 'branch', dir });
  } else if (!isRoad(screen)) {
    // the stick steps focus once per push, not once per frame
    if (ay > T && py <= T) out.push({ t: 'focus', delta: 1 });
    if (ay < -T && py >= -T) out.push({ t: 'focus', delta: -1 });
    if (ax > T && px <= T) out.push({ t: 'focus', delta: 1 });
    if (ax < -T && px >= -T) out.push({ t: 'focus', delta: -1 });
  }
  return out;
}

/** the screen after an intent, or null for "back to the road". `current` is what is showing now. */
export function applyIntent(current: Screen, intent: Intent): Screen | null | undefined {
  switch (intent.t) {
    case 'open': return current === intent.screen ? null : intent.screen;
    case 'back': return isRoad(current) ? 'pause' : null;
    case 'pause': return current === 'pause' ? null : 'pause';
    case 'tab': {
      const i = BURNER_APPS.indexOf(current);
      if (i < 0) return undefined;
      return BURNER_APPS[(i + intent.delta + BURNER_APPS.length) % BURNER_APPS.length]!;
    }
    default: return undefined;
  }
}

/** the input mode a device event switches the prompts to */
export const modeFor = (source: 'key' | 'pointer-touch' | 'pad'): InputMode => (source === 'key' ? 'kb' : source === 'pad' ? 'pad' : 'touch');

/** the next index when focus steps through `count` controls, wrapping at both ends */
export const stepFocus = (index: number, delta: 1 | -1, count: number): number => (count <= 0 ? -1 : (((index < 0 ? (delta > 0 ? -1 : 0) : index) + delta + count) % count));
