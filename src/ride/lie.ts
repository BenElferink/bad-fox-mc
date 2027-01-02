// How the ground lies under a bike. The physics' chassis tips on its springs as the bike brakes and pulls away, and its
// roll is held level against the world however the ground tilts, so its own floor is not the road. The bike you see stands on the
// ground under its wheels instead; its dive, its squat and its lean are the feel's (feel.ts).
import type { Pose, Vec3 } from '../engine/physics/protocol';
import { add, blend, clamp, leftOf, rotate, sub, times, toward, yawOf, yawQuat } from './math';

/** how far to each side the ground is felt for, metres */
const SIDE = 0.4;
/** the most it turns the bike from how the physics holds it, up or down the road and across it, radians: past that it is a ledge */
const MOST_NOSE = 0.2, MOST_CAMBER = 0.5;
/** a kerb turns it no faster than this, radians a second, and it takes this long to go from its own way to the ground's, s */
const TURN = 3, LAND = 0.1;

export class Lie {
  /** 0 in the air, the way the physics has it; 1 on its wheels, the way the ground lies */
  private on = 1;
  private nose = 0;
  private camber = 0;

  /**
   * `down`: all its wheels touch. `hubs`: how far ahead of its middle its front and back hubs are. Gives the pose whose
   * floor is the ground, and how far that has its left side up, radians: the lean from there to where the bike leans.
   */
  step(pose: Pose, down: boolean, [front, rear]: [number, number], floor: (p: Vec3) => number, dt: number): { pose: Pose; camber: number } {
    this.on = toward(this.on, down ? 1 : 0, dt / LAND);
    if (!this.on) return { pose, camber: 0 };
    const at = (z: number) => add(pose.p, rotate(pose.q, [0, 0, z])), yaw = yawOf(pose.q), l = leftOf(yaw), mid: Vec3 = [0, 0, (front + rear) / 2];
    const f = at(front), r = at(rear), m = at(mid[2]), pitch = Math.asin(clamp(rotate(pose.q, [0, 0, 1])[1], -1, 1));
    const nose = Math.atan2(floor(f) - floor(r), Math.hypot(f[0] - r[0], f[2] - r[2]));
    const across = (floor(add(m, l, SIDE)) - floor(add(m, l, -SIDE))) / (2 * SIDE), camber = Math.atan(across * Math.cos(nose));
    this.nose = toward(this.nose, clamp(nose, pitch - MOST_NOSE, pitch + MOST_NOSE), TURN * dt);
    this.camber = toward(this.camber, clamp(camber, -MOST_CAMBER, MOST_CAMBER), TURN * dt);
    const lying = times(times(yawQuat(yaw), [-Math.sin(this.nose / 2), 0, 0, Math.cos(this.nose / 2)]), [0, 0, Math.sin(this.camber / 2), Math.cos(this.camber / 2)]);
    const q = blend(pose.q, lying, this.on);
    // turned about the middle between its wheels: one end comes up as far as the other goes down
    return { pose: { p: add(pose.p, sub(rotate(pose.q, mid), rotate(q, mid))), q }, camber: this.camber * this.on };
  }
}
