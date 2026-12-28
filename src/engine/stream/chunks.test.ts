import { describe, expect, it } from 'bun:test';
import countyJson from '../../../data/county/county.json';
import rulesJson from '../../../data/county/rules.json';
import surfacesJson from '../../../data/surfaces.json';
import type { County, Rules, SurfaceTable } from '../county/types';
import { buildWorld } from '../county/world';
import { chunkGrid, DETAIL, planChunks, TILE } from './chunks';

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
