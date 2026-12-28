// Which level of detail each modelled close-up is drawn at, and where: plain numbers, no three.js (layout/closeups.ts
// draws them, the test checks them). An item is ITEM floats: x y z, yaw, scale, tilt along its x and z, and its paint.
import type { Placement } from './place';
import { rgb } from '../kit/shape';

export const ITEM = 10;
/** beyond its last level: not drawn */
export const NONE = -1;

export interface Steps {
  /** each level is drawn to this distance, metres, nearest first (0: never) */
  until: readonly number[];
  /** each level's triangles */
  cost: readonly number[];
  /** the least detailed level the triangle cap may push one to while it is near */
  floor: number;
}

/** a level once drawn stays for this much longer, metres, so none flickers between two */
const STAY = 2;

/**
 * Picks a level for each of `n` items by its distance, then keeps the whole within `most` triangles: the nearest get
 * the detail their distance asks for, and those the cap leaves out get the next level down. `level` holds what each
 * had before (NONE: nothing) and gets the answer. Returns the triangles drawn.
 */
export function chooseLevels(n: number, dist: ArrayLike<number>, steps: (i: number) => Steps, most: number, level: Int8Array): number {
  let spent = 0;
  const near: number[] = [];
  for (let i = 0; i < n; i++) {
    const { until, cost, floor } = steps(i), was = level[i];
    let k = 0;
    while (k < until.length && dist[i] >= until[k] + (until[k] > 0 && was !== NONE && was <= k ? STAY : 0)) k++;
    level[i] = k < until.length ? k : NONE;
    if (level[i] === NONE) continue;
    spent += cost[Math.max(k, floor)];
    if (k < floor) near.push(i);
  }
  near.sort((a, b) => dist[a] - dist[b]);
  for (const i of near) {
    const { cost, floor } = steps(i), rest = spent - cost[floor];
    while (level[i] < floor && rest + cost[level[i]] > most) level[i]++;
    spent = rest + cost[level[i]];
  }
  return spent;
}

/** an item for a placement of the layout; its paint in linear light */
export function itemOf(p: Pick<Placement, 'x' | 'y' | 'z' | 'yaw' | 'tilt'>, tint = '#ffffff', scale = 1): number[] {
  const [tx, tz] = p.tilt ?? [0, 0];
  return [p.x, p.y, p.z, p.yaw, scale, tx, tz, ...rgb(tint)];
}

/** where the item at `i` stands, as a matrix (column by column): exactly how build.ts lays the code-built one, which
 * leans by raising each point by the slope under it, so no wheel or roof moves when one takes over from the other */
export function matrixOf(items: ArrayLike<number>, i: number, out: { [k: number]: number }, o = 0) {
  const s = items[i + 4], c = Math.cos(items[i + 3]) * s, n = Math.sin(items[i + 3]) * s;
  out[o] = c; out[o + 1] = items[i + 5] * s; out[o + 2] = -n; out[o + 3] = 0;
  out[o + 4] = 0; out[o + 5] = s; out[o + 6] = 0; out[o + 7] = 0;
  out[o + 8] = n; out[o + 9] = items[i + 6] * s; out[o + 10] = c; out[o + 11] = 0;
  out[o + 12] = items[i]; out[o + 13] = items[i + 1]; out[o + 14] = items[i + 2]; out[o + 15] = 1;
}
