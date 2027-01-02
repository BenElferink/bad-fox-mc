// A fox's back weapon in its hands. Every back trait is skinned rigidly to Spine2 (it rides on the back); drawing it
// hides that mesh and shows rigid copies in the hand(s), placed so the weapon's handle sits in the palm and its edge
// faces the knuckles. Holstering puts the back mesh back. Two-handed classes hold the shaft with the left hand too
// (IK every frame, so it stays on the shaft however the swing bends the arms); dual blades split the one back mesh in
// two, one per hand. The weapon data (handle, tip, edge per blade) is measured by tools/anim from the trait library.
import * as THREE from 'three';
import type { FoxAnimator } from './animator';
import type { Blade, WeaponMeta } from './library';
import { classClips, SUPPORT_HOLD, TWO_HANDED, type WeaponClass } from './clips';
import { gripFrame, limbs, placeHand, type GripFrame } from './ik';
import { pieces, piecesNearA } from './split';

/** The weapon class of a back trait value, or unarmed (no back trait, wings). tools/anim/src/weapons.json is the source. */
export const CLASS_OF_BACK: Record<string, WeaponClass> = {
  'Baseball Bat': 'bat', 'Nail Bat': 'bat', 'Hockey Stick': 'bat',
  Machete: 'blade',
  'Big Sword': 'heavy',
  'Samurai Swords': 'dual', Lightsabers: 'dual',
  Trident: 'polearm', Scythe: 'polearm', 'Blue Flag': 'polearm', 'White Flag': 'polearm',
  Rifle: 'rifle',
  'Angel Wings': 'unarmed', 'Devil Wings': 'unarmed', Gara: 'unarmed',
};

/** a frame (origin, x axis, y axis) as a matrix */
function frameMatrix(o: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3) {
  const X = x.clone().normalize();
  const Y = y.clone().sub(X.clone().multiplyScalar(y.dot(X))).normalize();
  const Z = new THREE.Vector3().crossVectors(X, Y);
  return new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(o);
}

/**
 * A pair's two halves, by the back mesh they are cut from (the composer shares it between foxes) and the hand. Kept and
 * never disposed: cutting takes a moment, and a half shares its vertex buffers with the back mesh other foxes still draw.
 */
const halves = new WeakMap<THREE.BufferGeometry, Partial<Record<'L' | 'R', THREE.BufferGeometry>>>();
function halfOf(geo: THREE.BufferGeometry, own: Blade, other: Blade, toSpine2: THREE.Matrix4) {
  let h = halves.get(geo);
  if (!h) halves.set(geo, (h = {}));
  return (h[own.hand] ??= splitGeometry(geo, own, other, toSpine2));
}

interface Held { blade: Blade; mesh: THREE.Mesh; hand: THREE.Bone }

/**
 * Where a held blade sits on its hand: the matrix from the weapon's Spine2-space measurements (handle, tip, edge) to the
 * hand bone's space, handle in the palm, the tip along the fist axis, the edge toward the knuckles. A weapon point p
 * (Spine2 space) is at hand.matrixWorld x heldMatrix x p in the world.
 */
export function heldMatrix(frame: GripFrame, blade: Blade): THREE.Matrix4 {
  const W = frameMatrix(new THREE.Vector3(...blade.handle), new THREE.Vector3(...blade.tip).sub(new THREE.Vector3(...blade.handle)), new THREE.Vector3(...blade.edge));
  const H = frameMatrix(frame.palm, frame.axis, frame.knuckle);
  return H.multiply(W.invert());
}

/** How much the support hand holds the shaft (0..1), given the times of the upper body's draw or holster clip if one plays. */
export function supportWeight(cls: WeaponClass, draw: number | null, holster: number | null): number {
  const h = SUPPORT_HOLD[cls];
  if (!h) return 1;
  if (draw !== null) return THREE.MathUtils.smoothstep(draw, h.draw[0], h.draw[1]);
  if (holster !== null) return 1 - THREE.MathUtils.smoothstep(holster, h.holster[0], h.holster[1]);
  return 1;
}

/**
 * The support hand on a two-handed weapon's shaft: `support` (world units) up the shaft from the held blade's handle,
 * holding it the same way (or knuckles per the class), the elbow out to the left and down. `restChest`: Spine2's rest
 * rotation in fox space; the class's knuckle direction turns with the chest from there, as in the clips (keyed.ts grips).
 * Returns the palm's miss.
 */
export function placeSupport(bones: Record<string, THREE.Bone>, grip: GripFrame, restChest: THREE.Quaternion, handle: THREE.Vector3, tip: THREE.Vector3, edge: THREE.Vector3, support: number, cls: WeaponClass, fox: THREE.Object3D, weight = 1): number {
  const two = TWO_HANDED[cls];
  if (!two) return 0;
  const dir = tip.clone().sub(handle).normalize();
  const at = handle.clone().addScaledVector(dir, support);
  const knuckle = two.knuckle ? new THREE.Vector3(...two.knuckle).applyQuaternion(bones.Spine2.getWorldQuaternion(new THREE.Quaternion()).multiply(restChest.clone().invert())) : edge;
  const arm = limbs(bones, 'L').arm;
  const pole = arm.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0.5, -0.6, 0).transformDirection(fox.matrixWorld));
  return placeHand(arm, grip, at, dir, knuckle, pole, weight);
}

/** seconds the support hand takes to close on the shaft, or to let go of it when something else moves the arms */
const HOLD_TAU = 0.05;

/**
 * Draws, holds, swings and puts back one fox's weapon. Anything may cut in (a hit, a knockdown, a hop on a bike, another
 * call): each call's promise still resolves, `drawn` says where the weapon really is, and the guard comes back by itself
 * once the fox stands or walks again.
 */
export class WeaponRig {
  readonly cls: WeaponClass;
  /** the weapon is in the hands (bare hands: the fists are up) */
  drawn = false;
  private back: THREE.SkinnedMesh | null = null;
  private held: Held[] = [];
  private grip: { L: GripFrame; R: GripFrame };
  private removePost: () => void;
  private off: () => void;
  private reach: { t0: number; t1: number } | null = null;
  /** the latest draw, holster or attack: an older one that wakes up after it does nothing more */
  private op = 0;
  /** one of them is running: it looks after the guard */
  private busy = false;
  private drawing: Promise<void> | null = null;
  /** how firmly the support hand holds the shaft, 0..1 */
  private hold = 0;

  readonly anim: FoxAnimator;
  readonly meta: WeaponMeta | null;

  constructor(anim: FoxAnimator, meta: WeaponMeta | null) {
    this.anim = anim;
    this.meta = meta;
    this.cls = meta?.class ?? 'unarmed';
    this.grip = { L: gripFrame(anim.bones, 'L', anim.rest), R: gripFrame(anim.bones, 'R', anim.rest) };
    // three.js sanitises node names ('M_Gara.001' loads as 'M_Gara001'): compare without spaces, '_' and reserved characters
    const norm = (n: string) => n.replace(/[\s_.:/[\]]/g, '');
    if (meta) anim.fox.traverse((o) => { if (!this.back && (o as THREE.SkinnedMesh).isSkinnedMesh && norm(o.name).startsWith(norm(meta.mesh))) this.back = o as THREE.SkinnedMesh; });
    this.removePost = anim.addPost((dt) => this.step(dt), 20);
    this.off = anim.on((e) => {
      if (e.clip === `${this.cls}_draw` && e.name === 'grab') { this.toHands(); this.drawn = true; }
      if (e.clip === `${this.cls}_holster` && e.name === 'release') { this.toBack(); this.drawn = false; }
      // the hands take the bars: a weapon still out goes onto the back
      if (e.clip === 'hop_on' && e.name === 'grab') this.stow();
    });
  }

  get clips() { return classClips(this.cls); }
  get set() { return this.cls === 'unarmed' ? 'core' : `weapon_${this.cls}`; }

  /** Draws the weapon (or raises the fists), then holds the guard on the upper body. Does nothing on a bike. */
  draw(): Promise<void> {
    if (this.drawing) return this.drawing;
    const p: Promise<void> = this.take().finally(() => { if (this.drawing === p) this.drawing = null; });
    return (this.drawing = p);
  }

  private async take() {
    const op = ++this.op;
    this.busy = false; // what it takes over from no longer looks after the guard
    await this.anim.ready(['core', this.set]);
    if (op !== this.op || this.anim.aboard) return;
    this.busy = true;
    if (this.cls !== 'unarmed' && !this.drawn) {
      const c = this.anim.lib.meta(`${this.cls}_draw`);
      const grab = c?.events?.find((e) => e.name === 'grab')?.t ?? 0.3;
      this.reach = { t0: grab * 0.4, t1: grab };
      const ended = await this.anim.run(`${this.cls}_draw`, { layer: 'upper', fade: 0.12 });
      if (op !== this.op) return;
      this.reach = null;
      if (!ended) { this.busy = false; return; } // broken off: before the grab it is still on the back, after it in hand
      this.toHands();
    }
    this.drawn = true;
    this.busy = false;
    // (over a swing or a hit it would take the arms: step() raises it after)
    const up = this.anim.upper, swing = up === this.clips.light || up === this.clips.heavy;
    if (!this.anim.oneShot && !swing) this.guard(0.2);
  }

  /** Puts the weapon back (or drops the guard). */
  async holster() {
    const op = ++this.op;
    this.drawing = null;
    this.reach = null;
    this.busy = true;
    if (this.cls !== 'unarmed' && this.drawn) {
      const ended = await this.anim.run(`${this.cls}_holster`, { layer: 'upper', fade: 0.15 });
      if (op !== this.op) return;
      if (!ended && this.drawn) { this.busy = false; return; } // broken off before it was back: still in hand
      this.toBack();
    }
    this.drawn = false;
    this.busy = false;
    this.anim.stopUpper(0.25);
  }

  /**
   * Attacks. Full body when standing (the swing steps and turns the hips), upper body while moving. Resolves when the
   * swing is over; the animator's 'impact' event fires on the hit frame (tips() gives the weapon's points then).
   */
  async attack(kind: 'light' | 'heavy', opts: { moving?: boolean } = {}) {
    if (!this.drawn || this.drawing) await this.draw();
    if (!this.drawn || this.anim.aboard) return;
    const op = ++this.op, name = this.clips[kind];
    this.busy = true;
    const ended = await this.anim.run(name, opts.moving ? { layer: 'upper', fade: 0.06 } : { fade: 0.08 });
    if (op !== this.op) return;
    this.busy = false;
    // a standing swing ends on the guard, so the guard comes back at once (no dip while the base fades to locomotion)
    if (ended && this.drawn) this.guard(opts.moving ? 0.2 : 0);
  }

  private guard(fade: number) {
    this.anim.play(this.clips.idle, { layer: 'upper', fade }).catch(() => {});
  }

  /** The weapon straight onto the back (or the fists down), dropping whatever was running. */
  private stow() {
    this.op++;
    this.busy = false;
    this.drawing = null;
    this.reach = null;
    this.toBack();
    this.drawn = false;
    if (this.mine(this.anim.upper)) this.anim.stopUpper(0.15);
  }

  private mine(clip: string | null) { return !!clip?.startsWith(`${this.cls}_`); }

  /** World positions of each held blade's handle and tip (for hit tests and trails). Empty when holstered. */
  tips(): { handle: THREE.Vector3; tip: THREE.Vector3 }[] {
    return this.held.map(({ blade, mesh }) => ({
      handle: this.backPoint(blade.handle, mesh), tip: this.backPoint(blade.tip, mesh),
    }));
  }

  dispose() {
    this.stow();
    this.removePost();
    this.off();
  }

  // ---- moving the mesh --------------------------------------------------------------------------------------------------

  /** a point of the weapon (Spine2 space, where the measurements live) in world space, through a held copy */
  private backPoint(p: [number, number, number], mesh: THREE.Mesh) {
    // held copies carry `fromBack`: Spine2-space -> mesh-local
    const m = mesh.userData.fromBack as THREE.Matrix4;
    return mesh.localToWorld(new THREE.Vector3(...p).applyMatrix4(m));
  }

  private toHands() {
    if (!this.back || !this.meta || this.held.length) return;
    const back = this.back;
    const spine2 = this.anim.bones.Spine2;
    const bi = back.skeleton.bones.indexOf(spine2);
    // geometry -> Spine2 space: the bone's inverse bind matrix after the mesh's bind matrix (single bone, weight 1)
    const toSpine2 = (bi >= 0 ? back.skeleton.boneInverses[bi].clone() : new THREE.Matrix4()).multiply(back.bindMatrix);
    for (const blade of this.meta.blades) {
      const hand = this.anim.bones[`${blade.hand} Hand`];
      const g = this.grip[blade.hand];
      // weapon frame (Spine2 space): handle, toward the tip, edge; hand frame (hand space): palm, fist axis, knuckles
      const local = heldMatrix(g, blade).multiply(toSpine2);
      const other = this.meta.blades.find((o) => o !== blade);
      const geo = other ? halfOf(back.geometry, blade, other, toSpine2) : back.geometry;
      const mesh = new THREE.Mesh(geo, back.material);
      mesh.name = `${this.meta.mesh} (${blade.hand} hand)`;
      mesh.castShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(local);
      mesh.userData.fromBack = toSpine2.clone().invert();
      hand.add(mesh);
      this.held.push({ blade, mesh, hand });
    }
    back.visible = false;
    this.hold = 0;
  }

  private toBack() {
    for (const h of this.held) h.mesh.removeFromParent();
    this.held = [];
    if (this.back) this.back.visible = true;
  }

  // ---- per frame: reach for the handle on the back, hold the shaft with the support hand ------------------------------

  private step(dt: number) {
    const b = this.anim.bones;
    // on a bike with the weapon out, however it got there: onto the back (the hop on does it at its 'grab')
    if (this.drawn && this.anim.aboard && this.anim.current !== 'hop_on') this.stow();
    // the guard is back up once whatever took the body (a hit, a get-up) has handed it back to locomotion
    if (this.drawn && !this.busy && !this.anim.upper && this.anim.current === 'locomotion') this.guard(0.2);
    if (this.reach && this.back && this.meta) {
      const t = this.anim.upperTime(`${this.cls}_draw`);
      if (t !== null && t <= this.reach.t1) {
        const w = THREE.MathUtils.smoothstep(t, this.reach.t0, this.reach.t1);
        const spine2 = b.Spine2;
        for (const blade of this.meta.blades) {
          const handle = spine2.localToWorld(new THREE.Vector3(...blade.handle));
          const tip = spine2.localToWorld(new THREE.Vector3(...blade.tip));
          const edge = new THREE.Vector3(...blade.edge).transformDirection(spine2.matrixWorld);
          const arm = limbs(b, blade.hand).arm;
          const pole = arm.root.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(blade.hand === 'L' ? 0.4 : -0.4, -0.2, -0.3).transformDirection(this.anim.fox.matrixWorld));
          placeHand(arm, this.grip[blade.hand], handle, tip.sub(handle), edge, pole, w);
        }
      }
    }
    if (TWO_HANDED[this.cls] && this.held.length && this.meta?.support) {
      const { blade, mesh } = this.held[0];
      const handle = this.backPoint(blade.handle, mesh), tip = this.backPoint(blade.tip, mesh);
      const edge = this.backPoint([blade.handle[0] + blade.edge[0], blade.handle[1] + blade.edge[1], blade.handle[2] + blade.edge[2]], mesh).sub(handle);
      // only the class's own clips hold the weapon in front with both hands: in a hit, a fall or a get-up the right hand
      // keeps it and the left goes with the clip
      const ours = this.mine(this.anim.upper) || this.mine(this.anim.current);
      this.hold += ((ours ? 1 : 0) - this.hold) * (1 - Math.exp(-dt / HOLD_TAU));
      const w = this.hold * supportWeight(this.cls, this.anim.upperTime(`${this.cls}_draw`), this.anim.upperTime(`${this.cls}_holster`));
      placeSupport(b, this.grip.L, this.anim.restChest, handle, tip, edge, this.meta.support * b.Spine2.getWorldScale(new THREE.Vector3()).x, this.cls, this.anim.fox, w);
    }
  }
}

/** The triangles of one weapon of a pair that shares a mesh: the pieces nearer its line than the other's (./split.ts). */
export function splitGeometry(geo: THREE.BufferGeometry, own: Blade, other: Blade, toSpine2: THREE.Matrix4) {
  const pos = geo.getAttribute('position');
  const idx = geo.getIndex();
  const index = idx ? Array.from({ length: idx.count }, (_, i) => idx.getX(i)) : Array.from({ length: pos.count }, (_, i) => i);
  const raw = new Float32Array(pos.count * 3);
  const pts: number[][] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    raw.set([v.x, v.y, v.z], 3 * i);
    pts.push(v.applyMatrix4(toSpine2).toArray());
  }
  const piece = pieces(raw, index);
  const line = (b: Blade) => ({ at: b.handle, dir: b.tip.map((t, k) => t - b.handle[k]) });
  const mine = piecesNearA(pts, piece, line(own), line(other));
  const keep: number[] = [];
  for (let t = 0; t + 2 < index.length; t += 3) if (mine.get(piece[index[t]])) keep.push(index[t], index[t + 1], index[t + 2]);
  const out = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geo.attributes)) out.setAttribute(k, a);
  out.setIndex(keep);
  return out;
}
