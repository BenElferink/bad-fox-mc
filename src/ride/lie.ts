// The ground under a bike as it is drawn: a plane through the two spots its tyres touch, tilted across by how the land
// lies. The physics' bike rides on springs and stays level across a slope; what is between the two is the springs' to show.
import type { Pose, Vec3, VehicleSpec, WheelState } from '../engine/physics/protocol';
import { add, clamp, leftOf, rotate, times, toward, yawOf } from './math';

/** how far to each side the ground is felt for, metres; further up or down than this from there, it is a ledge, like a bridge's edge */
const SIDE = 0.4, LEDGE = 0.3;
/** how high the road between the tyres counts, metres: more is a kerb on its way under the bike */
const BUMP = 0.06;
/** the steepest side slope, radians, and how fast it follows one, radians a second */
const MOST = 0.5, TURN = 1.2;

export interface Lying {
  /** the ground: its floor goes through where both tyres stand, or hang in the air */
  pose: Pose;
  /** how far that has its left side up, radians: the lean from there to where the bike leans */
  camber: number;
  /** from there to the bike's body where the physics has it: metres up, and radians, + nose up */
  heave: number;
  pitch: number;
  /** how far the road between the tyres sticks up over that, as on a brow, metres */
  bump: number;
}
const turnX = (a: number): Pose['q'] => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const turnZ = (a: number): Pose['q'] => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];

export class Lie {
  private camber = 0;

  /** `wheels`: the physics' own, for this pose; null while it has not answered for it, when the ground itself says */
  step(pose: Pose, { wheels: hubs, suspension: { travel } }: Pick<VehicleSpec, 'wheels' | 'suspension'>, wheels: WheelState[] | null, floor: (p: Vec3) => number, dt: number): Lying {
    // (one that hovers stands on nothing)
    if (hubs.length < 2) return { pose, camber: 0, heave: 0, pitch: 0, bump: 0 };
    const up = rotate(pose.q, [0, 1, 0]), roll = up[1] > 0.3 ? Math.atan2(rotate(pose.q, [1, 0, 0])[1], up[1]) : 0;
    const level = times(pose.q, turnZ(-roll)), at = (y: number, z: number) => add(pose.p, rotate(level, [0, y, z]));
    const press = hubs.map(({ center: [, y, z], radius }, k) => {
      const low = y - radius, over = (by: number) => { const p = at(low + by, z); return floor(p) - p[1]; };
      const by = wheels?.[k]?.press ?? clamp(over(0), -travel / 2, travel / 2);
      // (past the spring's end the hub gives on, so the tyre stays out of the ground)
      return by + Math.max(0, over(by));
    });
    const [f, r] = hubs.map(({ center, radius }, k) => ({ z: center[2], y: center[1] - radius + press[k] }));
    /** of something at both hubs: how steeply it rises from back to front, and how much there is half way, at the bike's origin */
    const rise = (a: number, b: number) => (a - b) / (f.z - r.z), middle = (a: number, b: number) => b - rise(a, b) * r.z;
    const nose = Math.atan(rise(f.y, r.y)), p = at(middle(f.y, r.y), 0), along = times(level, turnX(-nose));

    // up to the left, by each side that is no ledge; off the ground too, so that it comes down on a slope as it lies
    const here = floor(p), l = leftOf(yawOf(pose.q)), ahead = rotate(along, [0, 0, 1]);
    const sides = [1, -1].map((k) => (floor(add(p, l, k * SIDE)) - here) * k).filter((h) => Math.abs(h) < LEDGE);
    const across = (sides.reduce((a, h) => a + h / SIDE, 0) / (sides.length || 1)) * Math.hypot(ahead[0], ahead[2]);
    const bump = Math.max(0, ...[1, 2, 3, 4, 5].map((k) => { const on = add(p, ahead, r.z + ((f.z - r.z) * k) / 6); return floor(on) - on[1]; }));
    this.camber = toward(this.camber, clamp(Math.atan(across), -MOST, MOST), TURN * dt);
    return {
      pose: { p, q: times(along, turnZ(this.camber)) }, camber: this.camber,
      heave: -middle(press[0], press[1]), pitch: -Math.atan(rise(press[0], press[1])), bump: Math.min(bump, BUMP),
    };
  }
}
