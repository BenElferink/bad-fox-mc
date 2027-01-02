// NOT RUN YET (2026-12-28): written while the machine was taken; tools/play/saltmarsh.sh's `test` step runs it first.
// The modelled close-ups: which level each is drawn at, in what paint, and that one takes over from the code-built one
// on the same spot. The files themselves are looked at in the proof shots.
import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import manifest from '../../engine/assets.json';
import { redtail } from '../../engine/county/redtail';
import { kitOf } from '../kit';
import { CLOSE_TIERS, CLOSEUPS, GEAR, isPublished, VEHICLE_MODELS, WILD } from '../kit/closeups';
import { buildKit, type Params } from '../kit/kit';
import { rgb, triangles } from '../kit/shape';
import { SignSheet } from '../kit/signs';
import { PAINTS, ROAD_DIRT } from '../kit/vehicles';
import { CELL, DistrictBuilder, LEVELS } from '../layout/build';
import { chooseLevels, ITEM, matrixOf, NONE, type Steps } from '../layout/choose';
import { layout } from './layout';

setDefaultTimeout(60000);
const world = redtail(), files = new Set(CLOSEUPS), code = new DistrictBuilder(world, layout), modelled = new DistrictBuilder(world, layout, files);
const vehicles = code.resolved.placements.filter((p) => p.kit === 'vehicle');
// the most each may have (tools/art/blender/vehicle_shape.py, BUDGET)
const COST: Record<string, number[]> = { vehicle_car: [10500, 2900, 700], vehicle_hatch: [10500, 2900, 700], vehicle_pickup: [10500, 2900, 700], vehicle_van: [11500, 2900, 700] };
const steps = (tier: 'desktop' | 'phone', cost = COST.vehicle_car): Steps => ({ until: CLOSE_TIERS[tier].vehicles, cost, floor: 2 });
const fresh = (n: number) => new Int8Array(n).fill(NONE);

describe('the level a modelled vehicle is drawn at', () => {
  it('goes by distance, and a phone never draws the closest one', () => {
    const d = [1, 13, 15, 39, 41, 250], desk = fresh(6), phone = fresh(6);
    chooseLevels(6, d, () => steps('desktop'), 1e9, desk);
    chooseLevels(6, d, () => steps('phone'), 1e9, phone);
    expect([...desk]).toEqual([0, 0, 1, 1, 2, 2]);
    expect([...phone]).toEqual([1, 1, 1, 2, 2, 2]);
  });
  it('does not flicker at the distance where it changes', () => {
    const l = fresh(1), at = (d: number) => { chooseLevels(1, [d], () => steps('desktop'), 1e9, l); return l[0]; };
    expect([13, 14.5, 16.5, 15, 13.5].map(at)).toEqual([0, 0, 1, 1, 0]);
  });
  it('keeps the detail for the nearest when the cap is reached, and stays under it', () => {
    const d = Array.from({ length: 12 }, (_, i) => 12 - i), l = fresh(12), most = 50000, spent = chooseLevels(12, d, () => steps('desktop'), most, l);
    expect(spent).toBeLessThanOrEqual(most);
    expect(spent).toBe([...l].reduce((a, k) => a + COST.vehicle_car[k], 0));
    expect(l[11]).toBe(0);
    for (let i = 1; i < 12; i++) expect(l[i]).toBeLessThanOrEqual(l[i - 1]);
  });
  it('drops what is past its last level, and never pushes a thing near by out of sight', () => {
    const thing: Steps = { until: [20, 60, 90], cost: [6000, 200, 0], floor: 1 }, l = fresh(4);
    expect(chooseLevels(4, [5, 10, 70, 95], () => thing, 6500, l)).toBe(6200);
    expect([...l]).toEqual([0, 1, 2, NONE]);
  });
  for (const tier of ['desktop', 'phone'] as const) it(`stays under the cap beside every parked vehicle of the town (${tier})`, () => {
    const { most } = CLOSE_TIERS[tier], reach = tier === 'phone' ? 0.55 : 1, of = vehicles.map((v) => steps(tier, COST[kitOf('vehicle').closeup!(v.p).model]));
    let worst = 0;
    for (const at of vehicles) {
      // (those in cells at level 0, as far out as a cell may still be there: attach.ts)
      const near = vehicles.flatMap((v, i) => (['x', 'z'] as const).reduce((a, k) => Math.hypot(a, Math.max(0, Math.abs(at[k] - (Math.floor(v[k] / CELL) + 0.5) * CELL) - CELL / 2)), 0) < (LEVELS[1] + 12) * reach ? [i] : []);
      const l = fresh(near.length), spent = chooseLevels(near.length, near.map((i) => Math.hypot(vehicles[i].x - at.x, vehicles[i].z - at.z)), (i) => of[near[i]], most.vehicle, l);
      worst = Math.max(worst, spent);
      expect(l[near.findIndex((i) => vehicles[i] === at)]).toBe(tier === 'phone' ? 1 : 0);
    }
    expect(worst).toBeLessThanOrEqual(most.vehicle);
  });
});

/** the colour under the dirt, if `c` is `hex` dirtied by some amount (kit/shape.ts, weather) */
function under(c: number[], hex: string) {
  const paint = rgb(hex), to = rgb(ROAD_DIRT.toward!).map((v) => v * 0.8), k = c.map((v, i) => (v - paint[i]) / (to[i] - paint[i]));
  return k.every((v) => Math.abs(v - k[0]) < 1e-3 && v > -1e-3 && v < 0.76);
}

describe('a modelled vehicle and the code-built one it stands in for', () => {
  const sheet = new SignSheet(), vehicle = kitOf('vehicle');
  it('wear the same paint, one of the ten, and are the same kind', () => {
    for (const { p } of vehicles) {
      const c = vehicle.closeup!(p), kind = Object.entries(VEHICLE_MODELS).find(([, m]) => m === c.model)![0];
      for (const lod of [0, 1] as const) {
        const body = buildKit(vehicle, p, lod, sheet).find((q) => q.mat === 'gloss')!;
        expect(under([...body.color.slice(0, 3)], c.tint!) ? 'same' : `${JSON.stringify(p)} is not ${c.tint}`).toBe('same');
      }
      if (typeof p.kind === 'string') expect(kind).toBe(p.kind);
      if (!p.tint) expect(PAINTS).toContain(c.tint!);
    }
    expect(new Set(Array.from({ length: 200 }, (_, i) => vehicle.closeup!({ seed: i + 1 }).tint)).size).toBe(PAINTS.length);
  });
  it('carry the same lettering and load', () => {
    const extra = (p: Params) => { const m = modelled.cell(cellOf(vehicles.find((v) => v.p === p)!), 0); return m.parts; };
    const named = vehicles.filter((v) => typeof v.p.name === 'string');
    expect(named.length).toBeGreaterThan(2);
    for (const v of named) expect(extra(v.p).some((q) => q.mat === 'signs')).toBe(true);
  });
  it('stand on the same spot, leaning the same way', () => {
    // each point of a code-built one, set down by the modelled one's matrix, is a point of the merged cell
    const leaning = [...vehicles].sort((a, b) => Math.hypot(...(b.tilt ?? [0, 0])) - Math.hypot(...(a.tilt ?? [0, 0]))).slice(0, 5);
    expect(Math.hypot(...leaning[0].tilt!)).toBeGreaterThan(0.01);
    for (const v of leaning) {
      const near = modelled.cell(cellOf(v), 0), far = code.cell(cellOf(v), 0), items = near.close.find((c) => c.model === vehicle.closeup!(v.p).model)!.items;
      const at = Array.from({ length: items.length / ITEM }, (_, i) => i * ITEM).find((i) => Math.hypot(items[i] - v.x, items[i + 2] - v.z) < 0.01)!;
      const m: number[] = [], P = buildKit(vehicle, v.p, 0, sheet).find((q) => q.mat === 'gloss')!.position, all = far.parts.find((q) => q.mat === 'gloss')!.position;
      matrixOf(items, at, m);
      for (let i = 0; i < P.length; i += Math.ceil(P.length / 60) * 3) {
        const [x, y, z] = [0, 1, 2].map((r) => m[r] * P[i] + m[4 + r] * P[i + 1] + m[8 + r] * P[i + 2] + m[12 + r]);
        let off = Infinity;
        for (let j = 0; j < all.length; j += 3) off = Math.min(off, Math.hypot(all[j] + far.x - x, all[j + 1] - y, all[j + 2] + far.z - z));
        expect(off).toBeLessThan(0.002);
      }
    }
  });
  it('are never both there, and never neither', () => {
    let handed = 0;
    for (const key of new Set(vehicles.map(cellOf))) {
      const with0 = modelled.cell(key, 0), n = with0.close.reduce((a, c) => a + c.items.length / ITEM, 0);
      handed += n;
      if (n) expect(triangles(with0.parts)).toBeLessThan(triangles(code.cell(key, 0).parts));
      expect(code.cell(key, 0).close).toEqual([]);
      expect(modelled.cell(key, 1).close).toEqual([]);
    }
    expect(handed).toBe(vehicles.length);
  });
});

describe('the scanned things and plants', () => {
  it('are looked up as the manifest names them', () => {
    expect(isPublished({ 'models/fire_hydrant': {} }, 'fire_hydrant')).toBe(true);
    expect(isPublished({ fire_hydrant: {} }, 'fire_hydrant')).toBe(false);
    // (and no file of the real one goes by an id alone)
    expect(Object.keys(manifest.files).filter((k) => CLOSEUPS.includes(k))).toEqual([]);
    expect(Object.keys(manifest.files).some((k) => k.startsWith('models/'))).toBe(true);
  });
  it('all stand somewhere in the town', () => {
    const used = new Set([...code.resolved.placements.filter((p) => p.kit === 'gear').map((p) => p.p.model), ...layout.scatters.flatMap((s) => s.kits.filter((k) => k.kit === 'wild').map((k) => k.p!.model))]);
    expect([...Object.keys(GEAR), ...Object.keys(WILD)].filter((id) => !used.has(id))).toEqual([]);
    expect(used.size).toBe(21);
  });
  it('are drawn by themselves where their file is there, and in code where it is not', () => {
    const at = code.resolved.placements.find((p) => p.p.model === 'hand_truck')!, [ix, iz] = [Math.floor(at.x / (CELL * 2)), Math.floor(at.z / (CELL * 2))];
    const own = (b: DistrictBuilder) => b.chunk(ix, iz).models.filter((m) => m.closeup).map((m) => m.closeup!.model);
    expect(own(new DistrictBuilder(world, layout, files))).toContain('hand_truck');
    expect(own(new DistrictBuilder(world, layout))).toEqual([]);
  });
});

function cellOf(p: { x: number; z: number }) { return `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`; }
