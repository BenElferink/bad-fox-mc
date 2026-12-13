import { describe, expect, it } from 'vitest';
import countyJson from '../../../data/county/county.json';
import rulesJson from '../../../data/county/rules.json';
import surfacesJson from '../../../data/surfaces.json';
import assetsJson from '../assets.json';
import { checkCounty, CountyDataError } from './load';
import type { County, Rules, SurfaceTable } from './types';
import { buildWorld } from './world';

const county = countyJson as unknown as County, rules = rulesJson as unknown as Rules, surfaces = surfacesJson as unknown as SurfaceTable;
const textures = new Set(Object.keys((assetsJson as { files: Record<string, unknown> }).files).filter((k) => k.startsWith('tex/')).map((k) => k.split('/')[1]));
const world = buildWorld(checkCounty(county, rules, surfaces, textures), rules, surfaces);
const road = (id: string) => world.roads.find((r) => r.id === id)!;
const mid = (id: string) => {
  const r = road(id), i = Math.floor(r.pts.length / 2);
  return { r, i, x: r.pts[i][0], z: r.pts[i][1] };
};

describe('county data', () => {
  it('Redtail County passes the checks, with every texture in the art manifest', () => {
    expect(() => checkCounty(county, rules, surfaces, textures)).not.toThrow();
  });
  it('names the problem and where it is', () => {
    const broken = structuredClone(county);
    broken.districts[0].offroad = 'lava';
    broken.roads[0].to = 'nowhere';
    const r2 = structuredClone(rules);
    r2.roadClasses.highway.surface = undefined;
    try {
      checkCounty(broken, r2, surfaces);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(CountyDataError);
      const p = (e as CountyDataError).problems.join('\n');
      expect(p).toContain('county.districts.saltmarsh.offroad: unknown surface "lava"');
      expect(p).toContain('county.roads.r9_forks_w.to: unknown node nowhere');
      expect(p).toContain('rules.roadClasses.highway.surface: unknown surface undefined');
    }
  });
});

describe('surface grip comes from data', () => {
  it('every road class and district resolves to a surface with a grip', () => {
    for (const [id, c] of Object.entries(rules.roadClasses)) if (id !== 'offroad') expect(surfaces.surfaces[c.surface!].grip, id).toBeGreaterThan(0);
    for (const d of county.districts) expect(surfaces.surfaces[d.offroad].grip, d.id).toBeGreaterThan(0);
  });
  it('a road is its class surface; off it, the district, beach, marsh or wash decides', () => {
    const h = mid('r9_forks_w');
    expect(world.ground(h.x, h.z).surface).toBe('asphalt');
    const dirt = world.roads.find((r) => r.class === 'dirt')!;
    const p = dirt.pts[Math.floor(dirt.pts.length / 2)];
    expect(world.ground(p[0], p[1]).surface).toBe('dirt');
    expect(world.ground(2400, 1200).surface).toBe('desert'); // open desert in Dry Wash
    expect(world.ground(-1850, -470).surface).toMatch(/marsh_mud|water/); // the salt marsh
    expect(world.ground(-2235, 60).surface).toBe('sand'); // the beach, 25 m from the sea
    expect(world.ground(-2100, 60).surface).toBe('dry_grass'); // inland of it
  });
  it('changing the data changes the grip, with no code change', () => {
    const s2 = structuredClone(surfaces);
    s2.surfaces.asphalt.grip = 0.3;
    const r2 = structuredClone(rules);
    r2.roadClasses.highway.surface = 'gravel';
    const w2 = buildWorld(county, r2, s2);
    const h = mid('r9_forks_w');
    expect(w2.ground(h.x, h.z).surface).toBe('gravel');
    const m = mid(world.roads.find((r) => r.class === 'main')!.id);
    expect(s2.surfaces[w2.ground(m.x, m.z).surface].grip).toBe(0.3);
  });
});

describe('the ground', () => {
  it('is deterministic', () => {
    const w2 = buildWorld(county, rules, surfaces);
    for (const [x, z] of [[0, 0], [-1200, 300], [2100, 500], [1500, -1200]]) expect(w2.height(x, z)).toBe(world.height(x, z));
  });
  it('has the sea below sea level and its beach above', () => {
    expect(world.height(-2500, 0)).toBeLessThan(-5);
    expect(world.ground(-2500, 0).water?.id).toBe('sea');
    expect(world.height(-1900, 200)).toBeGreaterThan(0);
  });
  it('carves the river below its banks, falling toward the sea', () => {
    const up = world.waterLevel('river', 1900, -1500), down = world.waterLevel('river', -1600, -480);
    expect(up).toBeGreaterThan(down);
    expect(down).toBeGreaterThanOrEqual(0);
    expect(world.height(800, -950)).toBeLessThan(world.waterLevel('river', 800, -950));
    expect(world.height(800, -950 + 120)).toBeGreaterThan(world.waterLevel('river', 800, -950));
  });
  it('raises the mesas from their landmarks', () => {
    const m = county.landmarks.find((l) => l.id === 'mesa_1')!;
    expect(world.height(m.x, m.z) - world.height(m.x + m.r! * 2.4, m.z)).toBeGreaterThan(m.h! * 0.7);
  });
  it('grades the ground to every road, and roads meet at their junctions at one height', () => {
    for (const r of world.roads) {
      const i = Math.floor(r.pts.length / 2);
      if (r.bridge[i]) continue;
      expect(Math.abs(world.height(r.pts[i][0], r.pts[i][1]) - (r.y[i] - 0.12)), r.id).toBeLessThan(0.05);
    }
    const ends = new Map<string, number[]>();
    for (const r of world.roads) {
      ends.set(r.from, [...(ends.get(r.from) ?? []), r.y[0]]);
      ends.set(r.to, [...(ends.get(r.to) ?? []), r.y[r.y.length - 1]]);
    }
    for (const [node, ys] of ends) expect(Math.max(...ys) - Math.min(...ys), node).toBeLessThan(1e-9);
  });
  it('lifts bridges over the river, leaving the water open beneath', () => {
    const r = road('iron_bridge_n');
    const i = r.bridge.findIndex(Boolean);
    expect(i).toBeGreaterThanOrEqual(0);
    const [x, z] = r.pts[i], lv = world.waterLevel('river', x, z);
    expect(r.y[i]).toBeGreaterThanOrEqual(lv + 3.9);
    expect(world.ground(x, z).surface).toBe('asphalt');
    expect(world.height(x, z)).toBeLessThan(lv);
  });
  it('keeps every road within its class grade (rules.json)', () => {
    for (const r of world.roads)
      for (let i = 1; i < r.pts.length; i++) {
        const run = r.cum[i] - r.cum[i - 1];
        expect(Math.abs(r.y[i] - r.y[i - 1]), `${r.id} at ${Math.round(r.cum[i])} m`).toBeLessThanOrEqual(r.cls.grade! * run + 1e-6);
      }
  });
});
