// The ride's action map: keyboard, gamepad and touch all become the same few actions, and those become the ride's
// controls. The keys match the HUD's prompts (docs/game/hud.md); the HUD's touch thumbs arrive through touch(), as
// the 'ride-control' events of play/plug.ts.
import type { RideControl } from '../play/plug';
import type { RideControls } from './feel';
import { clamp, toward } from './math';

/** held while pressed */
export type HeldAction = 'gas' | 'brake' | 'left' | 'right' | 'pullUp' | 'pushDown' | 'boost' | 'lookBack' | 'hop';
/** happens once per press */
export type TapAction = 'hop' | 'variant' | 'recover';
export type RideAction = HeldAction | TapAction;

/** by physical key (KeyboardEvent.code), so WASD sits in the same place on every layout */
export const KEYS: Record<string, RideAction> = {
  KeyW: 'gas', ArrowUp: 'gas',
  KeyS: 'brake', ArrowDown: 'brake',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  ShiftLeft: 'boost', ShiftRight: 'boost',
  KeyF: 'pullUp', KeyV: 'pushDown',
  KeyB: 'lookBack',
  KeyE: 'hop',
  KeyT: 'variant',
  Backspace: 'recover',
};
/** the standard gamepad layout's button numbers */
export const PAD: Record<number, RideAction> = { 3: 'hop', 4: 'boost', 10: 'variant', 11: 'lookBack' };
const PAD_GAS = 7, PAD_BRAKE = 6;

// the HUD's touch controls (play/plug.ts): its boost stays down until the next tap
const TOUCH = { l: 'left', r: 'right', gas: 'gas', brake: 'brake', boost: 'boost' } as const;

export interface PadLike { connected: boolean; axes: readonly number[]; buttons: readonly { pressed: boolean; value: number }[] }

export interface RideIntent extends RideControls {
  /** hop on or off: pressed since the last read, and seconds held so far */
  hop: boolean;
  hopHeld: number;
  variant: boolean;
  recover: boolean;
  look: [number, number];
  lookBack: boolean;
  /** a menu has the controls: nobody rides, and the bike rolls on */
  away: boolean;
}

const isTap = (a: RideAction): a is TapAction => a === 'hop' || a === 'variant' || a === 'recover';

/** a stick's travel past its slack, eased so small moves are small */
export function stick(v: number, slack = 0.14) {
  const m = Math.abs(v);
  return m <= slack ? 0 : Math.sign(v) * Math.min(1, (m - slack) / (1 - slack)) ** 1.5;
}

/** how fast a key or a thumb moves the bars and the levers, per second: a tap is a nudge, not full lock */
const RATE = { steerOut: 4.5, steerBack: 9, lever: 8 };

export class RideInput {
  /** false while a menu has the controls: everything reads as let go */
  private on = true;
  /** the controls came back since the last read: a button already down then was pressed for the menu */
  private back = false;
  /** pad buttons that were down as a menu closed: nothing until they are let go */
  private stale = new Set<RideAction>();
  private keys = new Set<string>();
  private thumbs = new Set<RideAction>();
  private padHeld = new Set<RideAction>();
  private taps = new Set<TapAction>();
  private steer = 0;
  private gas = 0;
  private brake = 0;
  private held = 0;

  get enabled() { return this.on; }
  set enabled(v: boolean) {
    if (v && !this.on) this.back = true;
    this.on = v;
    if (!v) this.release();
  }

  /** true when the key is one of the ride's (so the page should not scroll) */
  key(code: string, down: boolean, repeat = false): boolean {
    const a = KEYS[code];
    if (!a) return false;
    if (!down) { this.keys.delete(code); return this.on; }
    if (!this.on) return false;
    // the press that closed the menu can reach the ride too
    if (repeat || (this.back && isTap(a))) return true;
    this.keys.add(code);
    if (isTap(a)) this.taps.add(a);
    return true;
  }

  touch(c: RideControl) {
    if ('menu' in c) { this.enabled = !c.menu; return; }
    if ('tap' in c) { if (this.on && c.tap !== 'swing') this.taps.add(c.tap); return; }
    const a = TOUCH[c.control];
    if (c.down && this.on) this.thumbs.add(a); else this.thumbs.delete(a);
  }

  /** lets go of everything: the window lost focus, or a menu opened */
  release() {
    this.keys.clear(); this.thumbs.clear(); this.taps.clear();
    this.steer = this.gas = this.brake = this.held = 0;
  }

  private down(a: RideAction) {
    if (this.thumbs.has(a) || (this.padHeld.has(a) && !this.stale.has(a))) return true;
    for (const k of this.keys) if (KEYS[k] === a) return true;
    return false;
  }

  /** once a frame. Keys and thumbs ramp; a stick or trigger moves as you move it. The stronger of the two wins. */
  read(dt: number, pads: readonly (PadLike | null)[] = []): RideIntent {
    const pad = pads.find((p) => p?.connected && p.buttons.length > 11) ?? null;
    const was = this.padHeld;
    this.padHeld = new Set();
    if (pad) for (const [n, a] of Object.entries(PAD)) if (pad.buttons[Number(n)]?.pressed) {
      this.padHeld.add(a);
      if (!isTap(a)) continue;
      if (!this.on || this.back) this.stale.add(a);
      else if (!was.has(a)) this.taps.add(a);
    }
    for (const a of this.stale) if (!this.padHeld.has(a)) this.stale.delete(a);
    this.back = false;
    if (!this.on) return { throttle: 0, brake: 0, steer: 0, pull: 0, boost: false, hop: false, hopHeld: 0, variant: false, recover: false, look: [0, 0], lookBack: false, away: true };

    const want = Number(this.down('left')) - Number(this.down('right'));
    // letting go, or crossing over, is faster than turning in
    this.steer = toward(this.steer, want, (want === 0 || want * this.steer < 0 ? RATE.steerBack : RATE.steerOut) * dt);
    this.gas = toward(this.gas, Number(this.down('gas')), RATE.lever * dt);
    this.brake = toward(this.brake, Number(this.down('brake')), RATE.lever * dt);
    this.held = this.down('hop') ? this.held + dt : 0;

    const ax = (n: number) => stick(pad?.axes[n] ?? 0), trigger = (n: number) => pad?.buttons[n]?.value ?? 0;
    const stronger = (a: number, b: number) => (Math.abs(b) > Math.abs(a) ? b : a);
    const out: RideIntent = {
      throttle: Math.max(this.gas, trigger(PAD_GAS)),
      brake: Math.max(this.brake, trigger(PAD_BRAKE)),
      steer: clamp(stronger(this.steer, -ax(0)), -1, 1),
      pull: clamp(stronger(Number(this.down('pullUp')) - Number(this.down('pushDown')), ax(1)), -1, 1),
      boost: this.down('boost'),
      hop: this.taps.has('hop'), hopHeld: this.held,
      variant: this.taps.has('variant'), recover: this.taps.has('recover'),
      look: [-ax(2), -ax(3)],
      lookBack: this.down('lookBack'),
      away: false,
    };
    this.taps.clear();
    return out;
  }
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Listens to the window's keys, and lets go of every control when it loses the keyboard or its tab is hidden. Returns how to stop. */
export function listen(input: RideInput, w: Window = window): () => void {
  const down = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    // Backspace never leaves the page, in a menu either: some browsers go back on it
    if (input.key(e.code, true, e.repeat) || e.code === 'Backspace') e.preventDefault();
  };
  const up = (e: KeyboardEvent) => { input.key(e.code, false); };
  const blur = () => input.release(), seen = () => { if (w.document.hidden) input.release(); };
  w.addEventListener('keydown', down);
  w.addEventListener('keyup', up);
  w.addEventListener('blur', blur);
  w.document.addEventListener('visibilitychange', seen);
  return () => {
    w.removeEventListener('keydown', down);
    w.removeEventListener('keyup', up);
    w.removeEventListener('blur', blur);
    w.document.removeEventListener('visibilitychange', seen);
    input.release();
  };
}
