// Fighting, per weapon class: draw, holster, guard idle, a light and a heavy attack; plus the get-ups.
// The weapon leads: grips key where the palm is and where the weapon points (keyed.ts), the arm follows by IK, so every
// swing arcs the same in front of both genders. The body drives each swing from the ground up: the hips turn first,
// the chest a beat later, the arms last (lag), with an anticipation before the strike, a snap into the hit and a
// follow-through past it. `impact` events mark the frame a hit lands.
import { withPose, type ClipEvent, type Grip, type Key, type KeyedClip, type Pose } from '../keyed';
import type { V3 } from '../rig';
import { G, GUARD_ARMS, LIE_DOWN, LIE_UP, STAND, STANCE, STRAIGHT, TAIL_REST, support, sym } from './poses';

export type WeaponClass = 'unarmed' | 'bat' | 'blade' | 'heavy' | 'dual' | 'polearm' | 'rifle';
export const WEAPON_CLASSES: WeaponClass[] = ['unarmed', 'bat', 'blade', 'heavy', 'dual', 'polearm', 'rifle'];

/** Two-handed classes: the left hand holds the shaft this many arm lengths above the right (support IK at runtime). */
export const TWO_HANDED: Partial<Record<WeaponClass, { along: number; knuckle?: V3 }>> = {
  // polearms and rifles: the hands about 16 cm apart (weapons.json supportM), so both reach the shaft from the guard
  bat: { along: 0.14 }, heavy: { along: 0.16 }, polearm: { along: 0.31 }, rifle: { along: 0.31, knuckle: [0, -1, 0.2] },
};

interface Beat { t: number; ease?: Key['ease']; R?: Grip; L?: Grip; body?: Pose; root?: V3 }

/**
 * Body turns: hips yaw, chest yaw and pitch, head; positive yaw turns the fox to its left. The head keeps looking at the
 * target (it counter-turns the hips and most of the chest) unless `spin`, where it turns with the body.
 */
const body = (hips: number, chest: number, pitch = 0, head = 0, roll = 0, spin = false): Pose => ({
  turn: { Pelvis: [0, hips, roll], Spine1: [pitch * 0.5, chest * 0.5, 0], Spine2: [pitch * 0.5, chest * 0.5, 0], Head: [-pitch * 0.4, spin ? head : head - hips - chest * 0.6, 0] },
});
const STEP_L: Pose = { aim: { 'L Thigh': [0.12, -0.92, 0.45], 'L Calf': [0.05, -1, -0.02], 'L Foot': [0.1, -0.4, 1] } };
const merge = (...p: (Pose | undefined)[]): Pose => p.reduce<Pose>((a, b) => (b ? withPose(a, b) : a), {});

function clip(cls: WeaponClass, name: string, duration: number, beats: Beat[], opts: { loop?: boolean; events?: ClipEvent[]; about: string; lag?: Record<string, number> }): KeyedClip {
  const two = TWO_HANDED[cls];
  return {
    name: `${cls}_${name}`,
    about: opts.about,
    duration,
    loop: opts.loop,
    // fists for the bare hands, the thumbs wrapped round the handle for every hand that holds the weapon (the blade's
    // left hand is a free fist)
    base: merge(STAND, STANCE, cls === 'unarmed' ? GUARD_ARMS : { curl: { L: 1, R: 1 }, wrap: { L: cls === 'blade' ? 0 : 1, R: 1 } }),
    keys: beats.map((b) => {
      const L = b.L ?? (two && b.R ? support(b.R, two.along, two.knuckle) : undefined);
      return { t: b.t, ...(b.ease && { ease: b.ease }), ...b.body, ...((b.R || L) && { grip: { ...(b.R && { R: b.R }), ...(L && { L }) } }), ...(b.root && { root: b.root }) };
    }),
    lag: { Spine2: 0.035, Head: 0.05, 'R Hand': 0.045, 'L Hand': 0.045, ...opts.lag },
    events: opts.events,
    mask: name === 'idle' ? 'upper' : 'full',
  };
}

const LOW = [0, -0.05, 0] as V3, DIP = (y: number, z = 0) => [0, -0.05 - y, z] as V3;

/** the shoulder's offset from the shoulder centre, arm lengths (the rigs: 0.32 F, 0.39 M) */
const SHOULDER_X = 0.35;
/**
 * A grip whose knuckles bend the wrist least: the forearm's way (roughly shoulder to palm), square to the weapon's axis.
 * A knuckle nearly along the axis (as the dual guard had) leaves the hand's roll to chance, and the wrist bent so far
 * the hand mesh opened at the cuff.
 */
function easy(side: 'L' | 'R', p: V3, axis: V3): Grip {
  const f = [p[0] - (side === 'L' ? SHOULDER_X : -SHOULDER_X), p[1], p[2]];
  const n = Math.hypot(...axis), a = axis.map((v) => v / n);
  const d = f[0] * a[0] + f[1] * a[1] + f[2] * a[2];
  let k = f.map((v, i) => v - d * a[i]);
  if (Math.hypot(...k) < 1e-3) k = [0, 1, 0].map((v, i) => v - a[1] * a[i]);
  const m = Math.hypot(...k);
  return G(p, axis, k.map((v) => +(v / m).toFixed(3)) as V3);
}
/** the punching shoulder forward behind the fist, degrees (the clavicle yaws forward; negative draws it back) */
const SHOULDER_IN = (deg: number, side: 'L' | 'R'): Pose => ({ turn: { [`${side} Clavicle`]: [0, side === 'L' ? -deg : deg, 0] as V3 } });

// ---- per class: the grips of the guard and the key frames of each attack ------------------------------------------------

const UNARMED_GUARD_L = GUARD_ARMS.grip!.L!;
const UNARMED_GUARD_R = GUARD_ARMS.grip!.R!;

const GUARDS: Record<Exclude<WeaponClass, 'unarmed'>, { R: Grip; L?: Grip }> = {
  bat: { R: G([-0.2, -0.05, 0.3], [-0.15, 0.85, -0.5], [-0.3, 0.2, 1]) },
  blade: { R: G([-0.2, -0.2, 0.45], [0, 0.55, 0.85], [-0.4, 0.3, 0.8]), L: UNARMED_GUARD_L },
  heavy: { R: G([-0.08, -0.32, 0.45], [0.08, 0.85, 0.45], [0, 0.45, 1]) },
  dual: { R: easy('R', [-0.22, -0.22, 0.45], [-0.12, 0.4, 0.9]), L: easy('L', [0.2, -0.18, 0.5], [0.12, 0.45, 0.88]) },
  // the near hand well out in front of the belly (it sat inside a coat at z 0.15), the shaft rising forward and across
  // to the left hand; the knuckles down and forward, so a flag's cloth hangs below the pole, away from the face
  polearm: { R: G([-0.1, -0.42, 0.48], [0.3, 0.55, 0.78], [-0.3, -0.75, 0.59]) },
  // low ready: the muzzle forward and down, never across the body (port arms ran the barrel past the cheek)
  rifle: { R: G([-0.05, -0.38, 0.42], [0.15, -0.25, 0.95], [-0.1, 0.96, 0.27]) },
};

/** Hands hanging at the sides, as grips (the start of a draw, the end of a holster). */
const HAND_DOWN_R = G([-0.34, -0.78, 0.06], [0.05, 0.2, 1], [-1, 0, 0.1]);
const HAND_DOWN_L = G([0.34, -0.78, 0.06], [-0.05, 0.2, 1], [1, 0, 0.1]);

/** Reach to the back for the weapon (runtime IK takes the palm to the handle on the back during reach). */
const BACK_REACH = G([-0.3, 0.55, -0.15], [0.1, -0.9, -0.3], [0, 0.3, -1]);
const BACK_REACH_L = G([0.3, 0.55, -0.15], [-0.1, -0.9, -0.3], [0, 0.3, -1]);

/** Long weapons that hang handle down (every polearm and rifle): reached for with the hand turned up the shaft. */
const BACK_REACH_UP = G([-0.3, 0.55, -0.15], [-0.25, 0.9, -0.3], [0, 0.3, -1]);
/**
 * A long weapon drawn or put back out to the right side, its far end up and away from the head (straight over the
 * shoulder a flag's cloth swept through the face and a rifle's muzzle crossed it).
 */
const OUT_RIGHT = G([-0.62, 0.12, 0.2], [-0.45, 0.85, 0.25], [-0.2, -0.25, 1]);
const LONG = new Set<WeaponClass>(['polearm', 'rifle']);
/**
 * When the support hand holds the shaft in a long weapon's draw and holster (clip seconds: it takes hold over the first
 * span of the draw and lets go over the span of the holster). Out by the right side the shaft is beyond its reach, and
 * held there the left arm would cross the face.
 */
export const SUPPORT_HOLD: Partial<Record<WeaponClass, { draw: [number, number]; holster: [number, number] }>> = {
  polearm: { draw: [0.5, 0.62], holster: [0.08, 0.24] }, rifle: { draw: [0.5, 0.62], holster: [0.08, 0.24] },
};

function drawHolster(cls: Exclude<WeaponClass, 'unarmed'>): KeyedClip[] {
  const g = GUARDS[cls];
  const both = cls === 'dual', long = LONG.has(cls);
  const reach = (t: number, ease?: Key['ease']): Beat => ({ t, ease, R: long ? BACK_REACH_UP : BACK_REACH, L: both ? BACK_REACH_L : HAND_DOWN_L, body: body(-6, -4, -6, 0) });
  const guard = (t: number, ease: Key['ease'], b: Pose, root?: V3): Beat => ({ t, ease, R: g.R, ...(g.L && { L: g.L }), body: b, ...(root && { root }) });
  return [
    clip(cls, 'draw', 0.75, long ? [
      { t: 0, R: HAND_DOWN_R, L: HAND_DOWN_L, body: body(0, 0) },
      { ...reach(0.3, 'inOut') },
      { t: 0.45, ease: 'out', R: OUT_RIGHT, L: HAND_DOWN_L, body: body(-8, 2, 2) },
      guard(0.62, 'snap', body(-4, 6, 4), DIP(0.02)),
      guard(0.75, 'back', body(0, 0), LOW),
    ] : [
      { t: 0, R: HAND_DOWN_R, L: HAND_DOWN_L, body: body(0, 0) },
      { ...reach(0.3, 'inOut') },
      guard(0.52, 'snap', body(-4, 6, 4), DIP(0.02)),
      guard(0.75, 'back', body(0, 0), LOW),
    ], { about: `${cls}: reach over the shoulder, draw from the back to the guard${long ? ', out by the right side' : ''}`, events: [{ t: 0.31, name: 'grab' }], lag: { 'L Hand': both ? 0.06 : 0.1 } }),
    clip(cls, 'holster', 0.75, long ? [
      guard(0, 'smooth', body(0, 0)),
      { t: 0.24, ease: 'inOut', R: OUT_RIGHT, L: HAND_DOWN_L, body: body(-8, 2, 2) },
      { ...reach(0.42, 'inOut') },
      { t: 0.75, ease: 'out', R: HAND_DOWN_R, L: HAND_DOWN_L, body: body(0, 0) },
    ] : [
      guard(0, 'smooth', body(0, 0)),
      { ...reach(0.42, 'inOut') },
      { t: 0.75, ease: 'out', R: HAND_DOWN_R, L: HAND_DOWN_L, body: body(0, 0) },
    ], { about: `${cls}: put the weapon back on the back${long ? ', by way of the right side' : ''}`, events: [{ t: 0.44, name: 'release' }] }),
  ];
}

function idle(cls: WeaponClass): KeyedClip {
  const g = cls === 'unarmed' ? { R: UNARMED_GUARD_R, L: UNARMED_GUARD_L } : GUARDS[cls];
  const bob = (y: number): Grip => [g.R[0], g.R[1] + y, g.R[2], g.R[3], g.R[4], g.R[5], g.R[6], g.R[7], g.R[8]];
  const bobL = (y: number): Grip | undefined => g.L && [g.L[0], g.L[1] + y, g.L[2], g.L[3], g.L[4], g.L[5], g.L[6], g.L[7], g.L[8]];
  return clip(cls, 'idle', 2.4, [
    { t: 0, R: bob(0), L: bobL(0), body: body(0, 0, 0), root: LOW },
    { t: 1.2, R: bob(0.025), L: bobL(0.02), body: body(0, 2, -2, 3), root: [0, -0.04, 0] },
    { t: 2.4, R: bob(0), L: bobL(0), body: body(0, 0, 0), root: LOW },
  ], { loop: true, about: `${cls}: guard, breathing (upper body: plays over walk and run)` });
}

const ATTACKS: Record<WeaponClass, { light: [number, Beat[], number[]]; heavy: [number, Beat[], number[]]; about: [string, string] }> = {
  unarmed: {
    // Straight punches: the arm all but straight at the hit, the wrist straight behind the fist (a zero knuckle: the
    // knuckles run along the forearm, so the hand can't droop as if patting), the fist turning palm down on the way out,
    // the shoulder and the hips behind it, the other fist back at the chin. The hit frame is a beat after the key, when
    // the lagging hand arrives.
    about: ['left jab, the lead shoulder forward', 'right cross: load the rear leg, the hips and chest turn through, full reach'],
    light: [0.45, [
      { t: 0, R: UNARMED_GUARD_R, L: UNARMED_GUARD_L, body: body(0, 0) },
      { t: 0.07, ease: 'in', L: G([0.13, 0.18, 0.42], [-0.4, 0.2, -0.9], STRAIGHT), body: body(2, 2) },
      { t: 0.15, ease: 'snap', L: G([0.49, 0.28, 1.01], [-0.9, 0.05, 0.44], STRAIGHT), body: merge(body(-8, -14, 6), SHOULDER_IN(18, 'L')), root: DIP(0.01, 0.06) },
      { t: 0.27, L: G([0.3, 0.25, 0.75], [-0.75, 0.15, -0.3], STRAIGHT), body: merge(body(-3, -5, 2), SHOULDER_IN(6, 'L')) },
      { t: 0.45, ease: 'back', L: UNARMED_GUARD_L, body: merge(body(0, 0), SHOULDER_IN(0, 'L')), root: LOW },
    ], [0.18]],
    heavy: [0.85, [
      { t: 0, R: UNARMED_GUARD_R, L: UNARMED_GUARD_L, body: body(0, 0) },
      { t: 0.22, ease: 'in', R: G([-0.18, 0.15, 0.26], [0.4, 0.2, -0.9], STRAIGHT), body: merge(body(-20, -14, 2), SHOULDER_IN(-6, 'R')), root: DIP(0.04, -0.02) },
      { t: 0.38, ease: 'snap', R: G([-0.73, 0.42, 0.88], [0.77, 0.08, 0.64], STRAIGHT), body: merge(body(22, 18, 8), SHOULDER_IN(22, 'R')), root: DIP(0.05, 0.11) },
      { t: 0.55, R: G([-0.6, 0.38, 0.76], [0.77, 0.08, 0.64], STRAIGHT), body: merge(body(24, 18, 8), SHOULDER_IN(16, 'R')), root: DIP(0.05, 0.11) },
      { t: 0.85, ease: 'back', R: UNARMED_GUARD_R, L: UNARMED_GUARD_L, body: merge(body(0, 0), SHOULDER_IN(0, 'R')), root: LOW },
    ], [0.41]],
  },
  bat: {
    about: ['short level swing', 'big wind-up, step in, full swing through'],
    light: [0.62, [
      { t: 0, R: GUARDS.bat.R, body: body(0, 0) },
      { t: 0.13, ease: 'in', R: G([-0.36, 0.05, 0.15], [-0.5, 0.55, -0.65], [-0.4, 0.3, 0.8]), body: body(-18, -10) },
      { t: 0.27, ease: 'snap', R: G([-0.1, -0.14, 0.8], [0.3, 0.05, 1], [0, 1, 0]), body: body(14, 8, 4), root: DIP(0.02, 0.05) },
      { t: 0.42, R: G([0.4, -0.05, 0.55], [0.95, 0.1, -0.1], [0, 1, 0]), body: body(30, 16, 4) },
      { t: 0.62, ease: 'back', R: GUARDS.bat.R, body: body(0, 0), root: LOW },
    ], [0.27]],
    heavy: [1.15, [
      { t: 0, R: GUARDS.bat.R, body: body(0, 0) },
      { t: 0.42, ease: 'inOut', R: G([-0.45, 0.25, 0.0], [-0.4, 0.6, -0.7], [-0.5, 0.3, 0.6]), body: merge(body(-42, -22, -4), STEP_L), root: DIP(0.05) },
      { t: 0.6, ease: 'snap', R: G([-0.06, -0.1, 0.84], [0.3, 0, 1], [0, 1, 0.1]), body: merge(body(24, 12, 8), { aim: { 'L Thigh': [0.12, -1, 0.38], 'L Calf': [0.05, -1, -0.1] } }), root: DIP(0.07, 0.1) },
      { t: 0.8, R: G([0.48, 0.0, 0.5], [0.95, 0.2, -0.15], [0, 1, 0]), body: body(44, 24, 6) },
      { t: 1.15, ease: 'out', R: GUARDS.bat.R, body: body(0, 0), root: LOW },
    ], [0.6]],
  },
  blade: {
    about: ['diagonal slash, high right to low left', 'overhead chop with a step'],
    light: [0.52, [
      { t: 0, R: GUARDS.blade.R, body: body(0, 0) },
      { t: 0.1, ease: 'in', R: G([-0.3, 0.3, 0.25], [-0.3, 0.8, -0.5], [-0.6, 0.4, 0.6]), body: body(-14, -8, -2) },
      { t: 0.22, ease: 'snap', R: G([0.05, -0.15, 0.7], [0.4, -0.3, 0.85], [-0.2, -0.6, 0.6]), body: body(14, 10, 6), root: DIP(0.02, 0.03) },
      { t: 0.34, R: G([0.35, -0.35, 0.35], [0.6, -0.6, 0.3], [0, -0.8, 0.5]), body: body(22, 12, 8) },
      { t: 0.52, ease: 'back', R: GUARDS.blade.R, body: body(0, 0), root: LOW },
    ], [0.22]],
    heavy: [0.98, [
      { t: 0, R: GUARDS.blade.R, body: body(0, 0) },
      { t: 0.36, ease: 'inOut', R: G([-0.15, 0.72, 0.0], [0, 0.4, -0.9], [0, 0.9, 0.3]), body: merge(body(-10, -6, -12), STEP_L), root: DIP(0.0) },
      { t: 0.53, ease: 'snap', R: G([-0.05, -0.1, 0.75], [0, -0.5, 0.85], [0, -0.85, -0.5]), body: merge(body(6, 4, 26), { aim: { 'L Thigh': [0.12, -1, 0.38] } }), root: DIP(0.09, 0.08) },
      { t: 0.7, R: G([0, -0.5, 0.42], [0, -0.95, 0.3], [0, -0.3, -0.95]), body: body(4, 2, 30) },
      { t: 0.98, ease: 'out', R: GUARDS.blade.R, body: body(0, 0), root: LOW },
    ], [0.53]],
  },
  heavy: {
    about: ['heavy horizontal sweep', 'two-handed overhead cleave'],
    light: [0.85, [
      { t: 0, R: GUARDS.heavy.R, body: body(0, 0) },
      { t: 0.28, ease: 'in', R: G([-0.4, 0.1, 0.12], [-0.6, 0.45, -0.65], [-0.5, 0.4, 0.6]), body: body(-34, -16, -2), root: DIP(0.03) },
      { t: 0.45, ease: 'snap', R: G([-0.08, -0.15, 0.8], [0.3, 0, 1], [0, 1, 0]), body: body(18, 10, 6), root: DIP(0.05, 0.07) },
      { t: 0.62, R: G([0.46, -0.1, 0.5], [0.95, 0.05, -0.15], [0, 1, 0]), body: body(40, 20, 6) },
      { t: 0.85, ease: 'out', R: GUARDS.heavy.R, body: body(0, 0), root: LOW },
    ], [0.45]],
    heavy: [1.45, [
      { t: 0, R: GUARDS.heavy.R, body: body(0, 0) },
      { t: 0.55, ease: 'inOut', R: G([-0.1, 0.78, -0.05], [0.05, 0.35, -0.93], [0, 0.9, 0.3]), body: merge(body(-8, -4, -14), STEP_L), root: DIP(-0.01) },
      { t: 0.74, ease: 'snap', R: G([-0.04, -0.2, 0.72], [0, -0.55, 0.83], [0, -0.85, -0.5]), body: merge(body(4, 2, 32), { aim: { 'L Thigh': [0.12, -1, 0.4] } }), root: DIP(0.13, 0.1) },
      { t: 0.95, R: G([-0.02, -0.55, 0.45], [0, -0.97, 0.25], [0, -0.25, -0.97]), body: body(2, 0, 34), root: DIP(0.14, 0.1) },
      { t: 1.45, ease: 'out', R: GUARDS.heavy.R, body: body(0, 0), root: LOW },
    ], [0.74]],
  },
  dual: {
    // every grip's knuckles from easy(): the wrist bends least for where the blade points
    about: ['right then left slash', 'spinning double cut'],
    light: [0.62, [
      { t: 0, R: GUARDS.dual.R, L: GUARDS.dual.L, body: body(0, 0) },
      { t: 0.1, ease: 'in', R: easy('R', [-0.32, 0.25, 0.25], [-0.4, 0.7, -0.5]), body: body(-14, -8) },
      { t: 0.2, ease: 'snap', R: easy('R', [0.1, -0.12, 0.65], [0.6, -0.2, 0.75]), L: easy('L', [0.32, 0.22, 0.28], [0.4, 0.7, -0.5]), body: body(12, 8, 4), root: DIP(0.02, 0.02) },
      { t: 0.38, ease: 'snap', L: easy('L', [-0.1, -0.12, 0.65], [-0.6, -0.2, 0.75]), R: easy('R', [-0.25, -0.2, 0.4], [-0.2, 0.3, 0.9]), body: body(-12, -8, 4), root: DIP(0.03, 0.04) },
      { t: 0.62, ease: 'back', R: GUARDS.dual.R, L: GUARDS.dual.L, body: body(0, 0), root: LOW },
    ], [0.2, 0.38]],
    heavy: [1.05, [
      { t: 0, R: GUARDS.dual.R, L: GUARDS.dual.L, body: body(0, 0, 0, 0, 0, true) },
      { t: 0.22, ease: 'in', R: easy('R', [-0.45, 0.05, 0.2], [-0.8, 0.1, 0.3]), L: easy('L', [0.45, 0.05, 0.2], [0.8, 0.1, 0.3]), body: body(30, 10, 0, 0, 0, true), root: DIP(0.06) },
      { t: 0.45, R: easy('R', [-0.6, 0.0, 0.25], [-0.95, 0, 0.2]), L: easy('L', [0.6, 0.0, 0.25], [0.95, 0, 0.2]), body: body(-150, 0, 0, 0, 0, true), root: DIP(0.08) },
      { t: 0.7, R: easy('R', [-0.6, 0.0, 0.25], [-0.95, 0, 0.2]), L: easy('L', [0.6, 0.0, 0.25], [0.95, 0, 0.2]), body: body(-330, 0, 0, 0, 0, true), root: DIP(0.08) },
      { t: 0.82, ease: 'out', R: GUARDS.dual.R, L: GUARDS.dual.L, body: body(-360, 0, 0, 0, 0, true), root: DIP(0.03) },
      { t: 1.05, ease: 'out', body: body(-360, 0, 0, 0, 0, true), root: LOW },
    ], [0.45, 0.7]],
  },
  polearm: {
    // The knuckles stay down and forward through both attacks: a flag's cloth (and the scythe's blade, the trident's
    // prongs) hang below the shaft, never up past the face. The near hand stays out in front of the coat, and every key
    // keeps the support hand within reach of its place on the shaft (16 cm up from the near hand): the reach comes from
    // the step and the body. The sweep winds up with the far end behind on the right, the near hand across at the left.
    about: ['two-handed thrust with a step', 'wide low sweep'],
    light: [0.62, [
      { t: 0, R: GUARDS.polearm.R, body: body(0, 0) },
      { t: 0.15, ease: 'in', R: G([-0.12, -0.4, 0.42], [0.12, 0.2, 0.97], [-0.1, -0.98, 0.2]), body: body(-14, -8, -4), root: DIP(0.02, -0.03) },
      { t: 0.3, ease: 'snap', R: G([0, -0.33, 0.5], [0.05, 0.03, 1], [-0.1, -0.99, 0.05]), body: merge(body(10, 6, 12), STEP_L), root: DIP(0.05, 0.14) },
      { t: 0.62, ease: 'out', R: GUARDS.polearm.R, body: body(0, 0), root: LOW },
    ], [0.3]],
    heavy: [1.2, [
      { t: 0, R: GUARDS.polearm.R, body: body(0, 0) },
      { t: 0.4, ease: 'inOut', R: G([0.1, -0.4, 0.57], [-0.8, 0.1, -0.5], [0.1, -1, -0.15]), body: body(-46, -20, 0), root: DIP(0.06) },
      { t: 0.6, ease: 'snap', R: G([-0.05, -0.35, 0.5], [0.3, -0.3, 1], [0.05, -0.96, -0.3]), body: body(14, 6, 12), root: DIP(0.12, 0.06) },
      { t: 0.8, R: G([0.15, -0.35, 0.5], [0.95, -0.2, 0.2], [0.2, -0.98, 0]), body: body(46, 20, 8), root: DIP(0.1) },
      { t: 1.2, ease: 'out', R: GUARDS.polearm.R, body: body(0, 0), root: LOW },
    ], [0.6]],
  },
  rifle: {
    // The muzzle always points away from the fox: forward, or forward and out to a side. The light is a jab with the
    // muzzle; the heavy a flat swing that turns the body from the right round past the front, the barrel leading. Both
    // hands stay on it (the support hand 16 cm up the handguard), so the swing comes from the hips and chest.
    about: ['muzzle jab, both hands driving the barrel forward', 'flat swing with the barrel, the body turning from the right round past the front'],
    light: [0.56, [
      { t: 0, R: GUARDS.rifle.R, body: body(0, 0) },
      { t: 0.12, ease: 'in', R: G([-0.1, -0.4, 0.38], [0.08, -0.1, 1], [-0.1, 0.99, 0.1]), body: body(-10, -6) },
      { t: 0.23, ease: 'snap', R: G([0, -0.32, 0.5], [0.05, 0, 1], [-0.1, 0.99, 0]), body: merge(body(10, 8, 8), STEP_L), root: DIP(0.02, 0.12) },
      { t: 0.56, ease: 'out', R: GUARDS.rifle.R, body: body(0, 0), root: LOW },
    ], [0.23]],
    heavy: [1.0, [
      { t: 0, R: GUARDS.rifle.R, body: body(0, 0) },
      { t: 0.38, ease: 'inOut', R: G([-0.2, -0.3, 0.42], [0.15, 0, 1], [-0.1, 1, 0]), body: merge(body(-40, -24, 0), STEP_L), root: DIP(0.04) },
      { t: 0.55, ease: 'snap', R: G([-0.08, -0.28, 0.5], [0.3, 0, 0.95], [0, 1, 0]), body: merge(body(18, 10, 6), { aim: { 'L Thigh': [0.12, -1, 0.38] } }), root: DIP(0.08, 0.08) },
      { t: 0.72, R: G([0.05, -0.3, 0.5], [0.6, -0.05, 0.8], [0, 1, 0]), body: body(36, 18, 6), root: DIP(0.07, 0.06) },
      { t: 1.0, ease: 'out', R: GUARDS.rifle.R, body: body(0, 0), root: LOW },
    ], [0.55]],
  },
};

function attacks(cls: WeaponClass): KeyedClip[] {
  const a = ATTACKS[cls];
  return (['light', 'heavy'] as const).map((k, i) => {
    const [dur, beats, hits] = a[k];
    return clip(cls, k, dur, beats, { about: `${cls}: ${a.about[i]}`, events: hits.map((t) => ({ t, name: 'impact' })) });
  });
}

// ---- getting up -----------------------------------------------------------------------------------------------------

const KNEEL_R_UP: Pose = {
  aim: { 'L Thigh': [0.05, -1, 0.15], 'L Calf': [0, -0.12, -1], 'L Foot': [0, 0.2, -1], 'R Thigh': [-0.25, -0.15, 1], 'R Calf': [-0.05, -1, 0.05], 'R Foot': [-0.1, -0.5, 1] },
};

export const GETUPS: KeyedClip[] = [
  {
    name: 'getup_back',
    about: 'from lying face up: knees up, sit up, roll onto a knee, push up, shake it off',
    duration: 2.4,
    base: LIE_UP,
    keys: [
      { t: 0, ...LIE_UP },
      { t: 0.35, ease: 'in', aim: sym({ Thigh: [0.15, 0.7, 0.7], Calf: [0.1, -0.6, 0.8], UpperArm: [0.7, -0.2, -0.6], Forearm: [0.3, -0.9, 0.2] }) },
      { t: 0.7, turn: { Pelvis: [-35, 0, 0], Spine1: [25, 0, 0], Spine2: [15, 0, 0], Head: [10, -8, 0] }, height: 0.18,
        aim: { 'R UpperArm': [-0.4, -0.6, 0.5], 'R Forearm': [-0.1, -1, 0.3], 'L UpperArm': [0.5, -0.7, -0.5], 'L Forearm': [0.1, -1, -0.1] } },
      { t: 1.05, turn: { Pelvis: [5, -35, 0], Spine1: [25, 0, 0], Spine2: [10, 0, 0], Head: [-10, 20, 0] }, height: 0.38, ...KNEEL_R_UP,
        aim: { ...KNEEL_R_UP.aim, 'R UpperArm': [-0.2, -0.8, 0.5], 'R Forearm': [0.1, -0.7, 0.7], 'L UpperArm': [0.3, -1, 0.1], 'L Forearm': [0.1, -1, 0.2] } },
      { t: 1.45, ease: 'inOut', turn: { Pelvis: [0, -12, 0], Spine1: [25, 0, 0], Spine2: [6, 0, 0], Head: [-14, 8, 0] }, height: -0.12,
        aim: { 'L Thigh': [0.1, -1, -0.1], 'L Calf': [0.05, -1, -0.25], 'R Thigh': [-0.12, -1, 0.25], 'R Calf': [-0.04, -1, 0] } },
      { t: 1.8, ease: 'back', ...STAND, aim: { ...STAND.aim, ...TAIL_REST }, turn: { Pelvis: [0, 0, 0], Spine1: [0, 0, 0], Spine2: [0, 0, 0], Head: [0, 0, 0] }, height: 0 },
      { t: 2.0, turn: { Head: [2, 12, 0] } },
      { t: 2.2, turn: { Head: [2, -7, 0] } },
      { t: 2.4, turn: { Head: [0, 0, 0] } },
    ],
    lag: { Head: 0.08, 'L Forearm': 0.05, 'R Forearm': 0.05, Spine2: 0.04 },
  },
  {
    name: 'getup_front',
    about: 'from lying face down: push up, knees under, one foot forward, stand',
    duration: 2.3,
    base: LIE_DOWN,
    keys: [
      { t: 0, ...LIE_DOWN },
      { t: 0.35, ease: 'in', turn: { Pelvis: [70, 0, 0], Head: [-10, 0, 0] }, height: 0.25, aim: sym({ UpperArm: [0.3, -1, 0.35], Forearm: [0.1, -1, 0.1] }) },
      { t: 0.75, turn: { Pelvis: [30, 0, 0], Spine1: [15, 0, 0], Head: [-20, 0, 0] }, height: 0.36,
        aim: { ...sym({ Thigh: [0.1, -1, 0.25], Calf: [0, -0.1, -1], Foot: [0, 0.2, -1], UpperArm: [0.2, -1, 0.3], Forearm: [0.05, -1, 0] }) } },
      { t: 1.15, turn: { Pelvis: [10, -10, 0], Spine1: [25, 0, 0], Head: [-16, 6, 0] }, height: 0.4, ...KNEEL_R_UP,
        aim: { ...KNEEL_R_UP.aim, 'R UpperArm': [-0.2, -0.8, 0.5], 'R Forearm': [0.1, -0.7, 0.7], 'L UpperArm': [0.3, -1, 0.1], 'L Forearm': [0.1, -1, 0.2] } },
      { t: 1.55, ease: 'inOut', turn: { Pelvis: [0, -6, 0], Spine1: [24, 0, 0], Spine2: [6, 0, 0], Head: [-12, 4, 0] }, height: -0.12,
        aim: { 'L Thigh': [0.1, -1, -0.1], 'L Calf': [0.05, -1, -0.25], 'R Thigh': [-0.12, -1, 0.25], 'R Calf': [-0.04, -1, 0] } },
      { t: 1.95, ease: 'back', ...STAND, aim: { ...STAND.aim, ...TAIL_REST }, turn: { Pelvis: [0, 0, 0], Spine1: [0, 0, 0], Spine2: [0, 0, 0], Head: [0, 0, 0] }, height: 0 },
      { t: 2.3, turn: { Head: [0, 0, 0] } },
    ],
    lag: { Head: 0.08, 'L Forearm': 0.05, 'R Forearm': 0.05, Spine2: 0.04 },
  },
];

// ---- hits the source packs lack (hit_front, knockdown_back come from them: tools/anim/src/sources.json) ---------------

const UPRIGHT = { Pelvis: [0, 0, 0] as V3, Spine1: [0, 0, 0] as V3, Spine2: [0, 0, 0] as V3, Neck: [0, 0, 0] as V3, Head: [0, 0, 0] as V3 };

export const HITS: KeyedClip[] = [
  {
    name: 'hit_back',
    about: 'struck from behind: hips shoved forward, chest and head whip back, arms fly back, then the body catches up',
    duration: 0.62,
    base: STAND,
    keys: [
      { t: 0, ...STAND, turn: UPRIGHT },
      { t: 0.07, ease: 'snap', root: [0, 0, 0.07], turn: { Pelvis: [-6, 0, 0], Spine1: [-14, 0, 2], Spine2: [-10, 0, 0], Head: [-22, 0, 0] },
        aim: sym({ UpperArm: [0.4, -0.75, -0.55], Forearm: [0.3, -0.8, -0.5] }), curl: { L: 0.1, R: 0.1 } },
      { t: 0.24, ease: 'out', root: [0, -0.03, 0.04], turn: { Pelvis: [8, 0, 0], Spine1: [12, 0, -2], Spine2: [8, 0, 0], Head: [10, 0, 0] },
        aim: { ...sym({ UpperArm: [0.3, -0.95, 0.15], Forearm: [0.2, -0.85, 0.45] }), 'R Thigh': [-0.12, -1, 0.2], 'R Calf': [-0.05, -1, -0.08] }, curl: { L: 0.5, R: 0.5 } },
      { t: 0.62, ease: 'back', ...STAND, root: [0, 0, 0], turn: UPRIGHT },
    ],
    lag: { Head: 0.06, Neck: 0.04, 'L Forearm': 0.05, 'R Forearm': 0.05, 'L Hand': 0.07, 'R Hand': 0.07 },
  },
  {
    name: 'knockdown_front',
    about: 'struck from behind and thrown forward: stumble a step, knees go, hands catch the fall, flat on the front',
    duration: 1.35,
    base: STAND,
    keys: [
      { t: 0, ...STAND, turn: UPRIGHT },
      { t: 0.08, ease: 'snap', root: [0, 0, 0.1], turn: { Pelvis: [-4, 0, 0], Spine1: [-16, 0, 0], Spine2: [-8, 0, 0], Head: [-25, 0, 0] },
        aim: sym({ UpperArm: [0.45, -0.6, -0.65], Forearm: [0.3, -0.7, -0.6] }), curl: { L: 0.1, R: 0.1 } },
      { t: 0.36, root: [0, 0, 0.3], height: -0.1, turn: { Pelvis: [28, 0, 0], Spine1: [18, 0, 0], Spine2: [8, 0, 0], Head: [-12, 0, 0] },
        aim: { 'L Thigh': [0.1, -0.75, 0.65], 'L Calf': [0.05, -1, 0.05], 'L Foot': [0.1, -0.3, 1], 'R Thigh': [-0.12, -0.95, -0.35], 'R Calf': [-0.05, -0.7, -0.7],
          ...sym({ UpperArm: [0.35, -0.45, 0.8], Forearm: [0.2, -0.4, 0.9] }) }, curl: { L: 0.2, R: 0.2 } },
      { t: 0.66, ease: 'in', height: 0.34, root: [0, 0, 0.28], turn: { Pelvis: [55, 0, 0], Spine1: [14, 0, 0], Spine2: [6, 0, 0], Head: [-28, 0, 0] },
        aim: { ...sym({ Thigh: [0.12, -0.75, 0.6], Calf: [0.05, 0.1, -1], Foot: [0.05, 0.3, -1], UpperArm: [0.3, -0.75, 0.6], Forearm: [0.15, -0.8, 0.55] }) } },
      { t: 0.9, ease: 'in', height: 0.2, root: [0, 0, 0.12], turn: { Pelvis: [76, 0, 0], Spine1: [8, 0, 0], Spine2: [4, 0, 0], Head: [-34, 0, 0] },
        aim: { ...sym({ Thigh: [0.14, -0.35, -0.9], Calf: [0.06, 0.1, -1], Foot: [0.1, -0.6, -0.8], UpperArm: [0.35, -0.85, 0.4], Forearm: [0.15, -0.6, 0.8] }) } },
      { t: 1.1, ease: 'back', ...LIE_DOWN, root: [0, 0, 0] },
      { t: 1.35, ...LIE_DOWN, root: [0, 0, 0] },
    ],
    lag: { Head: 0.07, Neck: 0.05, 'L Forearm': 0.04, 'R Forearm': 0.04, Tail: 0.1 },
  },
];

export const FIGHT_CLIPS: KeyedClip[] = [
  ...WEAPON_CLASSES.flatMap((c) => [idle(c), ...attacks(c), ...(c === 'unarmed' ? [] : drawHolster(c))]),
  ...HITS,
  ...GETUPS,
];

/** The clip names of a weapon class, for the runtime. */
export const classClips = (c: WeaponClass) => ({
  idle: `${c}_idle`, light: `${c}_light`, heavy: `${c}_heavy`,
  ...(c === 'unarmed' ? {} : { draw: `${c}_draw`, holster: `${c}_holster` }),
});
