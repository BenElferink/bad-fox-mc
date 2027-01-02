// The chase camera: behind and above the bike, further back and wider the faster it goes, looking into the turn, and
// never through a wall or the ground. Pure: session.ts feeds it the bike and the physics' answers and copies the result
// onto the three.js camera.
import type { Vec3 } from '../engine/physics/protocol';
import { add, ahead, clamp, clamp01, damp, dampAngle, leftOf, lerp, rad, sub, wave, wrap } from './math';

export interface ChaseInput {
  /** what it follows: the bike's origin (or the fox on foot or in the air) */
  at: Vec3;
  /** which way that faces, and how fast it moves over the ground (world, m/s) */
  yaw: number;
  velocity: Vec3;
  /** 0..1 of the bike's top speed */
  fast: number;
  lean: number;
  /** 0..1: how rough the ground is, and how far the back is out */
  rough: number;
  slide: number;
  /** a landing or a hit this frame, 0..1 */
  jolt: number;
  /** the look stick or a drag, -1..1 each: + looks left, + looks up */
  look: [number, number];
  lookBack: boolean;
  /** closer in: on foot */
  near: boolean;
}
export interface ChaseWorld {
  /** the ground's height */
  height(x: number, z: number): number;
  /** how much of the way from `focus` to `wish` is clear, 0..1: the physics' last answer to that probe */
  clear: number;
}
export interface ChaseFrame { pos: Vec3; look: Vec3; roll: number; fov: number }

/** the camera is a ball this big: what the probe sweeps */
export const CAMERA_RADIUS = 0.28;
/** never nearer the ground than this */
const GROUND_GAP = 0.45;
/** the last bit before a wall, so the near plane does not cut into it */
const WALL_GAP = 0.94;

export interface ChaseTune { distance: [number, number]; height: number; fov: [number, number]; elevation: number }
const RIDE: ChaseTune = { distance: [3.6, 5.4], height: 1.15, fov: [58, 80], elevation: rad(13) };
const WALK: ChaseTune = { distance: [3, 3.2], height: 1.35, fov: [55, 58], elevation: rad(12) };

export class ChaseCamera {
  /** no shake, no roll and little widening: for prefers-reduced-motion */
  calm: boolean;
  /** where the boom starts, and where it would like to end: sweep a ball between them and pass `clear` back */
  focus: Vec3 = [0, 0, 0];
  wish: Vec3 = [0, 0, 0];
  private yaw = 0;
  private lastYaw = 0;
  private turn = 0;
  private distance = RIDE.distance[0];
  private fov = RIDE.fov[0];
  private height = RIDE.height;
  private boom = 1;
  private side = 0;
  private roll = 0;
  private jolt = 0;
  private orbit: [number, number] = [0, 0];
  private idle = 9;
  private t = 0;
  private placed = false;

  constructor(calm = false) { this.calm = calm; }

  /** cut straight to the bike next frame (after a teleport) */
  cut() { this.placed = false; }

  step(i: ChaseInput, world: ChaseWorld, dt: number): ChaseFrame {
    const tune = i.near ? WALK : RIDE, speed = Math.hypot(i.velocity[0], i.velocity[2]);
    this.t += dt;
    // it follows where the bike is going more than where it points, so a slide shows the bike side on
    const going = speed > 3 ? i.yaw + clamp(wrap(Math.atan2(i.velocity[0], i.velocity[2]) - i.yaw), -0.6, 0.6) : i.yaw;
    if (!this.placed) {
      this.placed = true;
      this.yaw = going;
      this.lastYaw = i.yaw;
      this.turn = this.side = this.roll = this.jolt = 0;
      this.boom = 1;
      this.orbit = [0, 0];
      this.idle = 9;
      this.distance = tune.distance[0];
      this.fov = tune.fov[0];
      this.height = tune.height;
      this.focus = add(i.at, [0, tune.height, 0]);
    }
    if (dt > 0) this.turn = damp(this.turn, clamp(wrap(i.yaw - this.lastYaw) / dt, -3, 3), 6, dt);
    this.lastYaw = i.yaw;
    if (!i.near || speed > 0.5) this.yaw = dampAngle(this.yaw, going, i.near ? 1.6 : lerp(3.2, 6.5, clamp01(speed / 25)), dt);

    // the look stick swings it round; let go and it settles back behind once you are moving
    const looking = Math.abs(i.look[0]) + Math.abs(i.look[1]) > 0.05;
    this.idle = looking ? 0 : this.idle + dt;
    if (looking) this.orbit = [wrap(this.orbit[0] + i.look[0] * 2.8 * dt), clamp(this.orbit[1] - i.look[1] * 1.8 * dt, rad(-18), rad(50))];
    else if (this.idle > 1.2 && speed > 2) this.orbit = [dampAngle(this.orbit[0], 0, 2.5, dt), damp(this.orbit[1], 0, 2.5, dt)];

    // speed stretches it: further back, lower angle, wider lens
    const s = i.fast * i.fast * (3 - 2 * i.fast);
    this.distance = damp(this.distance, lerp(...tune.distance, this.calm ? s * 0.4 : s), 2.5, dt);
    this.fov = damp(this.fov, lerp(...tune.fov, this.calm ? s * 0.2 : s), 3, dt);
    this.height = damp(this.height, tune.height, 4, dt);

    // follow the bike exactly along the ground, and smoothly up and down, so bumps move the bike and not the view
    const y = i.at[1] + this.height;
    this.focus = [i.at[0], clamp(damp(this.focus[1], y, 9, dt), y - 0.5, y + 0.5), i.at[2]];

    const yaw = this.yaw + this.orbit[0] + (i.lookBack ? Math.PI : 0), el = tune.elevation * lerp(1, 0.7, s) + this.orbit[1];
    const dir = ahead(yaw), flat = Math.cos(el) * this.distance;
    this.wish = add(add(this.focus, dir, -flat), [0, 1, 0], Math.sin(el) * this.distance);

    // in at once when something is in the way, back out slowly
    const clear = clamp01(world.clear);
    this.boom = clear < this.boom ? clear : damp(this.boom, clear, 2.5, dt);
    const pos = add(this.focus, sub(this.wish, this.focus), this.boom < 0.999 ? this.boom * WALL_GAP : 1);

    // over the brow of a hill: lift it until the line to the bike clears the ground
    for (const u of [0.25, 0.5, 0.75, 1]) {
      const gx = lerp(this.focus[0], pos[0], u), gz = lerp(this.focus[2], pos[2], u);
      pos[1] = Math.max(pos[1], this.focus[1] + (world.height(gx, gz) + GROUND_GAP - this.focus[1]) / u);
    }

    // look past the bike, and into the turn
    this.side = damp(this.side, i.lookBack || i.near ? 0 : clamp(this.turn * speed * 0.16, -3, 3), 3.5, dt);
    const look = add(add(this.focus, dir, i.near ? 1 : 2.5 + speed * 0.1), leftOf(yaw), this.side);

    this.roll = damp(this.roll, this.calm || i.lookBack ? 0 : i.lean * 0.16, 5, dt);
    this.jolt = Math.max(damp(this.jolt, 0, 5, dt), this.calm ? 0 : clamp01(i.jolt));
    const shake = this.calm ? 0 : i.rough * clamp01(speed / 18) * 0.03 + this.jolt * 0.12 + i.slide * 0.008;
    if (shake > 0) {
      const up = wave(this.t * 34, 2) * shake;
      // only upward and sideways, so the shake never dips it into the ground
      pos[1] += Math.abs(up);
      const across = leftOf(yaw);
      pos[0] += across[0] * wave(this.t * 29, 5) * shake * 0.6;
      pos[2] += across[2] * wave(this.t * 29, 5) * shake * 0.6;
      look[1] += up * 0.7;
    }
    return { pos, look, roll: this.roll, fov: this.fov };
  }
}
