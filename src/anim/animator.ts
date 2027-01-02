// One fox's animation: a base layer on a three.js AnimationMixer (locomotion blend or one full-body clip at a time,
// cross-faded), an upper-body overlay (a swing over walk or run), additive layers (ride lean, tuck, brace), then
// post-steps that need the final pose: ride IK, the weapon's support hand, the tail's follow-through, head look-at.
//
// Every full-body clip carries all 66 bones, so the mixer rewrites the whole pose each frame and the post-steps never
// accumulate. Overlays and additives are sampled by hand (three.js blends equal-weight actions as an average, not an
// override).
//
// The base weights always add up to 1: three.js fills anything short of 1 with the rest pose (arms out), which would
// flash through every cross-fade that has more or fewer than two clips in it.
import * as THREE from 'three';
import type { Fox } from '../fox/compose';
import type { AnimLibrary, ClipMeta } from './library';
import { canonical, canonicalBones, UPPER, type Gender } from './rig';
import { rotateWorld } from './bone';
import { TailSpring } from './secondary';

export interface PlayOptions {
  /** cross-fade seconds (default 0.18) */
  fade?: number;
  /** playback rate */
  speed?: number;
  /** 'upper' plays over the base layer, upper body only (weapon idles, swings while moving) */
  layer?: 'base' | 'upper';
  /** keep a one-shot's last frame when it ends, until something else plays or locomote() is called */
  hold?: boolean;
  /** clip to play when a one-shot ends (instead of locomotion) */
  next?: string;
  /** start time in seconds */
  from?: number;
}

export interface AnimEvent { name: string; clip: string; time: number }
type PostStep = (dt: number) => void;

interface Sampler { obj: THREE.Object3D; kind: 'q' | 'p'; interp: THREE.Interpolant }
interface Overlay {
  name: string; meta: ClipMeta; samplers: Sampler[]; time: number; speed: number;
  w: number; target: number; rate: number; opts: PlayOptions; prevTime: number;
  /** resolves play(): true when the clip ran to its end, false when something took its place */
  done?: (ended: boolean) => void;
}
interface BaseEntry {
  name: string; w: number; target: number; rate: number; prevTime: number;
  /** the weight before this frame's step */
  w0?: number;
  /** a clip of its own; the locomotion blend has none */
  action?: THREE.AnimationAction; loop?: boolean; opts?: PlayOptions;
  /** the clip time its travel has been counted up to; a loop's runs on past its end */
  moved?: number;
  /** a one-shot that has reached its last frame */
  ended?: boolean;
  done?: (ended: boolean) => void;
}

const LOCO = ['idle', 'walk', 'jog', 'run'] as const;
const settle = (e: { done?: (ended: boolean) => void }, ended: boolean) => { const d = e.done; e.done = undefined; d?.(ended); };
const rateOf = (fade: number) => 1 / Math.max(fade, 1e-3);
/** an event at the very start of a clip counts as passed on its first frame */
const BEFORE = 1e-6;
/** how far the head turns to look at something, degrees to a side and up or down */
const LOOK_YAW = 50, LOOK_PITCH = 30;

/**
 * three.js keeps one action per clip, so a clip replayed while it still fades out would cut itself off, and idle played
 * on its own would take locomotion's. Copies of the clip (the same track arrays) give it more: 0 is the clip itself, for
 * locomotion; play() takes turns with 1 and 2.
 */
const copies = new WeakMap<THREE.AnimationClip, THREE.AnimationClip[]>();
function copyOf(clip: THREE.AnimationClip, n: 1 | 2) {
  let c = copies.get(clip);
  if (!c) copies.set(clip, (c = []));
  return (c[n] ??= new THREE.AnimationClip(clip.name, clip.duration, clip.tracks, clip.blendMode));
}

/** A curve's value at time t, straight lines between its points (the bake samples the travel densely enough for it). */
function along(curve: [number, number][] | undefined, t: number) {
  if (!curve?.length) return 0;
  const i = curve.findIndex(([at]) => at >= t);
  if (i <= 0) return curve[i < 0 ? curve.length - 1 : 0][1];
  const [t0, v0] = curve[i - 1], [t1, v1] = curve[i];
  return v0 + ((v1 - v0) * (t - t0)) / Math.max(t1 - t0, BEFORE);
}
/** How far a clip has carried the fox along one of its curves by time t; a loop starts each lap where the last ended. */
function carried(meta: ClipMeta, key: 'rootX' | 'rootZ', t: number) {
  const c = meta.curves?.[key];
  if (!meta.loop) return along(c, t);
  const lap = Math.floor(t / meta.duration);
  return lap * (along(c, meta.duration) - along(c, 0)) + along(c, t - lap * meta.duration);
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _v = new THREE.Vector3();

export class FoxAnimator {
  readonly fox: Fox;
  readonly gender: Gender;
  readonly bones: Record<string, THREE.Bone>;
  readonly mixer: THREE.AnimationMixer;
  readonly tail: TailSpring;
  /** the pelvis at rest, in the fox group's space (feet on the ground at y = 0) */
  readonly restPelvis: THREE.Vector3;
  /** every bone's rest rotation (local), as compose() leaves the fox: what a straight wrist is (ik.ts gripFrame) */
  readonly rest: Record<string, THREE.Quaternion>;
  /** the chest's (Spine2) rest rotation in the fox group's space: what the chest has turned is measured from it */
  readonly restChest: THREE.Quaternion;
  /** the RideController whose bike the fox is on, or hopping on or off (it sets this): the bars have the hands */
  aboard: object | null = null;
  /**
   * How far the clips moved the fox in the last update(): metres, in the fox's own space (+X its left, +Z forward, Y always
   * 0). Nothing here moves it: whoever owns the fox's place does, by this much after each update(), and may be stopped by a
   * wall. Zero unless a clip that travels plays (a knockdown: rootX and rootZ in its curves). Read it, don't keep it: the
   * next update() writes over it.
   *
   * The clip being played counts in full from its first frame, however long it fades in, so a blow always carries the fox
   * the distance it was made for. A clip that something else took over from counts by what is left of its weight, so the
   * fox slows down as the clip fades instead of stopping dead. Upper-body clips never travel, nor does a fox on a bike.
   * Not for a fox that a physics body already carries (thrown off a bike, sliding): that would move it twice.
   */
  readonly travel = new THREE.Vector3();
  private base: BaseEntry[] = [];
  private overlays: Overlay[] = [];
  private additives = new Map<string, Overlay>();
  private post: { order: number; step: PostStep }[] = [];
  private listeners = new Set<(e: AnimEvent) => void>();
  private speed = 0;
  private phase = 0;
  private look = { target: null as THREE.Vector3 | null, w: 0, goal: 0, yaw: 0, pitch: 0 };
  /** clip events passed this frame, told to the listeners once the pose is final */
  private passed: AnimEvent[] = [];
  private disposed = false;

  readonly lib: AnimLibrary;
  /** the pose as the mixer left it last frame (every bone's rotation, the pelvis' position), put back before the next */
  private readonly mixed: [THREE.Bone, THREE.Quaternion][];
  private readonly mixedPelvis: THREE.Vector3;
  private readonly restPelvisLocal: THREE.Vector3;

  constructor(fox: Fox, lib: AnimLibrary) {
    this.fox = fox;
    this.lib = lib;
    this.gender = fox.userData.traits.gender;
    this.bones = canonicalBones(fox.userData.bones);
    this.mixer = new THREE.AnimationMixer(fox);
    this.tail = new TailSpring(this.bones, fox);
    // measured before any clip plays: compose() leaves the fox at rest
    fox.updateMatrixWorld(true);
    this.restPelvis = fox.worldToLocal(this.bones.Pelvis.getWorldPosition(new THREE.Vector3()));
    this.rest = Object.fromEntries(Object.entries(this.bones).map(([k, b]) => [k, b.quaternion.clone()]));
    this.restChest = fox.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(this.bones.Spine2.getWorldQuaternion(new THREE.Quaternion()));
    this.mixed = Object.values(this.bones).map((b) => [b, b.quaternion.clone()]);
    this.mixedPelvis = this.bones.Pelvis.position.clone();
    this.restPelvisLocal = this.mixedPelvis.clone();
  }

  /** Loads the sets this fox needs (core first; ride and its weapon class when it rides or fights). */
  ready(sets: string[] = ['core']) {
    return this.lib.preload(sets, this.gender);
  }

  private clip(name: string) {
    const c = this.lib.get(name, this.gender);
    if (!c) throw new Error(`clip ${name} is not loaded for ${this.gender}: await ready([...]) with its set first`);
    return c;
  }

  // ---- base layer ---------------------------------------------------------------------------------------------------

  private fadeBaseTo(entry: BaseEntry, fade: number) {
    for (const e of this.base) if (e !== entry) { e.target = 0; e.rate = rateOf(fade); settle(e, false); }
    entry.target = 1;
    entry.rate = rateOf(fade);
    // nothing to fade from: full at once
    if (!this.base.some((e) => e.w > 0)) entry.w = 1;
    if (!this.base.includes(entry)) this.base.push(entry);
  }

  /** Starts an action with the bones at rest: three.js takes a channel's value at that moment as its original state. */
  private start(a: THREE.AnimationAction) {
    const now = this.mixed.map(([b]) => b.quaternion.clone()), pel = this.bones.Pelvis.position, at = pel.clone();
    for (const k in this.rest) this.bones[k].quaternion.copy(this.rest[k]);
    pel.copy(this.restPelvisLocal);
    a.setEffectiveWeight(0);
    a.play();
    this.mixed.forEach(([b], i) => b.quaternion.copy(now[i]));
    pel.copy(at);
  }

  /** An action for a clip on its own: one that is free, or else the fainter of its two. */
  private actionFor(clip: THREE.AnimationClip) {
    const two = ([1, 2] as const).map((n) => {
      const action = this.mixer.clipAction(copyOf(clip, n));
      return { action, entry: this.base.find((e) => e.action === action) };
    });
    const pick = two.find((x) => !x.entry) ?? (two[0].entry!.w <= two[1].entry!.w ? two[0] : two[1]);
    if (pick.entry) {
      settle(pick.entry, false);
      this.base = this.base.filter((e) => e !== pick.entry);
    }
    return pick.action;
  }

  /**
   * Idle, walk, jog and run blended by ground speed (metres per second), phase-locked so feet never skip. Call it every
   * frame on foot: a one-shot that is still playing (a swing, a hit, a get-up) finishes first, and a loop or a held last
   * frame gives way at once.
   */
  locomote(speed: number, fade = 0.25) {
    this.speed = Number.isFinite(speed) ? Math.max(0, speed) : 0;
    if (this.oneShot || this.current === 'locomotion') return;
    this.toLocomotion(fade);
  }

  /** Back to the locomotion blend now, cutting off whatever plays (after a respawn or a teleport). */
  toLocomotion(fade = 0.25) {
    if (this.disposed) return;
    if (this.current === 'locomotion') { // on its way already: no slower than asked now
      for (const e of this.base) e.rate = Math.max(e.rate, rateOf(fade));
      return;
    }
    let loco = this.base.find((e) => !e.action);
    if (!loco) {
      for (const n of LOCO) {
        if (n === 'jog' && !this.lib.get(n, this.gender)) continue; // optional (the live library has none)
        const a = this.mixer.clipAction(this.clip(n)).reset();
        a.timeScale = n === 'idle' ? 1 : 0; // the gaits are driven by the shared phase
        this.start(a);
      }
      loco = { name: 'locomotion', w: 0, target: 1, rate: 0, prevTime: 0 };
    }
    this.fadeBaseTo(loco, fade);
  }

  /**
   * Plays a clip: full body on the base layer (cross-faded), or over it on the upper layer. Resolves when a one-shot ends
   * or something else takes its place (at once for a loop); rejects when the clip is unknown or not loaded.
   */
  async play(name: string, opts: PlayOptions = {}): Promise<void> {
    await this.run(name, opts);
  }

  /** play(), telling how it went: true when a one-shot ran to its end, false when something took its place first. */
  async run(name: string, opts: PlayOptions = {}): Promise<boolean> {
    if (this.disposed) return false;
    const meta = this.lib.meta(name);
    if (!meta) throw new Error(`no clip ${name}`);
    if (opts.layer === 'upper' || meta.mask === 'upper') return this.playOverlay(name, meta, opts);
    const a = this.actionFor(this.clip(name));
    // a full-body one-shot (a standing swing, a hit, a knockdown) owns the arms too: the upper layer (a weapon's guard)
    // steps aside while it plays; whoever needs it back plays it again (WeaponRig does, once the fox stands or walks)
    if (!meta.loop) this.stopUpper(opts.fade ?? 0.18);
    const from = opts.from ?? 0;
    a.reset();
    a.setLoop(meta.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !meta.loop;
    a.timeScale = opts.speed ?? 1;
    a.time = from;
    this.start(a);
    return new Promise((resolve) => {
      this.fadeBaseTo({ name, action: a, loop: meta.loop, w: 0, target: 1, rate: 0, opts, prevTime: from - BEFORE, moved: from, done: meta.loop ? undefined : resolve }, opts.fade ?? 0.18);
      if (meta.loop) resolve(true);
    });
  }

  private get heading() { return this.base.find((e) => e.target > 0); }

  /** Time into a base-layer clip that is playing (null if it is not). */
  timeOf(name: string): number | null {
    const e = this.base.findLast((x) => x.name === name && x.action);
    return e?.action ? e.action.time : null;
  }

  /** Time into an upper-layer clip that is playing (null if it is not). */
  upperTime(name: string): number | null {
    return this.overlays.findLast((o) => o.name === name && o.target > 0)?.time ?? null;
  }

  /** The clip the base layer is heading to ('locomotion' while blending idle, walk and run). */
  get current() { return this.heading?.name ?? null; }

  /** A full-body one-shot (a standing swing, a hit, a get-up) has the body and has not reached its end. */
  get oneShot() { const e = this.heading; return !!e?.action && !e.loop && !e.ended; }

  /** The clip on the upper layer (null when it is empty or fading out). */
  get upper() { return this.overlays.find((o) => o.target > 0)?.name ?? null; }

  // ---- overlays and additives -------------------------------------------------------------------------------------

  /** Interpolants for a clip's tracks; `upperOnly` keeps the bones above the hips (rig.ts UPPER). */
  private samplers(name: string, upperOnly = false): Sampler[] {
    const out: Sampler[] = [];
    for (const t of this.clip(name).tracks) {
      const dot = t.name.lastIndexOf('.');
      const node = t.name.slice(0, dot), prop = t.name.slice(dot + 1);
      const key = canonical(node);
      if (upperOnly && !UPPER.has(key)) continue;
      const obj = this.bones[key] ?? this.fox.getObjectByName(node);
      if (!obj || (prop !== 'quaternion' && prop !== 'position')) continue;
      out.push({ obj, kind: prop === 'quaternion' ? 'q' : 'p', interp: (t as THREE.KeyframeTrack & { createInterpolant(): THREE.Interpolant }).createInterpolant() });
    }
    return out;
  }

  private playOverlay(name: string, meta: ClipMeta, opts: PlayOptions): Promise<boolean> {
    const samplers = this.samplers(name, true), fade = opts.fade ?? 0.15, from = opts.from ?? 0;
    this.stopUpper(fade);
    return new Promise((resolve) => {
      this.overlays.push({ name, meta, samplers, time: from, prevTime: from - BEFORE, speed: opts.speed ?? 1, w: 0, target: 1, rate: rateOf(fade), opts, done: meta.loop ? undefined : resolve });
      if (meta.loop) resolve(true);
    });
  }

  /** Fades the upper layer out. */
  stopUpper(fade = 0.2) {
    for (const o of this.overlays) { o.target = 0; o.rate = rateOf(fade); settle(o, false); }
  }

  /** Sets an additive pose clip's weight (0..1, eased toward over `ease` seconds). */
  additive(name: string, weight: number, ease = 0.12) {
    let o = this.additives.get(name);
    if (!o) {
      const meta = this.lib.meta(name);
      if (!meta?.additive) throw new Error(`${name} is not an additive clip`);
      o = { name, meta, samplers: this.samplers(name), time: meta.duration, speed: 0, w: 0, target: 0, rate: 0, opts: {}, prevTime: 0 };
      this.additives.set(name, o);
    }
    o.target = Number.isFinite(weight) ? THREE.MathUtils.clamp(weight, 0, 1) : 0;
    o.rate = rateOf(ease);
  }

  /** An additive layer's current (eased) weight, 0 when it never played. */
  additiveWeight(name: string) {
    return this.additives.get(name)?.w ?? 0;
  }

  // ---- events, post-steps, look-at -------------------------------------------------------------------------------------

  /**
   * Listens to clip events (impact, grab, release, seated, step_L ...). They are told at the end of the frame, when the
   * pose is final: the fox's hands and a weapon's tips() are where they are drawn. Returns the unsubscribe.
   */
  on(cb: (e: AnimEvent) => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(name: string, meta: ClipMeta | undefined, t0: number, t1: number, loop: boolean) {
    if (!meta?.events?.length || t1 === t0) return;
    for (const ev of meta.events) {
      const hit = t1 >= t0 ? ev.t > t0 && ev.t <= t1 : loop && (ev.t > t0 || ev.t <= t1);
      if (hit) this.passed.push({ name: ev.name, clip: name, time: ev.t });
    }
  }

  private tell() {
    const passed = this.passed;
    this.passed = [];
    for (const e of passed) for (const l of [...this.listeners]) l(e);
  }

  /** Adds a step that runs after the pose is final each frame (lower order runs first). Returns the remover. */
  addPost(step: PostStep, order = 0) {
    const e = { order, step };
    this.post.push(e);
    this.post.sort((a, b) => a.order - b.order);
    return () => { this.post = this.post.filter((p) => p !== e); };
  }

  /** Turns the head toward a world point, as far as a neck goes; null releases it. */
  lookAt(target: THREE.Vector3 | null, weight = 1) {
    const at = target && target.toArray().every(Number.isFinite) ? target : null;
    if (at) this.look.target = at.clone();
    this.look.goal = at ? weight : 0;
  }

  private measureTravel(dt: number, sum: number) {
    this.travel.set(0, 0, 0);
    for (const e of this.base) {
      const meta = this.lib.meta(e.name);
      if (!e.action || e.moved === undefined || !(meta?.curves?.rootX || meta?.curves?.rootZ)) continue;
      const t0 = e.moved, t1 = (e.moved = meta.loop ? t0 + dt * e.action.timeScale : e.action.time);
      // on its way out: its mean weight over the frame (it may have reached nothing partway), so the frame rate is no matter
      const w0 = e.w0 ?? e.w, mean = e.w > 0 || !dt ? (w0 + e.w) / 2 : (w0 * w0) / (2 * e.rate * dt);
      const share = e.target > 0 ? 1 : Math.min(w0, mean) / sum;
      this.travel.x += share * (carried(meta, 'rootX', t1) - carried(meta, 'rootX', t0));
      this.travel.z += share * (carried(meta, 'rootZ', t1) - carried(meta, 'rootZ', t0));
    }
    if (this.aboard) this.travel.set(0, 0, 0); // the bike carries it
  }

  // ---- frame ------------------------------------------------------------------------------------------------------------

  update(dt: number) {
    if (!(dt > 0)) dt = 0;
    // base weights
    for (const e of this.base) { e.w0 = e.w; e.w = THREE.MathUtils.clamp(e.w + Math.sign(e.target - e.w) * e.rate * dt, 0, 1); }
    const sum = this.base.reduce((a, e) => a + e.w, 0) || 1;
    for (const e of this.base) {
      if (e.action) e.action.setEffectiveWeight(e.w / sum);
      else this.driveLocomotion(dt, e.w / sum, e.target > 0);
    }

    // Back to the pose the mixer made last frame: overlays, additives, IK and the tail work on top of it, and the mixer
    // writes a channel only when its value changes (a held pose, a channel no clip tracks such as most clips' pelvis
    // position), so without this their work would pile up frame after frame.
    for (const [b, q] of this.mixed) b.quaternion.copy(q);
    this.bones.Pelvis.position.copy(this.mixedPelvis);
    // three.js writes a channel only when its blend differs from the one it made last frame. The overlays, additives and
    // post steps change the bones in between (and the restore above puts back last frame's mixer pose), so a channel that
    // holds still while a new clip takes over (curled fingers into a swing) would never be written. Clearing the mixer's
    // last blend makes it write every bound channel every frame. (Private API: PropertyMixer's buffer holds the incoming
    // value, then two blend slots, used in turn as the mixer's _accuIndex flips, which apply() compares, then the
    // original state. The slot in use now is last frame's: cleared. This frame's was cleared the frame before, and a
    // channel that no weighted clip drives is mixed from it, so it starts at the original state.)
    const mixer = this.mixer as unknown as { _accuIndex: number; _bindings: { buffer: Float64Array | number[]; valueSize: number }[] };
    for (const { buffer, valueSize: n } of mixer._bindings) {
      const last = (mixer._accuIndex + 1) * n, next = ((mixer._accuIndex ^ 1) + 1) * n;
      for (let i = 0; i < n; i++) { buffer[last + i] = NaN; buffer[next + i] = buffer[3 * n + i]; }
    }
    this.mixer.update(dt);
    for (const [b, q] of this.mixed) q.copy(b.quaternion);
    this.mixedPelvis.copy(this.bones.Pelvis.position);
    this.measureTravel(dt, sum);

    // faded out: stopped only now, so the last thing it did to the pose was nothing
    for (const e of this.base) {
      if (e.target > 0 || e.w > 0) continue;
      if (e.action) e.action.stop();
      else for (const n of LOCO) { const c = this.lib.get(n, this.gender); if (c) this.mixer.existingAction(c)?.stop(); }
    }
    this.base = this.base.filter((e) => e.target > 0 || e.w > 0);

    // base events and one-shot ends (a clip on its way out says nothing more)
    for (const e of [...this.base]) {
      if (!e.action || e.target === 0) continue;
      const t = e.action.time;
      this.emit(e.name, this.lib.meta(e.name), e.prevTime, t, !!e.loop);
      e.prevTime = t;
      if (!e.loop && !e.ended && t >= e.action.getClip().duration - 1e-4) {
        e.ended = true;
        settle(e, true);
        if (e.opts?.next) this.run(e.opts.next).catch(() => this.toLocomotion());
        else if (!e.opts?.hold) this.toLocomotion();
      }
    }
    if (!this.base.length && !this.overlays.length && !this.additives.size) { this.tell(); return; } // nothing posed yet: leave the rest pose alone

    // upper overlays
    for (const o of [...this.overlays]) {
      o.w = THREE.MathUtils.clamp(o.w + Math.sign(o.target - o.w) * o.rate * dt, 0, 1);
      o.time += dt * o.speed;
      const over = !o.meta.loop && o.time >= o.meta.duration;
      if (o.meta.loop) o.time %= o.meta.duration;
      else if (over) o.time = o.meta.duration;
      if (o.target > 0) this.emit(o.name, o.meta, o.prevTime, o.time, o.meta.loop);
      o.prevTime = o.time;
      if (over && o.done) {
        settle(o, true);
        if (o.opts.next) this.run(o.opts.next, { layer: 'upper' }).catch(() => this.stopUpper());
        else if (!o.opts.hold) { o.target = 0; o.rate = rateOf(0.2); }
      }
      if (o.w <= 0) continue;
      for (const s of o.samplers) {
        const r = s.interp.evaluate(o.time);
        if (s.kind === 'q') s.obj.quaternion.slerp(_q.fromArray(r as unknown as number[]), o.w);
        else s.obj.position.lerp(_v.fromArray(r as unknown as number[]), o.w);
      }
    }
    this.overlays = this.overlays.filter((o) => o.target > 0 || o.w > 0);

    // additives: local delta, weighted
    for (const o of this.additives.values()) {
      o.w += THREE.MathUtils.clamp(o.target - o.w, -o.rate * dt, o.rate * dt);
      if (o.w <= 1e-4) continue;
      for (const s of o.samplers) {
        const r = s.interp.evaluate(o.time) as unknown as number[];
        if (s.kind === 'q') s.obj.quaternion.multiply(_q2.copy(_qi).slerp(_q.fromArray(r), o.w));
        else s.obj.position.addScaledVector(_v.fromArray(r), o.w);
      }
    }

    this.fox.updateMatrixWorld(true);
    for (const p of this.post) p.step(dt);
    this.tail.update(dt);
    this.applyLook(dt);
    this.tell();
  }

  private driveLocomotion(dt: number, w: number, heard: boolean) {
    // idle -> walk -> jog -> run by speed (jog when the library has it). Each gait's weight is piecewise linear in
    // speed; one phase drives them all, each clip shifted so its left step lands on the same phase (step_L events), and
    // the phase advances by ground covered over the blended stride.
    const get = (n: string) => { const c = this.lib.get(n, this.gender); return c ? { n, a: this.mixer.clipAction(c), m: this.lib.meta(n)! } : null; };
    const idle = get('idle')!;
    const gaits = (['walk', 'jog', 'run'] as const).map(get).filter((g): g is NonNullable<typeof g> => !!g);
    const v = gaits.map((g, i) => g.m.speed ?? [1.3, 2.6, 3.6][i]);
    const s = this.speed;
    const wt = gaits.map(() => 0);
    let wi = 0;
    if (s <= v[0]) { wt[0] = s / v[0]; wi = 1 - wt[0]; }
    else if (s >= v[v.length - 1]) wt[v.length - 1] = 1;
    else for (let i = 0; i < v.length - 1; i++) if (s <= v[i + 1]) { const u = (s - v[i]) / (v[i + 1] - v[i]); wt[i] = 1 - u; wt[i + 1] = u; break; }
    const stride = gaits.reduce((a, g, i) => a + wt[i] * v[i] * g.m.duration, 0) / Math.max(1e-6, wt.reduce((a, b) => a + b, 0)) || v[0] * gaits[0].m.duration;
    const rate = s > 0 ? Math.max(s, 0.35 * v[0]) / stride : 0;
    const p0 = this.phase;
    this.phase = (this.phase + dt * rate) % 1;
    const stepL = (g: (typeof gaits)[number]) => (g.m.events?.find((e) => e.name === 'step_L')?.t ?? 0) / g.m.duration;
    const ref = stepL(gaits[0]);
    let lead = 0;
    gaits.forEach((g, i) => {
      const off = stepL(g) - ref;
      const at = (ph: number) => (((ph + off) % 1) + 1) % 1 * g.m.duration;
      g.a.time = at(this.phase);
      g.a.setEffectiveWeight(wt[i] * w);
      if (wt[i] > wt[lead]) lead = i;
    });
    if (s > 0 && heard) { const g = gaits[lead], off = stepL(g) - ref; this.emit(g.n, g.m, ((((p0 + off) % 1) + 1) % 1) * g.m.duration, g.a.time, true); }
    idle.a.setEffectiveWeight(wi * w);
  }

  private applyLook(dt: number) {
    const L = this.look, fresh = L.w <= 1e-3;
    L.w += THREE.MathUtils.clamp(L.goal - L.w, -dt * 4, dt * 4);
    if (L.w <= 1e-3 || !L.target) return;
    const head = this.bones.Head, q = this.fox.getWorldQuaternion(new THREE.Quaternion()), back = q.clone().invert();
    const to = L.target.clone().sub(head.getWorldPosition(_v)).applyQuaternion(back).normalize();
    const clamp = (rad: number, deg: number) => THREE.MathUtils.clamp(rad, -deg * THREE.MathUtils.DEG2RAD, deg * THREE.MathUtils.DEG2RAD);
    const yaw = clamp(Math.atan2(to.x, to.z), LOOK_YAW), pitch = clamp(-Math.asin(THREE.MathUtils.clamp(to.y, -1, 1)), LOOK_PITCH);
    // eased, so the head swings round when a target passes behind the fox from one shoulder to the other
    const k = fresh ? 1 : 1 - Math.exp(-dt * 12);
    L.yaw += (yaw - L.yaw) * k;
    L.pitch += (pitch - L.pitch) * k;
    const turn = q.multiply(_q.setFromEuler(new THREE.Euler(L.pitch, L.yaw, 0, 'YXZ'))).multiply(back);
    // The head alone. The clavicles hang off the neck on this rig, and this runs after the hands are on a bike's grips or a
    // weapon's shaft: turning the neck would pull them off.
    rotateWorld(head, _q2.copy(_qi).slerp(turn, L.w));
  }

  /** Stops everything and frees the mixer's cached actions. Whatever waits on a clip is told it was cut off. */
  dispose() {
    this.disposed = true;
    this.travel.set(0, 0, 0);
    for (const e of [...this.base, ...this.overlays]) settle(e, false);
    this.base = [];
    this.overlays = [];
    this.additives.clear();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.fox);
    this.listeners.clear();
    this.post = [];
  }
}
