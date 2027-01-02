// When a knock is a crash. The physics reports impacts (docs/game/engine.md); one crash is several of them over a few
// steps, so they are added up over a moment and judged by how much of the bike's speed they took and from which side.
import { STEP, type Impact, type Vec3 } from '../engine/physics/protocol';
import { RIDER_KG } from './bikes';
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

/** the part of its speed a bike of `mass` loses by knocking down a fox on foot */
export const foxShare = (mass: number) => RIDER_KG / (mass + RIDER_KG);
/** a bike closing on a fox on foot this fast knocks it down and rides on, m/s; slower, it just stops against it */
export const RUN_OVER = 4;
/** a hit on a fox on foot this hard knocks it down, N·s: the lightest bike at RUN_OVER is just past it */
export const KNOCKDOWN = 250;
/** a hit's impulse as the speed of what struck: about a bike and its rider, kg (the physics does not say what it weighs) */
const STRIKER_KG = 300;
/** how fast a fox on foot is struck, from the impact's report on whatever hit it */
export function struckBy(i: Impact): Vec3 {
  const flat = Math.hypot(i.normal[0], i.normal[2]) || 1, v = clamp(i.impulse / STRIKER_KG, 3, MAX_THROW / 0.75);
  return [(-i.normal[0] / flat) * v, 0, (-i.normal[2] / flat) * v]; // the normal points from the fox to the bike
}

/** One frame's impacts by the step they came from: the physics reports what it hits once a step, so the same thing again is a later one. */
function bySteps(impacts: Impact[]): Impact[][] {
  const steps: Impact[][] = [];
  let seen = new Set<string>();
  for (const i of impacts) {
    const what = JSON.stringify(i.hit);
    if (!steps.length || seen.has(what)) { steps.push([]); seen = new Set(); }
    seen.add(what);
    steps[steps.length - 1].push(i);
  }
  return steps;
}

export class CrashJudge {
  private hit: Vec3 = [0, 0, 0];
  /** what the last call worked out, 0..1 of a throw */
  severity = 0;

  /**
   * One frame's impacts for a vehicle of `mass` facing `yaw`. `tough` scales the limits (feels.ts); `armed` false (just
   * mounted, already off) never throws.
   */
  judge(impacts: Impact[], mass: number, yaw: number, tough: number, dt: number, armed = true): Verdict {
    // a frame that took long brings many steps at once: each fades before the next, as it would have frame by frame, so
    // leaning on a wall through a hitch is no crash, and a crash in the middle of one still is
    const steps = bySteps(impacts), fox = foxShare(mass);
    this.hit = scale(this.hit, Math.exp(-Math.max(0, dt - Math.max(0, steps.length - 1) * STEP) / MEMORY));
    this.severity = 0; // without a new one: it was judged when it landed
    steps.forEach((step, k) => {
      if (k) this.hit = scale(this.hit, Math.exp(-STEP / MEMORY));
      // a fox on foot stands in the physics like a post, but it only weighs what a fox weighs
      for (const i of step) this.hit = add(this.hit, i.normal, (i.impulse / mass) * (i.hit.kind === 'walker' ? fox : 1));
      this.severity = Math.max(this.severity, this.weigh(yaw, tough));
    });
    if (!armed) return 'none';
    if (this.severity >= 1) { this.hit = [0, 0, 0]; return 'thrown'; }
    return this.severity >= WOBBLE ? 'wobble' : 'none';
  }

  /** what has added up by now, 1 being a throw */
  private weigh(yaw: number, tough: number) {
    const taken = length(this.hit);
    if (taken < 1e-3) return 0;
    const n = scale(this.hit, 1 / taken), front = Math.abs(dot(n, ahead(yaw))), under = clamp01(n[1]);
    // from the front, the side or below: blended by which way the hit pushed
    const limit = tough * (LIMITS.under * under * under + (1 - under * under) * (LIMITS.side + (LIMITS.head - LIMITS.side) * front));
    return taken / limit;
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
