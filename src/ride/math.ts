// Small maths shared by the ride code. No three.js, so the rules run in tests and workers as they are.
import type { Pose, Vec3 } from '../engine/physics/protocol';

export const G = 9.81;
export const TAU = Math.PI * 2;
export const rad = (deg: number) => (deg * Math.PI) / 180;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const clamp01 = (v: number) => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** eases `from` toward `to` at `rate` per second, the same at any frame rate */
export const damp = (from: number, to: number, rate: number, dt: number) => to + (from - to) * Math.exp(-rate * dt);
/** moves `from` toward `to` by at most `step` */
export const toward = (from: number, to: number, step: number) => from + clamp(to - from, -step, step);
/** an angle in -π..π */
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const dampAngle = (from: number, to: number, rate: number, dt: number) => wrap(from + wrap(to - from) * (1 - Math.exp(-rate * dt)));

export const add = (a: Vec3, b: Vec3, k = 1): Vec3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);

/** a vector turned by a quaternion (x y z w) */
export function rotate(q: Pose['q'], v: Vec3): Vec3 {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + y * tz - z * ty, vy + w * ty + z * tx - x * tz, vz + w * tz + x * ty - y * tx];
}
/** the turn `b`, then the turn `a` */
export const times = ([ax, ay, az, aw]: Pose['q'], [bx, by, bz, bw]: Pose['q']): Pose['q'] => [
  aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz,
];
/** which way a pose faces on the ground: 0 along +Z, growing to the left (+X) */
export const yawOf = (q: Pose['q']) => {
  const f = rotate(q, [0, 0, 1]);
  return Math.atan2(f[0], f[2]);
};
export const yawQuat = (yaw: number): Pose['q'] => [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
/** a turn `t` of the way from `a` to `b`, the short way round; for small gaps, where a slerp looks the same */
export const blend = (a: Pose['q'], b: Pose['q'], t: number): Pose['q'] => {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  const [x, y, z, w] = a.map((v, n) => lerp(v, b[n] * s, t)), n = Math.hypot(x, y, z, w) || 1;
  return [x / n, y / n, z / n, w / n];
};
/** unit vectors on the ground for a yaw: ahead, and to the left */
export const ahead = (yaw: number): Vec3 => [Math.sin(yaw), 0, Math.cos(yaw)];
export const leftOf = (yaw: number): Vec3 => [Math.cos(yaw), 0, -Math.sin(yaw)];
/** smooth, repeatable noise in -1..1 */
export const wave = (t: number, seed = 0) => (Math.sin(t * 1.0 + seed) + Math.sin(t * 1.73 + seed * 2.1) + Math.sin(t * 2.91 + seed * 3.7)) / 3;
