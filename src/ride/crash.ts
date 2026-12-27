// When a knock is a crash. The physics reports impacts (docs/game/engine.md); one crash is several of them over a few
// steps, so they are added up over a moment and judged by how much of the bike's speed they took and from which side.
import type { Impact, Vec3 } from '../engine/physics/protocol';
import { add, ahead, clamp, clamp01, dot, length, scale } from './math';

export type Verdict = 'none' | 'wobble' | 'thrown';

/** the speed (m/s) a hit has to take from the bike, all at once, to throw the rider */
export const LIMITS = { head: 7.5, side: 5.5, under: 9 } as const;
/** a hit this share of the limit shakes the bars */
const WOBBLE = 0.35;
/** seconds a hit keeps counting */
const MEMORY = 0.08;
/** fastest a thrown fox leaves the bike, m/s: enough to be a stunt, short enough to stay near it */
const MAX_THROW = 15;

export class CrashJudge {
  private hit: Vec3 = [0, 0, 0];
  /** what the last call worked out, 0..1 of a throw */
  severity = 0;

  /**
   * One frame's impacts for a vehicle of `mass` facing `yaw`. `tough` scales the limits (feels.ts); `armed` false (just
   * mounted, already off) never throws.
   */
  judge(impacts: Impact[], mass: number, yaw: number, tough: number, dt: number, armed = true): Verdict {
    this.hit = scale(this.hit, Math.exp(-dt / MEMORY));
    if (!impacts.length) { this.severity = 0; return 'none'; } // it was judged when it landed
    for (const i of impacts) this.hit = add(this.hit, i.normal, i.impulse / mass);
    const taken = length(this.hit);
    if (taken < 1e-3) return 'none';
    const n = scale(this.hit, 1 / taken), front = Math.abs(dot(n, ahead(yaw))), under = clamp01(n[1]);
    // from the front, the side or below: blended by which way the hit pushed
    const limit = tough * (LIMITS.under * under * under + (1 - under * under) * (LIMITS.side + (LIMITS.head - LIMITS.side) * front));
    this.severity = taken / limit;
    if (!armed) return 'none';
    if (this.severity >= 1) { this.hit = [0, 0, 0]; return 'thrown'; }
    return this.severity >= WOBBLE ? 'wobble' : 'none';
  }

  reset() { this.hit = [0, 0, 0]; this.severity = 0; }
}

/** How the fox leaves the bike: on with the speed it had before the hit, up and over, tumbling the way it was going. */
export function throwOff(before: Vec3): { velocity: Vec3; spin: Vec3 } {
  const v = Math.hypot(before[0], before[2]), k = v > 0 ? Math.min(v * 0.75, MAX_THROW) / v : 0;
  const up = clamp(1.8 + v * 0.13 + Math.max(0, before[1]) * 0.5, 1.8, 5);
  // turning about up × travel pitches the head forward
  const w = Math.min(8, v * 0.4), dx = v > 0 ? before[0] / v : 0, dz = v > 0 ? before[2] / v : 0;
  return { velocity: [before[0] * k, up, before[2] * k], spin: [dz * w, 0, -dx * w] };
}
