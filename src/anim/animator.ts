// One fox's animation: a base layer on a three.js AnimationMixer (locomotion blend or one full-body clip at a time,
// cross-faded), an upper-body overlay (a swing over walk or run), additive layers (ride lean, tuck, brace), then
// post-steps that need the final pose: ride IK, the weapon's support hand, the tail's follow-through, head look-at.
//
// Every full-body clip carries all 66 bones, so the mixer rewrites the whole pose each frame and the post-steps never
// accumulate. Overlays and additives are sampled by hand (three.js blends equal-weight actions as an average, not an
// override).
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
  /** keep a one-shot's last frame instead of returning to locomotion when it ends */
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
  w: number; target: number; rate: number; done?: () => void;
}
interface BaseEntry {
  name: string; w: number; target: number; rate: number;
  action?: THREE.AnimationAction; loco?: boolean; done?: () => void; opts?: PlayOptions; prevTime: number;
}

const LOCO = ['idle', 'walk', 'jog', 'run'] as const;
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
  private base: BaseEntry[] = [];
  private overlays: Overlay[] = [];
  private additives = new Map<string, Overlay>();
  private post: { order: number; step: PostStep }[] = [];
  private listeners = new Set<(e: AnimEvent) => void>();
  private speed = 0;
  private phase = 0;
  private look: { target: THREE.Vector3 | null; w: number; goal: number } = { target: null, w: 0, goal: 0 };

  readonly lib: AnimLibrary;
  /** the pose as the mixer left it last frame (every bone's rotation, the pelvis' position), put back before the next */
  private readonly mixed: [THREE.Bone, THREE.Quaternion][];
  private readonly mixedPelvis: THREE.Vector3;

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
    this.mixed = Object.values(this.bones).map((b) => [b, b.quaternion.clone()]);
    this.mixedPelvis = this.bones.Pelvis.position.clone();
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
    // replaying a clip restarts its action: drop the old entry instead of fading the same action out
    if (entry.action) this.base = this.base.filter((e) => e.action !== entry.action);
    for (const e of this.base) { e.target = 0; e.rate = 1 / Math.max(fade, 1e-3); }
    entry.target = 1;
    entry.rate = 1 / Math.max(fade, 1e-3);
    this.base.push(entry);
  }

  /** Idle, walk, jog and run blended by ground speed (metres per second), phase-locked so feet never skip. */
  locomote(speed: number, fade = 0.25) {
    this.speed = Math.max(0, speed);
    const cur = this.base.find((e) => e.target > 0);
    if (cur?.loco) return;
    for (const n of LOCO) {
      if (n === 'jog' && !this.lib.get(n, this.gender)) continue; // optional (the live library has none)
      const a = this.mixer.clipAction(this.clip(n));
      if (!a.isRunning()) { a.reset().play(); a.setEffectiveWeight(0); }
      a.timeScale = n === 'idle' ? 1 : 0; // the gaits are driven by the shared phase
    }
    this.fadeBaseTo({ name: 'locomotion', w: 0, target: 1, rate: 0, loco: true, prevTime: 0 }, fade);
  }

  /** Plays a clip: full body on the base layer (cross-faded), or over it on the upper layer. Resolves when a one-shot ends. */
  play(name: string, opts: PlayOptions = {}): Promise<void> {
    const meta = this.lib.meta(name);
    if (!meta) return Promise.reject(new Error(`no clip ${name}`));
    if (opts.layer === 'upper' || meta.mask === 'upper') return this.playOverlay(name, meta, opts);
    // a full-body one-shot (a standing swing, a hit, a knockdown) owns the arms too: the upper layer (a weapon's guard)
    // steps aside while it plays; whoever needs it back plays it again (WeaponRig does after a swing)
    if (!meta.loop) this.stopUpper(opts.fade ?? 0.18);
    const clip = this.clip(name);
    const a = this.mixer.clipAction(clip);
    a.reset();
    a.setLoop(meta.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = !meta.loop;
    a.timeScale = opts.speed ?? 1;
    a.time = opts.from ?? 0;
    a.setEffectiveWeight(0);
    a.play();
    return new Promise((resolve) => {
      this.fadeBaseTo({ name, action: a, w: 0, target: 1, rate: 0, opts, prevTime: a.time, done: meta.loop ? undefined : resolve }, opts.fade ?? 0.18);
      if (meta.loop) resolve();
    });
  }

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
  get current() { return this.base.findLast((e) => e.target > 0)?.name ?? null; }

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

  private playOverlay(name: string, meta: ClipMeta, opts: PlayOptions): Promise<void> {
    for (const o of this.overlays) { o.target = 0; o.rate = 1 / Math.max(opts.fade ?? 0.15, 1e-3); }
    return new Promise((resolve) => {
      this.overlays.push({ name, meta, samplers: this.samplers(name, true), time: opts.from ?? 0, speed: opts.speed ?? 1, w: 0, target: 1, rate: 1 / Math.max(opts.fade ?? 0.15, 1e-3), done: meta.loop ? undefined : resolve });
      if (meta.loop) resolve();
    });
  }

  /** Fades the upper layer out. */
  stopUpper(fade = 0.2) {
    for (const o of this.overlays) { o.target = 0; o.rate = 1 / Math.max(fade, 1e-3); }
  }

  /** Sets an additive pose clip's weight (0..1, eased toward over `ease` seconds). */
  additive(name: string, weight: number, ease = 0.12) {
    let o = this.additives.get(name);
    if (!o) {
      const meta = this.lib.meta(name);
      if (!meta?.additive) throw new Error(`${name} is not an additive clip`);
      o = { name, meta, samplers: this.samplers(name), time: meta.duration, speed: 0, w: 0, target: 0, rate: 0 };
      this.additives.set(name, o);
    }
    o.target = THREE.MathUtils.clamp(weight, 0, 1);
    o.rate = 1 / Math.max(ease, 1e-3);
  }

  /** An additive layer's current (eased) weight, 0 when it never played. */
  additiveWeight(name: string) {
    return this.additives.get(name)?.w ?? 0;
  }

  // ---- events, post-steps, look-at -------------------------------------------------------------------------------------

  /** Listens to clip events (impact, grab, release, seated, step_L ...). Returns the unsubscribe. */
  on(cb: (e: AnimEvent) => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(name: string, meta: ClipMeta | undefined, t0: number, t1: number, loop: boolean) {
    if (!meta?.events?.length || t1 === t0) return;
    for (const ev of meta.events) {
      const hit = t1 >= t0 ? ev.t > t0 && ev.t <= t1 : loop && (ev.t > t0 || ev.t <= t1);
      if (hit) for (const l of this.listeners) l({ name: ev.name, clip: name, time: ev.t });
    }
  }

  /** Adds a step that runs after the pose is final each frame (lower order runs first). Returns the remover. */
  addPost(step: PostStep, order = 0) {
    const e = { order, step };
    this.post.push(e);
    this.post.sort((a, b) => a.order - b.order);
    return () => { this.post = this.post.filter((p) => p !== e); };
  }

  /** Turns the head (and some of the neck) toward a world point; null releases it. */
  lookAt(target: THREE.Vector3 | null, weight = 1) {
    if (target) this.look.target = target.clone();
    this.look.goal = target ? weight : 0;
  }

  // ---- frame ------------------------------------------------------------------------------------------------------------

  update(dt: number) {
    // base weights
    for (const e of this.base) e.w = THREE.MathUtils.clamp(e.w + Math.sign(e.target - e.w) * e.rate * dt, 0, 1);
    const loco = this.base.find((e) => e.loco);
    if (loco) this.driveLocomotion(dt, loco.w);
    for (const e of this.base) {
      if (!e.action) continue;
      e.action.setEffectiveWeight(e.w);
      if (e.w === 0 && e.target === 0) e.action.stop();
    }
    this.base = this.base.filter((e) => e.target > 0 || e.w > 0);
    if (loco && !this.base.includes(loco)) {
      for (const n of LOCO) { const c = this.lib.get(n, this.gender); if (c) this.mixer.existingAction(c)?.stop(); }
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
    // value, then two blend slots, used in turn as the mixer's _accuIndex flips, which apply() compares; the one in use
    // now is last frame's. Only that slot is cleared: this frame's slot may still be mixed toward the original state.)
    const mixer = this.mixer as unknown as { _accuIndex: number; _bindings: { buffer: Float64Array | number[]; valueSize: number }[] };
    for (const pm of mixer._bindings) {
      const n = pm.valueSize, last = (mixer._accuIndex + 1) * n;
      for (let i = last; i < last + n; i++) pm.buffer[i] = NaN;
    }
    this.mixer.update(dt);
    for (const [b, q] of this.mixed) q.copy(b.quaternion);
    this.mixedPelvis.copy(this.bones.Pelvis.position);

    // base events and one-shot ends
    for (const e of this.base) {
      if (!e.action) continue;
      const meta = this.lib.meta(e.name);
      const t = e.action.time;
      this.emit(e.name, meta, e.prevTime, t, !!meta?.loop);
      e.prevTime = t;
      if (e.done && e.target > 0 && !meta?.loop && t >= e.action.getClip().duration - 1e-4) {
        const done = e.done;
        e.done = undefined;
        if (e.opts?.next) void this.play(e.opts.next);
        else if (!e.opts?.hold) this.locomote(this.speed);
        done();
      }
    }
    if (!this.base.length) return; // nothing posed yet: leave the rest pose alone

    // upper overlays
    for (const o of this.overlays) {
      o.w = THREE.MathUtils.clamp(o.w + Math.sign(o.target - o.w) * o.rate * dt, 0, 1);
      const t0 = o.time;
      o.time += dt * o.speed;
      if (o.meta.loop) o.time %= o.meta.duration;
      else if (o.time >= o.meta.duration) {
        o.time = o.meta.duration;
        if (o.done) { const d = o.done; o.done = undefined; o.target = 0; o.rate = 1 / 0.2; d(); }
      }
      this.emit(o.name, o.meta, t0, o.time, o.meta.loop);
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
  }

  private driveLocomotion(dt: number, w: number) {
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
    if (s > 0) { const g = gaits[lead], off = stepL(g) - ref; this.emit(g.n, g.m, ((((p0 + off) % 1) + 1) % 1) * g.m.duration, g.a.time, true); }
    idle.a.setEffectiveWeight(wi * w);
  }

  private applyLook(dt: number) {
    const L = this.look;
    L.w += THREE.MathUtils.clamp(L.goal - L.w, -dt * 4, dt * 4);
    if (L.w <= 1e-3 || !L.target) return;
    const head = this.bones.Head, neck = this.bones.Neck;
    const from = head.getWorldPosition(new THREE.Vector3());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(this.fox.getWorldQuaternion(_q));
    const want = L.target.clone().sub(from).normalize();
    // limit how far the head turns from the body's forward
    const ang = fwd.angleTo(want), max = THREE.MathUtils.degToRad(75);
    if (ang > max) want.copy(fwd).lerp(want, max / ang).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(fwd, want);
    rotateWorld(neck, _q.copy(_qi).slerp(turn, 0.35 * L.w));
    rotateWorld(head, _q.copy(_qi).slerp(turn, 0.65 * L.w));
  }

  /** Stops everything and frees the mixer's cached actions. */
  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.fox);
    this.listeners.clear();
    this.post = [];
  }
}
