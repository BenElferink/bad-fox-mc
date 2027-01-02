// Hand-keyed clips as data. A clip is a list of keys; each key sets some channels of some bones, in fox space, so one
// clip fits both genders (directions, not rig-local rotations). Channels interpolate on their own: a key that leaves a
// bone's channel out does not pin it, so a swing can key the arm on the strike and the hips a beat earlier.
//
//   aim   bone -> direction (fox space) from the bone to its child (rig.ts CHILD): limbs, spine, neck, head, tail
//   turn  bone -> [pitch, yaw, roll] degrees about fox X, Y, Z, at the bone's pivot, on top of the pose so far
//   twist bone -> degrees about the bone's own axis, after its aim (palm and forearm roll)
//   curl  fingers: 0 open .. 1 fist, per side
//   wrap  thumbs: 0 folds over the curled fingers (a fist) .. 1 wraps round a handle in the palm (a held weapon), per side
//   root  pelvis offset in metres, fox space, from its rest position
//   height pelvis height above the soles in metres (lying, kneeling: poses far from standing); 0 or less is relative
//         to standing (0 = standing, -0.08 = 8 cm lower), so one clip fits both genders' leg lengths
//   grip  side -> palm position, weapon axis, knuckle direction, solved with arm IK (weapons: animate the weapon,
//         the arm follows). Position in arm lengths from the shoulder centre, all three in the chest's frame. A zero
//         knuckle keeps the wrist straight (fists: the knuckles run along the forearm, ik.ts placeHand).
//   elbow side -> direction the elbow bends toward for a grip, in the chest's frame
//
// Weight and follow-through come from three tools: per-key easing (anticipation 'in', strikes 'snap', settles 'back'),
// lag (a bone reads its channels this many seconds late: the head and hands trail the hips) and smooth C1 splines
// between keys by default. tools/anim bakes every clip per gender to sampled quaternions (bake: keyed.ts sampleClip).
import * as THREE from 'three';
import { BONES, CHILD, mirrorName, type Skeleton, type V3 } from './rig';
import { aimBone, rotateWorld, setWorldQuaternion } from './bone';
import { gripFrame, limbLength, limbs, placeHand, solveTwoBone, type GripFrame } from './ik';

export type Ease = 'smooth' | 'linear' | 'hold' | 'in' | 'out' | 'inOut' | 'back' | 'snap';
export interface Channels {
  aim?: Record<string, V3>;
  turn?: Record<string, V3>;
  twist?: Record<string, number>;
  curl?: { L?: number; R?: number };
  wrap?: { L?: number; R?: number };
  root?: V3;
  height?: number;
  grip?: { L?: Grip; R?: Grip };
  elbow?: { L?: V3; R?: V3 };
}
/** [palm x, y, z (arm lengths from the shoulder centre), axis x, y, z, knuckle x, y, z], chest frame */
export type Grip = [number, number, number, number, number, number, number, number, number];
export interface Key extends Channels {
  t: number;
  /** easing of the segment that ends at this key (default 'smooth') */
  ease?: Ease;
}
export type Pose = Channels;
export type Mask = 'full' | 'upper' | 'lower';
export interface ClipEvent { t: number; name: string }

export interface KeyedClip {
  name: string;
  duration: number;
  loop?: boolean;
  /** a pose applied under the keys: a channel a key never sets keeps the base value */
  base?: Pose;
  keys: Key[];
  /** seconds a bone reads its channels late (overlapping action) */
  lag?: Record<string, number>;
  events?: ClipEvent[];
  mask?: Mask;
  /** played additively on top of another clip (three.js AnimationUtils.makeClipAdditive, reference frame 0) */
  additive?: boolean;
  /** runtime curves that are not bone channels (hop on/off: path 0..1 from the stand spot to the seat, lift in metres) */
  curves?: Record<string, [t: number, v: number][]>;
  /**
   * Keep the balls of the feet on or above the floor (the rest pose's), bending the knees by IK where a key would push a
   * foot through it. On by default for full-body clips; off for clips played somewhere else than the floor (riding).
   */
  floor?: boolean;
  /** what the clip is for, in a few words (docs and the viewer) */
  about?: string;
}

// ---- easing and interpolation ---------------------------------------------------------------------------------------

const EASE: Record<Exclude<Ease, 'smooth' | 'hold'>, (u: number) => number> = {
  linear: (u) => u,
  in: (u) => u * u * u,
  out: (u) => 1 - (1 - u) ** 3,
  inOut: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
  back: (u) => { const c = 1.6; return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2; },
  snap: (u) => (u >= 1 ? 1 : 1 - 2 ** (-9 * u)) / (1 - 2 ** -9),
};

type Pt = { t: number; v: number[]; ease: Ease };

/** Value of a channel at time t: Catmull-Rom Hermite between keys ('smooth'), or eased lerp. Holds before/after. */
export function sampleChannel(pts: Pt[], t: number, loop = false, duration = 0): number[] {
  const n = pts.length;
  if (n === 1 || t <= pts[0].t) return pts[0].v;
  if (t >= pts[n - 1].t) return pts[n - 1].v;
  let i = 0;
  while (i < n - 2 && t > pts[i + 1].t) i++;
  const a = pts[i], b = pts[i + 1], h = b.t - a.t, u = (t - a.t) / h;
  if (b.ease === 'hold') return a.v;
  if (b.ease !== 'smooth') { const e = EASE[b.ease](u); return a.v.map((x, k) => x + (b.v[k] - x) * e); }
  const tangent = (j: number) => {
    // centred difference; at the ends of a loop wrap around, else flat (eases in and out of the first/last key)
    let p = pts[j - 1], q = pts[j + 1], dt: number;
    if (!p || !q) {
      if (!loop) return a.v.map(() => 0);
      p = p ?? { ...pts[n - 2], t: pts[n - 2].t - duration };
      q = q ?? { ...pts[1], t: pts[1].t + duration };
    }
    dt = q.t - p.t;
    return q.v.map((x, k) => (x - p.v[k]) / dt);
  };
  const m0 = tangent(i), m1 = tangent(i + 1);
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  return a.v.map((x, k) => h00 * x + h10 * h * m0[k] + h01 * b.v[k] + h11 * h * m1[k]);
}

// ---- channels -------------------------------------------------------------------------------------------------------

type Kind = 'aim' | 'turn' | 'twist' | 'curl' | 'wrap' | 'root' | 'height' | 'grip' | 'elbow';
interface Compiled { clip: KeyedClip; ch: Map<string, Pt[]>; base: Map<string, number[]> }
const chKey = (kind: Kind, bone: string) => `${kind}|${bone}`;

function channelsOf(c: Channels, add: (k: string, v: number[]) => void) {
  for (const [b, v] of Object.entries(c.aim ?? {})) add(chKey('aim', b), v as number[]);
  for (const [b, v] of Object.entries(c.turn ?? {})) add(chKey('turn', b), v as number[]);
  for (const [b, v] of Object.entries(c.twist ?? {})) add(chKey('twist', b), [v as number]);
  if (c.curl?.L !== undefined) add(chKey('curl', 'L'), [c.curl.L]);
  if (c.curl?.R !== undefined) add(chKey('curl', 'R'), [c.curl.R]);
  if (c.wrap?.L !== undefined) add(chKey('wrap', 'L'), [c.wrap.L]);
  if (c.wrap?.R !== undefined) add(chKey('wrap', 'R'), [c.wrap.R]);
  if (c.root) add(chKey('root', 'Pelvis'), c.root);
  if (c.height !== undefined) add(chKey('height', 'Pelvis'), [c.height]);
  for (const sd of ['L', 'R'] as const) {
    const g = c.grip?.[sd], e = c.elbow?.[sd];
    if (g) add(chKey('grip', sd + ' Hand'), g);
    if (e) add(chKey('elbow', sd + ' Hand'), e);
  }
}

/** Compiles a clip's keys into channels. `restHeight` (pelvis above the soles at rest) resolves relative heights. */
export function compile(clip: KeyedClip, restHeight = 0): Compiled {
  const ch = new Map<string, Pt[]>();
  const abs = (key: string, v: number[]) => (key.startsWith('height|') && v[0] <= 0 ? [restHeight + v[0]] : v);
  for (const k of [...clip.keys].sort((x, y) => x.t - y.t))
    channelsOf(k, (key, v) => { const l = ch.get(key) ?? []; l.push({ t: k.t, v: abs(key, v), ease: k.ease ?? 'smooth' }); ch.set(key, l); });
  const base = new Map<string, number[]>();
  if (clip.base) channelsOf(clip.base, (key, v) => base.set(key, abs(key, v)));
  // a channel first keyed after the start begins from its base value, or from rest where rest is known (turns,
  // twists and root offsets are zero, height is standing); aims and grips with neither hold their first key
  const REST: Record<string, () => number[]> = {
    turn: () => [0, 0, 0], twist: () => [0], root: () => [0, 0, 0], height: () => [restHeight], curl: () => [0], wrap: () => [0],
  };
  for (const [key, pts] of ch) {
    if (pts[0].t <= 0) continue;
    const start = base.get(key) ?? REST[key.slice(0, key.indexOf('|'))]?.();
    if (start) pts.unshift({ t: 0, v: start, ease: 'smooth' });
  }
  return { clip, ch, base };
}

/** Every channel's value at time t (each bone at t minus its lag). */
function valuesAt(c: Compiled, t: number) {
  const out = new Map<string, number[]>(c.base);
  const { loop, duration, lag } = c.clip;
  for (const [key, pts] of c.ch) {
    const bone = key.slice(key.indexOf('|') + 1);
    let tt = t - (lag?.[bone] ?? 0);
    if (loop && duration > 0) tt = ((tt % duration) + duration) % duration;
    out.set(key, sampleChannel(pts, tt, loop, duration));
  }
  return out;
}

// ---- posing a skeleton ------------------------------------------------------------------------------------------------

const D2R = Math.PI / 180;
/** fingers bend about their local Z; -1 curls them into the palm on this rig (verify in mockups/anim when changing) */
export const FINGER_BEND = -1;
// degrees per joint at a full curl (times FINGER_BEND). The thumb folds the other way about its Z, over the fingers:
// with the fingers' sign it stuck up out of the fist (a thumbs-up guard; seen in the viewer).
const CURL_DEG = { thumb: [-25, -12, -12], finger: [75, 95, 60] };
/**
 * The thumb round a handle at a full curl (the right hand; the left mirrors X and Y of the root's turn): the root turns
 * by this rotation vector (degrees, its local frame) to bring the thumb across the handle instead of along it, then its
 * two joints bend about the fist axis like the fingers do. Fitted on both rigs (data/anim/rigs.json): the thumb tip
 * ends over the index finger's middle joint, about 2.6 cm from the handle's line, where before it stuck out along the
 * hand 5 cm from it (the Lightsabers and Samurai Swords close-ups).
 */
const THUMB_WRAP = { root: [25, 8, 48] as V3, bend: [20, 37] };

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _e = new THREE.Euler();

/** What grip and height channels need to know about a rig at rest (rig.ts Skeleton or a composed fox). */
export interface PoseContext {
  /** pelvis height above the soles at rest, world units */
  restHeight: number;
  /** chest (Spine2) world rotation at rest, relative to fox space */
  chestRest: THREE.Quaternion;
  /** arm length per side, world units */
  armLen: { L: number; R: number };
  /** grip frames per side (ik.ts gripFrame) */
  grip: { L: GripFrame; R: GripFrame };
}

export function poseContext(bones: Record<string, THREE.Bone>, space = new THREE.Quaternion()): PoseContext {
  const wp = (b: string) => bones[b].getWorldPosition(new THREE.Vector3());
  const sole = Math.min(...['L', 'R'].flatMap((s) => [wp(`${s} Toe0`).y, wp(`${s} Toe0Nub`).y, wp(`${s} Foot`).y - 0.0]));
  const chestRest = space.clone().invert().multiply(bones.Spine2.getWorldQuaternion(new THREE.Quaternion()));
  const arm = (s: 'L' | 'R') => limbLength(limbs(bones, s).arm);
  return { restHeight: wp('Pelvis').y - sole, chestRest, armLen: { L: arm('L'), R: arm('R') }, grip: { L: gripFrame(bones, 'L'), R: gripFrame(bones, 'R') } };
}

/**
 * Poses canonical bones with channel values. `space` is the world rotation of fox space (identity for a skeleton from
 * rig.ts, the fox's world rotation at runtime). Starts from the bones' current rotations: reset to rest first.
 */
export function applyChannels(bones: Record<string, THREE.Bone>, values: Map<string, number[]>, opts: { space?: THREE.Quaternion; pelvisRest?: THREE.Vector3; ctx?: PoseContext } = {}) {
  const space = opts.space ?? new THREE.Quaternion();
  const pel = bones.Pelvis;
  // root first: the pelvis carries everything
  const root = values.get(chKey('root', 'Pelvis')), height = values.get(chKey('height', 'Pelvis'));
  if ((root || height) && pel && opts.pelvisRest) {
    pel.position.copy(opts.pelvisRest);
    pel.parent!.updateMatrixWorld(true);
    const w = pel.parent!.localToWorld(_v.copy(opts.pelvisRest));
    if (root) w.add(_v2.set(root[0], root[1], root[2]).applyQuaternion(space));
    if (height && opts.ctx) w.add(_v2.set(0, height[0] - opts.ctx.restHeight, 0).applyQuaternion(space));
    pel.position.copy(pel.parent!.worldToLocal(w));
    pel.updateMatrixWorld(true);
  }
  for (const b of BONES) {
    const bone = bones[b];
    if (!bone) continue;
    const turn = values.get(chKey('turn', b));
    if (turn) {
      // a fox-space rotation, turned into world space: space * R * space^-1
      _e.set(turn[0] * D2R, turn[1] * D2R, turn[2] * D2R, 'YXZ');
      rotateWorld(bone, space.clone().multiply(new THREE.Quaternion().setFromEuler(_e)).multiply(space.clone().invert()));
    }
    const aim = values.get(chKey('aim', b));
    const child = bones[CHILD[b]];
    if (aim && child) aimBone(bone, child, new THREE.Vector3(aim[0], aim[1], aim[2]), space);
    const twist = values.get(chKey('twist', b));
    if (twist && child) {
      const axis = child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
      rotateWorld(bone, new THREE.Quaternion().setFromAxisAngle(axis, twist[0] * D2R));
    }
  }
  // grips: the weapon's path drives the arm
  if (opts.ctx) {
    const ctx = opts.ctx;
    const chest = space.clone().multiply(space.clone().invert().multiply(bones.Spine2.getWorldQuaternion(new THREE.Quaternion())).multiply(ctx.chestRest.clone().invert()));
    const centre = bones['L UpperArm'].getWorldPosition(new THREE.Vector3()).add(bones['R UpperArm'].getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
    for (const s of ['L', 'R'] as const) {
      const g = values.get(chKey('grip', s + ' Hand'));
      if (!g) continue;
      const L = ctx.armLen[s];
      const at = new THREE.Vector3(g[0], g[1], g[2]).multiplyScalar(L).applyQuaternion(chest).add(centre);
      const axis = new THREE.Vector3(g[3], g[4], g[5]).normalize().applyQuaternion(chest);
      // a keyed knuckle is a direction; one fading toward zero (a key into a straight wrist) hands over to the straight
      // wrist over its last half
      const kv = new THREE.Vector3(g[6], g[7], g[8]), kl = kv.length();
      const knuckle = (kl > 1e-6 ? kv.divideScalar(kl) : kv).applyQuaternion(chest), own = Math.min(1, kl / 0.5);
      const e = values.get(chKey('elbow', s + ' Hand')) ?? [s === 'L' ? 0.6 : -0.6, -0.6, -0.4];
      const shoulder = bones[`${s} UpperArm`].getWorldPosition(new THREE.Vector3());
      const pole = shoulder.add(new THREE.Vector3(e[0], e[1], e[2]).normalize().multiplyScalar(L).applyQuaternion(chest));
      placeHand(limbs(bones, s).arm, ctx.grip[s], at, axis, knuckle, pole, 1, own);
    }
  }
  for (const s of ['L', 'R'] as const) {
    const c = values.get(chKey('curl', s))?.[0];
    if (!c) continue;
    for (let f = 1; f < 4; f++) {
      [`Finger${f}`, `Finger${f}1`, `Finger${f}2`].forEach((n, i) => {
        const bone = bones[`${s} ${n}`];
        if (bone) bone.quaternion.multiply(_q.setFromAxisAngle(_v.set(0, 0, 1), FINGER_BEND * c * CURL_DEG.finger[i] * D2R));
      });
    }
    // the thumb: folded over the fingers, or wrapped round the handle, or between by the wrap channel
    const w = values.get(chKey('wrap', s))?.[0] ?? 0;
    const thumb = [0, 1, 2].map((i) => bones[`${s} ${['Finger0', 'Finger01', 'Finger02'][i]}`]);
    if (thumb.some((b) => !b)) continue;
    const fold = (i: number) => new THREE.Quaternion().setFromAxisAngle(_v.set(0, 0, 1), FINGER_BEND * c * CURL_DEG.thumb[i] * D2R);
    if (w <= 0) { thumb.forEach((b, i) => b.quaternion.multiply(fold(i))); continue; }
    const sx = s === 'R' ? 1 : -1;
    const rv = new THREE.Vector3(THUMB_WRAP.root[0] * sx, THUMB_WRAP.root[1] * sx, THUMB_WRAP.root[2]);
    const wrap0 = new THREE.Quaternion().setFromAxisAngle(rv.clone().normalize(), rv.length() * c * D2R);
    thumb[0].quaternion.multiply(fold(0).slerp(wrap0, w));
    // the joints bend about the fist axis (hand space), as each joint's frame sees it
    const axis = (opts.ctx?.grip[s] ?? gripFrame(bones, s)).axis;
    let chain = thumb[0].quaternion.clone();
    for (let i = 1; i < 3; i++) {
      const local = axis.clone().applyQuaternion(chain.clone().multiply(thumb[i].quaternion).invert());
      const wrap = new THREE.Quaternion().setFromAxisAngle(local.normalize(), -sx * THUMB_WRAP.bend[i - 1] * c * D2R);
      thumb[i].quaternion.multiply(fold(i).slerp(wrap, w));
      chain = chain.multiply(thumb[i].quaternion);
    }
  }
  for (const b of BONES) bones[b]?.updateMatrixWorld(true);
}

const contexts = new WeakMap<Skeleton, PoseContext>();
/** The pose context of a rig skeleton, measured once at rest. */
export function skeletonContext(sk: Skeleton): PoseContext {
  let c = contexts.get(sk);
  if (!c) {
    for (const k in sk.rest) sk.bones[k].quaternion.copy(sk.rest[k]);
    sk.bones.Pelvis.position.copy(sk.restPos.Pelvis);
    sk.root.updateMatrixWorld(true);
    c = poseContext(sk.bones);
    contexts.set(sk, c);
  }
  return c;
}

/** Poses a rig skeleton (rig.ts buildSkeleton) at time t of a clip, from rest. */
export function poseAt(sk: Skeleton, c: Compiled, t: number) {
  const ctx = skeletonContext(sk);
  for (const k in sk.rest) sk.bones[k].quaternion.copy(sk.rest[k]);
  sk.bones.Pelvis.position.copy(sk.restPos.Pelvis);
  sk.root.updateMatrixWorld(true);
  // the skeleton's top group scales rig units to metres, so fox space is world space
  applyChannels(sk.bones, valuesAt(c, t), { pelvisRest: sk.restPos.Pelvis, ctx });
}

/** Static pose (a clip's base, or any Pose) on a skeleton, from rest. */
export function applyPose(sk: Skeleton, pose: Pose) {
  poseAt(sk, compile({ name: 'pose', duration: 0, keys: [{ t: 0, ...pose }] }, skeletonContext(sk).restHeight), 0);
}

export interface Sampled {
  name: string;
  duration: number;
  fps: number;
  times: number[];
  /** canonical bone -> local quaternions, xyzw per frame */
  rot: Record<string, number[]>;
  /** pelvis local position per frame (rig units), when the clip moves the root */
  pelvis?: number[];
}

const floors = new WeakMap<Skeleton, number>();
/** The height of the balls of the feet at rest (fox space): the floor a standing clip keeps its feet on. */
function floorOf(sk: Skeleton): number {
  let y = floors.get(sk);
  if (y === undefined) {
    skeletonContext(sk); // leaves the skeleton at rest
    for (const k in sk.rest) sk.bones[k].quaternion.copy(sk.rest[k]);
    sk.bones.Pelvis.position.copy(sk.restPos.Pelvis);
    sk.root.updateMatrixWorld(true);
    y = Math.min(sk.bones['L Toe0'].getWorldPosition(_v).y, sk.bones['R Toe0'].getWorldPosition(_v).y);
    floors.set(sk, y);
  }
  return y;
}

/** Lifts any foot whose ball is below `floor` back onto it: the knee bends (two-bone IK), the sole keeps its angle. */
export function keepFeetOnFloor(bones: Record<string, THREE.Bone>, floor: number) {
  for (const side of ['L', 'R'] as const) {
    const ball = bones[`${side} Toe0`];
    if (!ball) continue;
    const { leg } = limbs(bones, side);
    for (let pass = 0; pass < 3; pass++) {
      const under = floor - ball.getWorldPosition(_v).y;
      if (under <= 5e-4) break;
      const sole = leg.end.getWorldQuaternion(new THREE.Quaternion());
      const hip = leg.root.getWorldPosition(new THREE.Vector3()), knee = leg.mid.getWorldPosition(new THREE.Vector3());
      const ankle = leg.end.getWorldPosition(new THREE.Vector3());
      // bend the way the knee already points (out from the hip-ankle line), forward if the leg is straight
      const line = ankle.clone().sub(hip).normalize();
      const out = knee.clone().sub(hip);
      out.sub(line.clone().multiplyScalar(out.dot(line)));
      if (out.lengthSq() < 1e-8) out.set(0, 0, 1);
      solveTwoBone(leg, ankle.clone().setY(ankle.y + under), knee.clone().add(out.normalize()), 1);
      setWorldQuaternion(leg.end, sole);
      leg.end.updateMatrixWorld(true);
    }
  }
}

/** Samples a keyed clip on a skeleton at fps: local rotations of every bone in its mask. */
export function sampleClip(sk: Skeleton, clip: KeyedClip, fps = 30, maskOf: (m: Mask) => Set<string> | null = () => null): Sampled {
  const c = compile(clip, skeletonContext(sk).restHeight);
  const frames = Math.max(2, Math.ceil(clip.duration * fps - 1e-6) + 1); // the last frame lands on the duration
  const times = Array.from({ length: frames }, (_, i) => Math.min(clip.duration, i / fps));
  const keep = maskOf(clip.mask ?? 'full');
  const names = BONES.filter((b) => sk.bones[b] && (!keep || keep.has(b)));
  const rot: Record<string, number[]> = Object.fromEntries(names.map((b) => [b, [] as number[]]));
  const moves = [clip.base, ...clip.keys].some((k) => k && (k.root || k.height !== undefined));
  const pelvis: number[] = [];
  const prev: Record<string, THREE.Quaternion> = {};
  const floor = (clip.floor ?? (!clip.additive && (clip.mask ?? 'full') === 'full')) ? floorOf(sk) : null;
  for (const t of times) {
    poseAt(sk, c, t);
    if (floor !== null) keepFeetOnFloor(sk.bones, floor);
    for (const b of names) {
      const q = sk.bones[b].quaternion.clone();
      if (prev[b] && prev[b].dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); // keep one hemisphere: no flips between frames
      prev[b] = q;
      rot[b].push(q.x, q.y, q.z, q.w);
    }
    if (moves) pelvis.push(...sk.bones.Pelvis.position.toArray());
  }
  return { name: clip.name, duration: clip.duration, fps, times, rot, ...(moves ? { pelvis } : {}) };
}

// ---- mirroring --------------------------------------------------------------------------------------------------------

function mirrorChannels(c: Channels): Channels {
  const m = <T>(o: Record<string, T> | undefined, f: (v: T) => T) =>
    o && Object.fromEntries(Object.entries(o).map(([b, v]) => [mirrorName(b), f(v)]));
  return {
    ...(c.aim && { aim: m(c.aim, (v) => [-v[0], v[1], v[2]] as V3) }),
    ...(c.turn && { turn: m(c.turn, (v) => [v[0], -v[1], -v[2]] as V3) }),
    ...(c.twist && { twist: m(c.twist, (v) => -v) }),
    ...(c.curl && { curl: { L: c.curl.R, R: c.curl.L } }),
    ...(c.wrap && { wrap: { L: c.wrap.R, R: c.wrap.L } }),
    ...(c.root && { root: [-c.root[0], c.root[1], c.root[2]] as V3 }),
    ...(c.height !== undefined && { height: c.height }),
    ...(c.grip && { grip: { L: c.grip.R && mirrorGrip(c.grip.R), R: c.grip.L && mirrorGrip(c.grip.L) } }),
    ...(c.elbow && { elbow: { L: c.elbow.R && flipX(c.elbow.R), R: c.elbow.L && flipX(c.elbow.L) } }),
  };
}
const flipX = (v: V3): V3 => [-v[0], v[1], v[2]];
const mirrorGrip = (g: Grip): Grip => [-g[0], g[1], g[2], -g[3], g[4], g[5], -g[6], g[7], g[8]];

/** The same clip for the other side: left and right swapped, fox X flipped. */
export function mirrorClip(clip: KeyedClip, name: string): KeyedClip {
  return {
    ...clip,
    name,
    base: clip.base && mirrorChannels(clip.base),
    keys: clip.keys.map((k) => ({ t: k.t, ...(k.ease && { ease: k.ease }), ...mirrorChannels(k) })),
    lag: clip.lag && Object.fromEntries(Object.entries(clip.lag).map(([b, v]) => [mirrorName(b), v])),
  };
}

/** A pose with some channels replaced (poses compose by override, bone by bone). */
export function withPose(base: Pose, over: Pose): Pose {
  return {
    aim: { ...base.aim, ...over.aim },
    turn: { ...base.turn, ...over.turn },
    twist: { ...base.twist, ...over.twist },
    curl: { ...base.curl, ...over.curl },
    wrap: { ...base.wrap, ...over.wrap },
    grip: { ...base.grip, ...over.grip },
    elbow: { ...base.elbow, ...over.elbow },
    ...((over.root ?? base.root) && { root: over.root ?? base.root }),
    ...((over.height ?? base.height) !== undefined && { height: over.height ?? base.height }),
  };
}
