import { describe, expect, it } from 'bun:test';
import countyJson from '../../../data/county/county.json';
import rulesJson from '../../../data/county/rules.json';
import surfacesJson from '../../../data/surfaces.json';
import type { County, Rules, SurfaceTable } from '../county/types';
import { buildWorld } from '../county/world';
import { SHADOW_DEPTH, SUN_DISTANCE, sunDir, sunlitEl } from '../look/light';
import { chunkGrid, DETAIL, planChunks, REPLAN, SHADOW_EXTENT, TILE } from './chunks';

const county = countyJson as unknown as County;
const world = buildWorld(county, rulesJson as unknown as Rules, surfacesJson as unknown as SurfaceTable);

describe('chunk plan', () => {
  const focus: [number, number] = [-500, 0];
  const plan = planChunks(world, focus);
  const at = new Map(plan.map((c) => [c.key, c]));
  it('covers the whole grid once', () => {
    const g = chunkGrid(world);
    expect(plan.length).toBe((g.ix1 - g.ix0) * (g.iz1 - g.iz0));
    expect(at.size).toBe(plan.length);
  });
  it('is finest near the focus and coarser away from it', () => {
    const near = at.get(`${Math.floor(focus[0] / TILE)},${Math.floor(focus[1] / TILE)}`)!;
    expect(near.cells).toBe(64);
    for (const c of plan) {
      const d = Math.hypot((c.ix + 0.5) * TILE - focus[0], (c.iz + 0.5) * TILE - focus[1]);
      expect(c.cells).toBeGreaterThanOrEqual(DETAIL.find((r) => d < r.within)!.cells);
    }
  });
  it('keeps every mesa chunk finest', () => {
    for (const m of county.landmarks.filter((l) => l.kind === 'mesa')) expect(at.get(`${Math.floor(m.x / TILE)},${Math.floor(m.z / TILE)}`)!.cells).toBe(64);
  });
  it("names each coarser neighbour's step, and only those", () => {
    for (const c of plan)
      for (const [side, dx, dz] of [['n', 0, -1], ['s', 0, 1], ['w', -1, 0], ['e', 1, 0]] as const) {
        const o = at.get(`${c.ix + dx},${c.iz + dz}`);
        if (!o) continue; // past the grid's edge: the horizon mesh, not a chunk
        expect(c.coarser[side]).toBe(o && o.cells < c.cells ? TILE / o.cells : undefined);
      }
  });
});

// Can the sun's shadow area, which follows the rider, ever hold an edge where the ground's detail changes? There a skirt
// hangs, and while a new plan streams in, a tile of the last plan can meet a tile of the new one out of step: the step
// and its skirt cast a thin straight shadow line along the edge. The answer pinned here: no, while the rider stays
// within `margin` metres past the replanning distance of the plan's focus (the time the near chunks take to arrive).
describe('the shadow area and the detail rings', () => {
  // foci along every road, 150 m apart (where the rider goes)
  const foci: [number, number][] = [];
  for (const r of world.roads)
    for (let s = 0; s < r.length; s += 150) {
      const i = Math.max(0, r.cum.findIndex((c) => c >= s) - 1), [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1] ?? r.pts[i];
      const t = r.cum[i + 1] > r.cum[i] ? (s - r.cum[i]) / (r.cum[i + 1] - r.cum[i]) : 0;
      foci.push([ax + (bx - ax) * t, az + (bz - az) * t]);
    }

  // the nearest edge between tiles of different detail, from the plan's own focus
  const nearestChange = (f: [number, number]) => {
    const at = new Map(planChunks(world, f).map((c) => [c.key, c.cells]));
    let best = Infinity;
    const seg = (x0: number, z0: number, x1: number, z1: number) => {
      const dx = x1 - x0, dz = z1 - z0, t = Math.max(0, Math.min(1, ((f[0] - x0) * dx + (f[1] - z0) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.hypot(x0 + dx * t - f[0], z0 + dz * t - f[1]));
    };
    for (const [k, cells] of at) {
      const [ix, iz] = k.split(',').map(Number), x = ix * TILE, z = iz * TILE;
      const e = at.get(`${ix + 1},${iz}`), s = at.get(`${ix},${iz + 1}`);
      if (e !== undefined && e !== cells) seg(x + TILE, z, x + TILE, z + TILE);
      if (s !== undefined && s !== cells) seg(x, z + TILE, x + TILE, z + TILE);
    }
    return best;
  };

  // the farthest ground point the shadow camera holds, from its centre (its box: the extent across the sun, its depth
  // along it, over the county's own ground; sloping ground stretches it along the sun's azimuth)
  // (the sun the game draws: Sunlit raises the county's own)
  const sun = sunDir({ ...county.light, sun: { ...county.light.sun, el: sunlitEl(county.light.sun.el) } });
  const fwd = [-sun.x, -sun.y, -sun.z], right = [-fwd[2], 0, fwd[0]];
  const rl = Math.hypot(right[0], right[2]);
  right[0] /= rl; right[2] /= rl;
  const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  const reach = (c: [number, number], e: number) => {
    const h0 = world.height(...c), span = e / sun.y + 120;
    let far = 0;
    for (let dz = -span; dz <= span; dz += 8)
      for (let dx = -span; dx <= span; dx += 8) {
        const dy = world.height(c[0] + dx, c[1] + dz) - h0;
        const r = dx * right[0] + dy * right[1] + dz * right[2], u = dx * up[0] + dy * up[1] + dz * up[2];
        const d = dx * fwd[0] + dy * fwd[1] + dz * fwd[2] + SUN_DISTANCE;
        if (Math.abs(r) <= e && Math.abs(u) <= e && d >= SHADOW_DEPTH.near && d <= SHADOW_DEPTH.far) far = Math.max(far, Math.hypot(dx, dz));
      }
    // (a sample every 8 m: the true edge is at most a sample's diagonal farther)
    return far + 8 * Math.SQRT2;
  };

  it('keeps every edge where the detail changes at least the finest ring less half a tile\'s diagonal from the focus', () => {
    const clear = DETAIL[0].within - (TILE / 2) * Math.SQRT2;
    let worst = Infinity;
    for (const f of foci.filter((_, i) => i % 6 === 0)) worst = Math.min(worst, nearestChange(f));
    expect(worst).toBeGreaterThanOrEqual(clear);
  });

  for (const tier of ['desktop', 'phone'] as const)
    it(`${tier}: the shadow area stays inside the finest tiles, with room to spare past the replanning distance`, () => {
      const e = SHADOW_EXTENT[tier], clear = DETAIL[0].within - (TILE / 2) * Math.SQRT2;
      let far = 0;
      for (const f of foci.filter((_, i) => i % 4 === 0)) far = Math.max(far, reach(f, e));
      // the rider may stand REPLAN from the plan's focus before a new plan is made, and goes on while it streams in
      const margin = clear - REPLAN - far;
      console.log(`${tier}: shadow reach ${far.toFixed(0)} m, edges at ${clear.toFixed(0)} m, margin ${margin.toFixed(0)} m`);
      expect(margin).toBeGreaterThan(0);
    }, 60_000);
});
