// The fox on foot, as far as the bikes need it: walking about, and walking round to a bike's left side to get on. The
// physics moves it (a capsule that slides along walls and climbs steps); this says which way it wants to go.
import type { Physics, Walker as Capsule } from '../engine/physics/client';
import type { Pose, Vec3 } from '../engine/physics/protocol';
import { add, ahead, damp, dampAngle, leftOf, rad, toward, wrap, yawOf } from './math';
import type { BikeRig } from './bikes';

/** where it is, which way it faces, and how fast it means to go, m/s */
export interface Walker { p: Vec3; yaw: number; pace: number }
/** what it wants next: a velocity over the ground, m/s */
export interface Stride { vx: number; vz: number; yaw: number; pace: number }

export const WALK = 1.7, RUN = 5;
/** how far beside the bike the fox stands to hop on: the same as #19's STAND_OFF */
const STAND_OFF = 0.32;
/** no nearer for this long, seconds, is as near as it gets; and near enough to swing a leg over from there, metres */
const STUCK = 0.8, ARM = 1.8;
/** the capsule it walks as: as tall as a fox (1.72 m) */
export const CAPSULE = { radius: 0.26, halfHeight: 0.6, maxSlope: rad(48), stepHeight: 0.35 } as const;

/** One frame on foot. `forward` and `left` (-1..1) are from where the camera looks. `water`: open water, no walking in. */
export function walk(w: Walker, i: { forward: number; left: number; run: boolean }, cameraYaw: number, water: (p: Vec3) => boolean, dt: number): Stride {
  const push = Math.min(1, Math.hypot(i.forward, i.left));
  const pace = damp(w.pace, push > 0.05 ? push * (i.run ? RUN : WALK) : 0, push > 0.05 ? 7 : 12, dt);
  const yaw = push > 0.05 ? dampAngle(w.yaw, wrap(cameraYaw + Math.atan2(i.left, i.forward)), 11, dt) : w.yaw;
  const f = ahead(yaw);
  // looks a step ahead: the physics answers a couple of frames later
  if (water(add(w.p, f, 0.2 + pace * 0.08))) return { vx: 0, vz: 0, yaw, pace: 0 };
  return { vx: f[0] * pace, vz: f[2] * pace, yaw, pace };
}

/** the spot beside a bike the hop on starts from, and which way to face */
export function standSpot(bike: Pose, rig: Pick<BikeRig, 'width' | 'anchors'>): { p: Vec3; yaw: number } {
  const yaw = yawOf(bike.q), l = leftOf(yaw), f = ahead(yaw), out = rig.width / 2 + STAND_OFF, z = rig.anchors.seat[2];
  return { p: [bike.p[0] + l[0] * out + f[0] * z, bike.p[1], bike.p[2] + l[2] * out + f[2] * z], yaw };
}

/** Walks to a bike's side, round its tail when coming from the right. */
export class Approach {
  private rear: boolean | null = null;
  private there = false;
  /** the nearest it has been to where it is going, and how long ago, seconds */
  private best = Infinity;
  private stuck = 0;

  step(w: Walker, bike: Pose, rig: BikeRig, dt: number): Stride & { arrived: boolean } {
    const spot = standSpot(bike, rig), yaw = spot.yaw, l = leftOf(yaw), f = ahead(yaw);
    const dx = w.p[0] - bike.p[0], dz = w.p[2] - bike.p[2], x = dx * l[0] + dz * l[2], z = dx * f[0] + dz * f[2];
    const tail = -rig.length / 2 - 0.35;
    this.rear ??= x < rig.width / 2 && z > tail;
    // from the right it first walks back past the tail, then round it
    let to = spot.p;
    if (this.rear) {
      const round = z <= tail + 0.1;
      const side = Math.min(x, -rig.width / 2 - 0.2);
      to = [bike.p[0] + l[0] * side + f[0] * (tail - 0.2), bike.p[1], bike.p[2] + l[2] * side + f[2] * (tail - 0.2)];
      if (round) { this.rear = false; this.best = Infinity; to = spot.p; }
    }
    const tx = to[0] - w.p[0], tz = to[2] - w.p[2], d = Math.hypot(tx, tz);
    if (d < this.best - 0.05) { this.best = d; this.stuck = 0; } else this.stuck += dt;
    // something is in the way, like the wall the bike stopped against: it gets on from where it stands
    if (this.stuck > STUCK && Math.hypot(dx, dz) < ARM) return { vx: 0, vz: 0, yaw: dampAngle(w.yaw, yaw, 14, dt), pace: 0, arrived: true };
    if (!this.rear && d < (this.there ? 0.25 : 0.1)) {
      // creeps the last few centimetres while it turns to face the way the bike does
      this.there = true;
      const turned = dampAngle(w.yaw, yaw, 14, dt);
      return { vx: tx * 6, vz: tz * 6, yaw: turned, pace: 0, arrived: d < 0.05 && Math.abs(wrap(turned - yaw)) < 0.08 };
    }
    this.there = false;
    // slows into the spot instead of stopping dead
    const pace = Math.min(toward(w.pace, 2.6, 9 * dt), 0.5 + d * 5), k = d > 0 ? pace / d : 0;
    return { vx: tx * k, vz: tz * k, yaw: dampAngle(w.yaw, d < 0.35 && !this.rear ? yaw : Math.atan2(tx, tz), 12, dt), pace, arrived: false };
  }
}

/** The fox's own legs in the world: its capsule in the physics, seen with steps smoothed out of its height. */
export class OnFoot implements Walker {
  p: Vec3;
  yaw: number;
  pace = 0;
  /** how fast it really goes, m/s: nothing when it walks into a wall */
  speed = 0;
  private physics: Pick<Physics, 'addWalker' | 'remove'>;
  private body: Capsule;
  private at: Vec3;
  /** what is left of the last step up or down, metres */
  private step = 0;
  /** where it was put; its body is still coming down to it from `lift` above until it has landed */
  private from: number;
  private landed: boolean;

  /** `lift`: how far above `at` its body starts and drops from, unseen, so it never starts inside the ground */
  constructor(physics: Pick<Physics, 'addWalker' | 'remove'>, at: Vec3, yaw: number, ignore?: number[], lift = 0) {
    this.physics = physics;
    this.p = at;
    this.at = [at[0], at[1] + lift, at[2]];
    this.step = -lift;
    this.from = at[1];
    this.landed = lift === 0;
    this.yaw = yaw;
    this.body = physics.addWalker({ ...CAPSULE, at: this.at, ignore });
  }
  get id() { return this.body.id; }

  /** once a frame, before anything asks where it is */
  look(dt: number) {
    const at = this.body.pose().p, flat = Math.hypot(at[0] - this.at[0], at[2] - this.at[2]), up = at[1] - this.at[1];
    // a kerb is climbed in one physics step: more than any slope it can walk up. The body follows over a moment
    if (!this.landed) {
      this.landed = this.body.grounded();
      this.step = Math.min(0, this.from - at[1]);
    } else if (this.body.grounded() && Math.abs(up) > flat * 1.2 + 0.02 && Math.abs(up) < 0.6) this.step -= up;
    if (this.landed) this.step = damp(this.step, 0, 14, dt);
    if (dt > 0) this.speed = damp(this.speed, Math.min(flat / dt, RUN * 1.5), 15, dt);
    this.at = at;
    this.p = [at[0], at[1] + this.step, at[2]];
  }
  take(s: Stride) {
    this.yaw = s.yaw;
    this.pace = s.pace;
    this.body.move({ vx: s.vx, vz: s.vz });
  }
  remove() { this.physics.remove(this.body.id); }
}
