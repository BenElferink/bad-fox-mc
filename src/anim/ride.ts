// A fox on a bike: hop on, ride, hop off, bail. The bike's rig (data/traits/manifest.json bikes[id].rig) gives the
// seat, the rider's left grip and peg (the right side mirrors them) and the steer pivot node.
//
// Every frame, after the ride clips have posed the spine and head:
//  1. the pelvis sits on the seat (slid along it at mount so the legs reach the pegs);
//  2. the chest leans (Spine1, Spine2: the legs hang off Spine on this rig) until the shoulders are a comfortable reach from the grips (per seat style), so tall bars,
//     low clip-ons, the tuck and the brace all reach;
//  3. each palm goes onto its grip, fist around the bar, through the steer node so the hands turn with the bars;
//  4. the ball of each foot goes onto its peg (a bicycle: onto its pedal, going round);
//  5. a hand still out of reach lifts its shoulder.
// The miss after all that is measured every frame (`miss`), and tools/anim's check fails above 1 cm on every bike.
// Earlier mounts (tools/traits/preview/ride.js) put the wrist, not the palm, near the grip and solved once with a fixed
// lean, so hands floated behind the bars on some bikes and did not follow the steering.
import * as THREE from 'three';
import type { FoxAnimator } from './animator';
import { STYLE_OF_CLASS, type RideStyle } from './clips';
import { footFrame, gripFrame, limbLength, limbs, placeFoot, placeHand, type FootFrame, type GripFrame } from './ik';
import { rotateWorld } from './bone';
import type { V3 } from './rig';

export interface BikeAnchors { seat: V3; grip: V3; peg: V3 }
export interface BikeRig {
  anchors: BikeAnchors;
  steer: { node: string; pivot: V3 } | null;
  groundOffset: number;
  width?: number;
  wheels?: { rear?: { radius: number } };
}

/** What the bike physics (#22) tells the rider each frame. Angles in radians; + lean and + steer are to the left. */
export interface RideInput {
  speed: number;
  topSpeed: number;
  lean: number;
  steer: number;
  throttle: number;
  brake: number;
  /** 0..1: rough ground (offroad bikes stand on the pegs) */
  rough: number;
  airborne: boolean;
}
export const RIDE_IDLE: RideInput = { speed: 0, topSpeed: 30, lean: 0, steer: 0, throttle: 0, brake: 0, rough: 0, airborne: false };

/** the pelvis joint sits this far above the seat surface (as in tools/traits/preview/ride.js) */
export const SEAT_DROP = 0.1;
/** how far beside the bike the fox stands to hop on and lands when it hops off, metres from the bike's side */
export const STAND_OFF = 0.32;
/** how far the pelvis may sink into the seat when the pegs are a stretch for the legs, metres */
export const SEAT_SINK = 0.06;
/** at a full tuck: how much shorter the shoulder-to-grip reach is (arm lengths), and the elbows' bend direction (in, down) */
const TUCK_REACH = 0.25;
/** at a full tuck: the forward lean (degrees, at the hips' Spine1/Spine2) the solver starts from instead of upright */
const TUCK_LEAN = 45;
const TUCK_ELBOW: V3 = [0.12, -1, -0.15];
/** standing on the pegs: hip to peg as a fraction of the leg's length (1 would lock the knees) */
const STAND_LEG = 0.9;
/** in the air: how far the hips rise from the seat toward standing on the pegs (the knees give, more bent than standing)
 * and how far back they shift (metres), so the body comes off the seat and the arms take the bars */
const AIR_RISE = 0.6, AIR_BACK = 0.04;
const LAYERS = ['ride_lean_L', 'ride_lean_R', 'ride_tuck', 'ride_brace', 'ride_stand', 'ride_air'];
/** seconds: how fast the torso's lean follows the bars (a time constant) */
const LEAN_TAU = 0.1;

interface StyleTune {
  /** elbow and knee bend directions (left side, bike space) */
  elbow: V3; knee: V3;
  /** shoulder-to-palm distance the lean aims for, as a fraction of the arm */
  reach: number;
  /** how much the tuck layer follows speed */
  tuck: number;
}
const STYLE: Record<RideStyle, StyleTune> = {
  cruiser: { elbow: [0.65, -0.65, -0.3], knee: [0.3, 0.3, 1], reach: 0.86, tuck: 0.3 },
  sport: { elbow: [0.45, -0.85, 0], knee: [0.4, 0.1, 0.8], reach: 0.8, tuck: 1 },
  offroad: { elbow: [0.9, 0.15, -0.25], knee: [0.15, 0.25, 1], reach: 0.84, tuck: 0.6 },
  scooter: { elbow: [0.5, -0.8, -0.2], knee: [0.1, 0.4, 1], reach: 0.84, tuck: 0.2 },
  bicycle: { elbow: [0.45, -0.8, -0.2], knee: [0.2, 0.3, 1], reach: 0.84, tuck: 0.5 },
};
const PEDAL_R = 0.085, GEAR = 2.4;

const sample = (curve: [number, number][] | undefined, t: number, dflt = 1) => {
  if (!curve?.length) return dflt;
  if (t <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) if (t <= curve[i][0]) {
    const [t0, v0] = curve[i - 1], [t1, v1] = curve[i];
    const u = (t - t0) / (t1 - t0), e = u * u * (3 - 2 * u); // smoothstep between points
    return v0 + (v1 - v0) * e;
  }
  return curve[curve.length - 1][1];
};
const V = (a: V3) => new THREE.Vector3(a[0], a[1], a[2]);
const mirror = (a: V3): V3 => [-a[0], a[1], a[2]];

export type RideState = 'off' | 'mounting' | 'riding' | 'dismounting' | 'bailed';

export class RideController {
  state: RideState = 'off';
  readonly style: RideStyle;
  /** worst hand and foot miss this frame, metres (0 when nothing is pinned) */
  miss = { hands: 0, feet: 0 };
  input: RideInput = { ...RIDE_IDLE };
  private slide = 0;
  /** the pelvis standing on the pegs, bike space (fit) */
  private standOnPegs = new THREE.Vector3();
  /** how far the pelvis sank into the seat this frame (step 1b) */
  private sink = 0;
  private steerNode: THREE.Object3D;
  private gripLocal: { L: THREE.Vector3; R: THREE.Vector3 } = { L: new THREE.Vector3(), R: new THREE.Vector3() };
  private grip: { L: GripFrame; R: GripFrame };
  private foot: { L: FootFrame; R: FootFrame };
  private locks: { L: THREE.Vector3 | null; R: THREE.Vector3 | null } = { L: null, R: null };
  private crank = 0;
  private removePost: () => void;
  /** the torso's lean toward the bars this frame, radians (+ forward): the most upright that reaches the grips */
  lean = 0;
  /** chest twist toward the far grip, radians, kept between frames */
  private yaw = 0;

  readonly anim: FoxAnimator;
  readonly bike: THREE.Object3D;
  readonly rig: BikeRig;

  constructor(anim: FoxAnimator, bike: THREE.Object3D, rig: BikeRig, rideClass: string) {
    this.anim = anim;
    this.bike = bike;
    this.rig = rig;
    this.style = STYLE_OF_CLASS[rideClass] ?? 'cruiser';
    this.steerNode = (rig.steer && bike.getObjectByName(rig.steer.node)) || bike;
    this.grip = { L: gripFrame(anim.bones, 'L', anim.rest), R: gripFrame(anim.bones, 'R', anim.rest) };
    this.foot = { L: footFrame(anim.bones, 'L'), R: footFrame(anim.bones, 'R') };
    this.removePost = anim.addPost((dt) => this.step(dt), 10);
  }

  // ---- geometry in the bike's scene space (ground at y = 0; the anchors sit groundOffset above it) ------------------

  private anchor(a: V3) { return V(a).add(new THREE.Vector3(0, this.rig.groundOffset, 0)); }
  private seatPelvis() { return this.anchor(this.rig.anchors.seat).add(new THREE.Vector3(0, SEAT_DROP, this.slide)); }
  private standPelvis() {
    const half = (this.rig.width ?? 0.6) / 2;
    return new THREE.Vector3(half + STAND_OFF, this.anim.restPelvis.y, this.rig.anchors.seat[2] + this.slide);
  }

  /**
   * Slide along the seat so the legs reach the pegs without locking the knees and the arms reach the grips: measured on
   * the fox at rest (its hips, shoulders and limb lengths), once per mount.
   */
  fit() {
    const b = this.anim.bones, fox = this.anim.fox;
    const local = (o: THREE.Object3D) => fox.worldToLocal(o.getWorldPosition(new THREE.Vector3()));
    const pel = local(b.Pelvis);
    const hip = local(b['L Thigh']).sub(pel), shoulder = local(b['L UpperArm']).sub(pel);
    const s = fox.getWorldScale(new THREE.Vector3()).x;
    const leg = limbLength(limbs(b, 'L').leg) / s, arm = limbLength(limbs(b, 'L').arm) / s;
    const peg = this.anchor(this.rig.anchors.peg), grip = this.anchor(this.rig.anchors.grip);
    let best = Infinity;
    for (let sl = -0.25; sl <= 0.25 + 1e-9; sl += 0.005) {
      const p = this.anchor(this.rig.anchors.seat).add(new THREE.Vector3(0, SEAT_DROP, sl));
      const legR = peg.distanceTo(p.clone().add(hip)) / leg;
      const armR = grip.distanceTo(p.clone().add(shoulder)) / arm;
      const cost = Math.max(0, legR - 0.93) ** 2 * 40 + Math.max(0, 0.55 - legR) ** 2 * 10 + Math.max(0, armR - 1.15) ** 2 * 2 + 0.5 * sl * sl;
      if (cost < best) { best = cost; this.slide = sl; }
    }
    // standing on the pegs (ride_stand): the hips straight over the pegs, on the balls of the feet (heels up: the step-4
    // toe search) with the knees still bent (STAND_LEG of the leg from hip to ankle). The foxes' legs are short against
    // the bikes, so the rise is that and no more: a fixed lift would pull the feet off the pegs.
    const footLen = this.foot.L.ball.clone().multiply(limbs(b, 'L').leg.end.getWorldScale(new THREE.Vector3())).length() / s;
    const off = Math.hypot(peg.x - hip.x, 0.03), up = Math.sqrt(Math.max(0, (STAND_LEG * leg + 0.85 * footLen) ** 2 - off * off));
    this.standOnPegs = new THREE.Vector3(0, peg.y + up - hip.y, peg.z + 0.03 - hip.z);
    // grips in the steer node's space, so they turn with the bars
    this.bike.updateMatrixWorld(true);
    this.gripLocal.L = this.steerNode.worldToLocal(this.bike.localToWorld(this.anchor(this.rig.anchors.grip)));
    this.gripLocal.R = this.steerNode.worldToLocal(this.bike.localToWorld(this.anchor(mirror(this.rig.anchors.grip))));
  }

  // ---- states -----------------------------------------------------------------------------------------------------------

  /** Hop on from the bike's left. Resolves when seated. */
  async mount() {
    await this.anim.ready(['core', 'ride']);
    this.fit();
    const fox = this.anim.fox;
    this.bike.add(fox);
    fox.quaternion.identity();
    fox.position.copy(this.standPelvis()).sub(this.anim.restPelvis);
    this.locks = { L: null, R: null };
    this.lean = 0; this.yaw = 0; // standing beside the bike
    this.anim.tail.reset();
    this.state = 'mounting';
    await this.anim.play('hop_on', { hold: true, fade: 0.15 });
    this.state = 'riding';
    await this.anim.play(`ride_${this.style}`, { fade: 0.25 });
  }

  /** Hop off to the bike's left, then stand there (the fox stays a child of the bike's parent). */
  async dismount() {
    if (this.state !== 'riding') return;
    this.state = 'dismounting';
    this.locks = { L: null, R: null };
    for (const n of LAYERS) this.anim.additive(n, 0, 0.1);
    await this.anim.play('hop_off', { hold: true, fade: 0.15 });
    this.detach();
    this.anim.locomote(0);
  }

  /** Thrown off: the fox leaves the bike (keeping where it is in the world); the game moves it, then plays a knockdown. */
  bail() {
    if (this.state === 'off' || this.state === 'bailed') return;
    for (const n of LAYERS) this.anim.additive(n, 0, 0.05);
    this.detach();
    this.state = 'bailed';
    void this.anim.play('bail', { fade: 0.06, next: 'airborne' });
  }

  private detach() {
    const fox = this.anim.fox;
    if (fox.parent === this.bike) (this.bike.parent ?? this.bike).attach(fox);
    if (this.state !== 'bailed') this.state = 'off';
    this.miss = { hands: 0, feet: 0 };
  }

  /** The physics' latest numbers; the rider's layers follow them. */
  set(input: Partial<RideInput>) {
    Object.assign(this.input, input);
    if (this.state !== 'riding') return;
    const i = this.input, st = STYLE[this.style];
    const lean = THREE.MathUtils.clamp(i.lean / 0.7, -1, 1);
    this.anim.additive('ride_lean_L', Math.max(0, lean));
    this.anim.additive('ride_lean_R', Math.max(0, -lean));
    const fast = THREE.MathUtils.clamp((i.speed / Math.max(i.topSpeed, 1) - 0.5) / 0.4, 0, 1);
    this.anim.additive('ride_tuck', fast * (0.4 + 0.6 * i.throttle) * st.tuck, 0.35);
    this.anim.additive('ride_brace', THREE.MathUtils.clamp(i.brake, 0, 1), 0.1);
    this.anim.additive('ride_stand', this.style === 'offroad' && !i.airborne ? THREE.MathUtils.clamp(i.rough, 0, 1) : 0, 0.2);
    // in the air (any style): off the seat, the knees giving (it looked seated when this only added to ride_stand)
    this.anim.additive('ride_air', i.airborne ? 1 : 0, 0.12);
  }

  /** Stops driving the fox (call when the fox or the bike goes away). */
  dispose() { this.removePost(); }

  // ---- per frame ------------------------------------------------------------------------------------------------------

  private step(dt: number) {
    if (this.state === 'off' || this.state === 'bailed') return;
    const fox = this.anim.fox, b = this.anim.bones;
    const clipName = this.state === 'mounting' ? 'hop_on' : this.state === 'dismounting' ? 'hop_off' : null;
    const meta = clipName ? this.anim.lib.meta(clipName) : undefined;
    const t = clipName ? this.anim.timeOf(clipName) ?? 0 : 0;
    const c = meta?.curves;
    const w = {
      hands: clipName ? sample(c?.ikHands, t) : 1,
      footL: clipName ? sample(c?.ikFootL, t) : 1, footR: clipName ? sample(c?.ikFootR, t) : 1,
      plantL: clipName ? sample(c?.plantL, t, 0) : 0, plantR: clipName ? sample(c?.plantR, t, 0) : 0,
    };

    // 1. pelvis: on the seat, or on the hop's path between the stand spot and the seat
    const path = clipName ? sample(c?.path, t) : 1, lift = clipName ? sample(c?.lift, t, 0) : 0;
    const pelvis = this.standPelvis().lerp(this.seatPelvis(), path).add(new THREE.Vector3(0, lift, 0));
    // up on the pegs, by the stand layer's weight (the layer itself only bends the spine)
    if (this.state === 'riding') {
      pelvis.lerp(this.standOnPegs, this.anim.additiveWeight('ride_stand'));
      // in the air: up off the seat part of the way to the pegs, and back
      const air = this.seatPelvis().lerp(this.standOnPegs, AIR_RISE).add(new THREE.Vector3(0, 0, -AIR_BACK));
      pelvis.lerp(air, this.anim.additiveWeight('ride_air'));
    }
    fox.position.copy(pelvis).sub(this.anim.restPelvis);
    fox.updateMatrixWorld(true);
    this.sink = 0;

    // 1b. short legs, tall pegs: sink into the seat (up to SEAT_SINK) and give back what a layer lifted (standing on the
    // pegs, a bump) until the farther peg is within reach of a nearly straight leg
    if (w.footL > 0 || w.footR > 0) {
      const lift = Math.max(0, this.bike.worldToLocal(b.Pelvis.getWorldPosition(new THREE.Vector3())).y - this.seatPelvis().y);
      // (standing on the pegs sinks nothing: standOnPegs already counts the pointed toes this check leaves out)
      const up = this.state === 'riding' ? Math.max(this.anim.additiveWeight('ride_stand'), this.anim.additiveWeight('ride_air')) : 0;
      const maxSink = (SEAT_SINK * Math.min(1, path) + lift) * (1 - up);
      for (let it = 0; it < 3; it++) {
        let excess = 0;
        for (const s of ['L', 'R'] as const) {
          const leg = limbs(b, s).leg;
          const peg = this.bike.localToWorld(this.anchor(s === 'L' ? this.rig.anchors.peg : mirror(this.rig.anchors.peg)));
          if (this.style === 'bicycle') peg.y -= PEDAL_R; // the pedal at the bottom of its turn
          excess = Math.max(excess, peg.distanceTo(leg.root.getWorldPosition(new THREE.Vector3())) - 0.985 * limbLength(leg));
        }
        const down = Math.min(excess, maxSink - this.sink);
        if (down <= 1e-4) break;
        this.sink += down;
        fox.position.y -= down;
        fox.updateMatrixWorld(true);
      }
    }

    // targets in world space
    this.bike.updateMatrixWorld(true);
    const bq = this.bike.getWorldQuaternion(new THREE.Quaternion());
    const sq = this.steerNode.getWorldQuaternion(new THREE.Quaternion());
    const gripW = { L: this.steerNode.localToWorld(this.gripLocal.L.clone()), R: this.steerNode.localToWorld(this.gripLocal.R.clone()) };
    const st = STYLE[this.style];

    // 2. lean the torso until the shoulders sit at the style's reach from the grips. The tuck brings the chest down to
    // the tank: a shorter reach (the elbows bend and come in, step 3), or the lean would just undo the layer's curve.
    const tuck = this.anim.additiveWeight('ride_tuck');
    if (w.hands > 0) this.solveLean(gripW, st.reach - TUCK_REACH * tuck, w.hands, dt, THREE.MathUtils.degToRad(TUCK_LEAN) * tuck);

    // 5 (first, so the arm solves from the lifted shoulder). A grip still out of reach lifts its shoulder
    for (const s of ['L', 'R'] as const) {
      const arm = limbs(b, s).arm, len = limbLength(arm);
      const d = gripW[s].distanceTo(arm.root.getWorldPosition(new THREE.Vector3()));
      if (w.hands > 0 && d > 0.97 * len) {
        const cl = b[`${s} Clavicle`], from = arm.root.getWorldPosition(new THREE.Vector3()).sub(cl.getWorldPosition(new THREE.Vector3()));
        const to = gripW[s].clone().sub(cl.getWorldPosition(new THREE.Vector3()));
        const q = new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize());
        rotateWorld(cl, new THREE.Quaternion().slerp(q, Math.min(1, (d / len - 0.97) * 6) * 0.8 * w.hands));
      }
    }

    // 3. palms on the grips: fist axis along the bar pointing inward, knuckles up and forward, elbows per style
    let handMiss = 0;
    for (const s of ['L', 'R'] as const) {
      const sx = s === 'L' ? 1 : -1;
      const inward = new THREE.Vector3(-sx, 0, 0).applyQuaternion(sq);
      const knuckle = new THREE.Vector3(0, 0.65, 0.75).applyQuaternion(sq);
      const arm = limbs(b, s).arm;
      const el = V(st.elbow).lerp(V(TUCK_ELBOW), tuck).toArray() as V3, e = s === 'L' ? el : mirror(el);
      const pole = arm.root.getWorldPosition(new THREE.Vector3()).add(V(e).applyQuaternion(bq));
      const m = placeHand(arm, this.grip[s], gripW[s], inward, knuckle, pole, w.hands);
      if (w.hands >= 1) handMiss = Math.max(handMiss, m); // a hand on its way to the bars is not a miss
    }

    // 4. feet: pegs (pedals on a bicycle), planted spots during a hop
    if (this.style === 'bicycle') this.crank += (this.input.speed / (this.rig.wheels?.rear?.radius ?? 0.3)) / GEAR * dt;
    let footMiss = 0;
    for (const s of ['L', 'R'] as const) {
      const sx = s === 'L' ? 1 : -1;
      const leg = limbs(b, s).leg;
      let peg = this.anchor(s === 'L' ? this.rig.anchors.peg : mirror(this.rig.anchors.peg));
      if (this.style === 'bicycle') {
        const a = this.crank + (s === 'R' ? Math.PI : 0);
        peg = peg.add(new THREE.Vector3(0, Math.sin(a) * PEDAL_R, Math.cos(a) * PEDAL_R));
      }
      const pegW = this.bike.localToWorld(peg);
      // a peg at the end of the leg's reach: point the toe, then turn it down and back (the ankle rises over the ball of
      // the foot, and behind it for pegs set far back), as little as gets the ankle within a nearly straight leg
      const hipW = leg.root.getWorldPosition(new THREE.Vector3()), legLen = limbLength(leg);
      const footLen = this.foot[s].ball.clone().multiply(leg.end.getWorldScale(new THREE.Vector3())).length();
      const toeAt = (u: number) => new THREE.Vector3(0.1 * sx, THREE.MathUtils.lerp(-0.25, -1.4, Math.min(u, 1)), THREE.MathUtils.lerp(1, -0.6, Math.max(0, u - 1))).normalize().applyQuaternion(bq);
      let u = 0;
      for (; u < 2; u += 0.1) if (pegW.clone().addScaledVector(toeAt(u), -footLen).distanceTo(hipW) <= 0.95 * legLen) break;
      const toe = toeAt(Math.min(u, 2));
      const k = s === 'L' ? st.knee : mirror(st.knee);
      const pole = leg.root.getWorldPosition(new THREE.Vector3()).add(V(k).applyQuaternion(bq));
      const fw = s === 'L' ? w.footL : w.footR, pw = s === 'L' ? w.plantL : w.plantR;
      if (pw > 0) {
        // the foot stays where it was when it planted (in the bike's space, so a rolling bike carries it)
        if (!this.locks[s]) this.locks[s] = this.bike.worldToLocal(leg.end.localToWorld(this.foot[s].ball.clone()));
        const spot = this.bike.localToWorld(this.locks[s]!.clone());
        placeFoot(leg, this.foot[s], spot, new THREE.Vector3(0, 0, 1).applyQuaternion(bq).setY(-0.2), pole, pw);
      } else this.locks[s] = null;
      if (fw > 0) {
        const m = placeFoot(leg, this.foot[s], pegW, toe, pole, fw);
        if (fw >= 1) footMiss = Math.max(footMiss, m);
      }
    }
    this.miss = { hands: handMiss, feet: footMiss };
  }

  /**
   * Turns Spine1 and Spine2 about the bike's left-right axis until the mean shoulder-to-grip distance is `reach` of the
   * arm. A few secant steps; the lean is kept between frames so it eases rather than snaps.
   */
  private solveLean(gripW: { L: THREE.Vector3; R: THREE.Vector3 }, reach: number, weight: number, dt: number, from = 0) {
    const b = this.anim.bones;
    const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(this.bike.getWorldQuaternion(new THREE.Quaternion()));
    // Spine1 and Spine2: the thighs and the tail hang off Spine on this rig, so bending above it leaves the hips alone
    const spine = b.Spine1, spine1 = b.Spine2;
    const q0 = spine.quaternion.clone(), q1 = spine1.quaternion.clone();
    const lenL = limbLength(limbs(b, 'L').arm), lenR = limbLength(limbs(b, 'R').arm);
    const apply = (a: number) => {
      spine.quaternion.copy(q0); spine1.quaternion.copy(q1);
      spine.updateMatrixWorld(true);
      rotateWorld(spine, new THREE.Quaternion().setFromAxisAngle(axis, a * 0.55));
      rotateWorld(spine1, new THREE.Quaternion().setFromAxisAngle(axis, a * 0.45));
    };
    const err = (a: number) => {
      apply(a);
      const dl = gripW.L.distanceTo(b['L UpperArm'].getWorldPosition(new THREE.Vector3())) / lenL;
      const dr = gripW.R.distanceTo(b['R UpperArm'].getWorldPosition(new THREE.Vector3())) / lenR;
      return Math.max(dl, dr) - reach; // the farther arm: an average lets a near grip hide an over-stretched arm
    };
    // The reach is not monotonic in the lean: far enough forward the shoulders pass over the grips and the arms reach
    // again, which folds the rider in half. So take the most upright lean that gives the reach: walk out from upright
    // (forward when the grips are too far, back when they are too close) to the first crossing, then bisect it. With no
    // crossing, the lean on that side that comes closest (grips too close: stay upright, elbows bend), at most 30 degrees
    // while the hands are still on their way (hopping on from beside the bike: they fall short rather than the head diving).
    // The lean then eases toward that (LEAN_TAU), so a crossing that appears or vanishes does not pop the torso.
    const lo = THREE.MathUtils.degToRad(-25), hi = THREE.MathUtils.degToRad(55), step = THREE.MathUtils.degToRad(5);
    const e0 = err(0);
    let lean = 0;
    if (Math.abs(e0) > 0.005) {
      const dir = e0 > 0 ? 1 : -1, end = dir > 0 ? hi : lo;
      let pa = 0, pe = e0, best = 0, bestE = Math.abs(e0), found = false;
      for (let a = dir * step; dir * a <= dir * end + 1e-9; a += dir * step) {
        const e = err(a);
        if (Math.abs(e) < bestE) { best = a; bestE = Math.abs(e); }
        if (Math.sign(e) !== Math.sign(pe)) {
          let x0 = pa, x1 = a, f0 = pe;
          for (let i = 0; i < 8; i++) { const m = (x0 + x1) / 2, fm = err(m); if (Math.sign(fm) === Math.sign(f0)) { x0 = m; f0 = fm; } else x1 = m; }
          lean = (x0 + x1) / 2; found = true; break;
        }
        pa = a; pe = e;
      }
      if (!found) lean = e0 < 0 ? 0 : weight < 1 ? Math.min(best, THREE.MathUtils.degToRad(30)) : best;
    }
    // at least `from` forward (the tuck: the chest stays down and the elbows bend instead)
    lean = Math.max(lean, from);
    this.lean += (lean - this.lean) * (1 - Math.exp(-dt / LEAN_TAU));
    apply(this.lean * weight);
    // eyes on the road: the head takes back most of a forward lean (not a lean back, where the chin would lift). The head
    // only: the clavicles hang off the neck on this rig, so turning the neck would move the shoulders off their reach.
    const gaze = Math.max(0, this.lean * weight);
    rotateWorld(b.Head, new THREE.Quaternion().setFromAxisAngle(axis, -gaze * 0.7));

    // turn the chest toward the far grip (the bars turned, one grip went forward): Spine1 and Spine2 about the bike's
    // up axis until both shoulders sit the same fraction of an arm from their grips
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.bike.getWorldQuaternion(new THREE.Quaternion()));
    const p0 = spine.quaternion.clone(), p1 = spine1.quaternion.clone();
    const twist = (y: number) => {
      spine.quaternion.copy(p0); spine1.quaternion.copy(p1);
      spine.updateMatrixWorld(true);
      rotateWorld(spine, new THREE.Quaternion().setFromAxisAngle(up, y * 0.5));
      rotateWorld(spine1, new THREE.Quaternion().setFromAxisAngle(up, y * 0.5));
      return gripW.L.distanceTo(b['L UpperArm'].getWorldPosition(new THREE.Vector3())) / lenL - gripW.R.distanceTo(b['R UpperArm'].getWorldPosition(new THREE.Vector3())) / lenR;
    };
    const ylim = THREE.MathUtils.degToRad(30);
    let y0 = this.yaw, y1 = this.yaw + 0.03, f0 = twist(y0), f1 = twist(y1);
    for (let i = 0; i < 4 && Math.abs(f1) > 0.005; i++) {
      const d = f1 - f0;
      if (Math.abs(d) < 1e-6) break;
      const y2 = THREE.MathUtils.clamp(y1 - (f1 * (y1 - y0)) / d, -ylim, ylim);
      y0 = y1; f0 = f1; y1 = y2; f1 = twist(y1);
    }
    this.yaw = y1;
    twist(y1 * weight);
  }
}
