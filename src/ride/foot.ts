// The fox on foot, as far as the bikes need it: walking about, and walking round to a bike's left side to get on.
import type { Pose, Vec3 } from '../engine/physics/protocol';
import { ahead, damp, dampAngle, leftOf, toward, wrap, yawOf } from './math';
import type { BikeRig } from './bikes';

export interface Walker { p: Vec3; yaw: number; speed: number }
export const WALK = 1.7, RUN = 5;
/** how far beside the bike the fox stands to hop on: the same as #19's STAND_OFF */
const STAND_OFF = 0.32;

export interface WalkGround {
  /** the height to stand at near (x, y, z) */
  floor(p: Vec3): number;
  /** open water: no walking in */
  water(p: Vec3): boolean;
}

/** One frame on foot. `forward` and `left` (-1..1) are from where the camera looks. */
export function walk(w: Walker, i: { forward: number; left: number; run: boolean }, cameraYaw: number, ground: WalkGround, dt: number): Walker {
  const push = Math.min(1, Math.hypot(i.forward, i.left));
  const speed = damp(w.speed, push > 0.05 ? push * (i.run ? RUN : WALK) : 0, push > 0.05 ? 7 : 12, dt);
  const yaw = push > 0.05 ? dampAngle(w.yaw, wrap(cameraYaw + Math.atan2(i.left, i.forward)), 11, dt) : w.yaw;
  const f = ahead(yaw), p: Vec3 = [w.p[0] + f[0] * speed * dt, w.p[1], w.p[2] + f[2] * speed * dt];
  if (ground.water(p)) return { p: w.p, yaw, speed: 0 };
  const y = ground.floor(p);
  // steps down ease, steps up are at once, so the feet never sink in
  p[1] = Math.max(y, damp(w.p[1], y, 14, dt));
  return { p, yaw, speed };
}

/** the spot beside a bike the hop on starts from, and which way to face */
export function standSpot(bike: Pose, rig: Pick<BikeRig, 'width' | 'anchors'>): { p: Vec3; yaw: number } {
  const yaw = yawOf(bike.q), l = leftOf(yaw), f = ahead(yaw), out = rig.width / 2 + STAND_OFF, z = rig.anchors.seat[2];
  return { p: [bike.p[0] + l[0] * out + f[0] * z, bike.p[1], bike.p[2] + l[2] * out + f[2] * z], yaw };
}

/** Walks to a bike's side, round its tail when coming from the right. */
export class Approach {
  private rear: boolean | null = null;

  step(w: Walker, bike: Pose, rig: BikeRig, ground: WalkGround, dt: number): { walker: Walker; arrived: boolean } {
    const spot = standSpot(bike, rig), yaw = spot.yaw, l = leftOf(yaw), f = ahead(yaw);
    const dx = w.p[0] - bike.p[0], dz = w.p[2] - bike.p[2], x = dx * l[0] + dz * l[2], z = dx * f[0] + dz * f[2];
    const tail = -rig.length / 2 - 0.35;
    this.rear ??= x < rig.width / 2 && z > tail;
    // from the right it first walks back past the tail, then round it
    let to = spot.p;
    if (this.rear) {
      if (z <= tail + 0.1) this.rear = false;
      const side = Math.min(x, -rig.width / 2 - 0.2);
      to = [bike.p[0] + l[0] * side + f[0] * (tail - 0.2), bike.p[1], bike.p[2] + l[2] * side + f[2] * (tail - 0.2)];
    }
    const tx = to[0] - w.p[0], tz = to[2] - w.p[2], d = Math.hypot(tx, tz);
    if (!this.rear && d < 0.06) {
      const turned = dampAngle(w.yaw, yaw, 14, dt), p: Vec3 = [spot.p[0], ground.floor(w.p), spot.p[2]];
      return { walker: { p, yaw: turned, speed: 0 }, arrived: Math.abs(wrap(turned - yaw)) < 0.08 };
    }
    // slows into the spot instead of stopping dead
    const speed = Math.min(toward(w.speed, 2.6, 9 * dt), 0.5 + d * 5), step = Math.min(d, speed * dt), k = d > 0 ? step / d : 0;
    const p: Vec3 = [w.p[0] + tx * k, w.p[1], w.p[2] + tz * k];
    p[1] = ground.floor(p);
    return { walker: { p, yaw: dampAngle(w.yaw, d < 0.35 && !this.rear ? yaw : Math.atan2(tx, tz), 12, dt), speed }, arrived: false };
  }
}
