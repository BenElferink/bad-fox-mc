// The ride's action map: keyboard, gamepad and touch all become the same few actions, and those become the ride's
// controls. The keys match the HUD's prompts (docs/game/hud.md); the HUD's touch thumbs arrive through touch(), which
// takes its onControl messages as they are.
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
  KeyR: 'recover',
};
/** the standard gamepad layout's button numbers */
export const PAD: Record<number, RideAction> = { 3: 'hop', 4: 'boost', 10: 'variant', 11: 'lookBack' };
const PAD_GAS = 7, PAD_BRAKE = 6;

/** the HUD's onControl messages (src/hud/mount.ts, HudControl). Its boost stays down until the next tap */
export type TouchControl = { control: 'l' | 'r' | 'gas' | 'brake' | 'boost'; down: boolean } | { tap: 'swing' | 'hop' };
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
}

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
  private keys = new Set<string>();
  private thumbs = new Set<RideAction>();
  private padHeld = new Set<RideAction>();
  private taps = new Set<TapAction>();
  private steer = 0;
  private gas = 0;
  private brake = 0;
  private held = 0;

  get enabled() { return this.on; }
  set enabled(v: boolean) { this.on = v; if (!v) this.release(); }

  private tap(a: RideAction) { if (a === 'hop' || a === 'variant' || a === 'recover') this.taps.add(a); }

  /** true when the key is one of the ride's (so the page should not scroll) */
  key(code: string, down: boolean, repeat = false): boolean {
    const a = KEYS[code];
    if (!a) return false;
    if (!down) { this.keys.delete(code); return this.on; }
    if (!this.on) return false;
    if (!repeat) { this.keys.add(code); this.tap(a); }
    return true;
  }

  touch(c: TouchControl) {
    if ('tap' in c) { if (this.on && c.tap === 'hop') this.taps.add('hop'); return; }
    const a = TOUCH[c.control];
    if (c.down && this.on) this.thumbs.add(a); else this.thumbs.delete(a);
  }

  /** lets go of everything: the window lost focus, or a menu opened */
  release() {
    this.keys.clear(); this.thumbs.clear(); this.taps.clear();
    this.steer = this.gas = this.brake = this.held = 0;
  }

  private down(a: RideAction) {
    if (this.thumbs.has(a) || this.padHeld.has(a)) return true;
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
      if (this.on && !was.has(a)) this.tap(a);
    }
    if (!this.on) return { throttle: 0, brake: 0, steer: 0, pull: 0, boost: false, hop: false, hopHeld: 0, variant: false, recover: false, look: [0, 0], lookBack: false };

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
    };
    this.taps.clear();
    return out;
  }
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Listens to the window's keys. Returns how to stop. */
export function listen(input: RideInput, w: Window = window): () => void {
  const down = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    if (input.key(e.code, true, e.repeat)) e.preventDefault();
  };
  const up = (e: KeyboardEvent) => { input.key(e.code, false); };
  const blur = () => input.release();
  w.addEventListener('keydown', down);
  w.addEventListener('keyup', up);
  w.addEventListener('blur', blur);
  return () => {
    w.removeEventListener('keydown', down);
    w.removeEventListener('keyup', up);
    w.removeEventListener('blur', blur);
    input.release();
  };
}
