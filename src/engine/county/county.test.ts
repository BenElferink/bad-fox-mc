import { describe, expect, it } from 'bun:test';
import countyJson from '../../../data/county/county.json';
import rulesJson from '../../../data/county/rules.json';
import surfacesJson from '../../../data/surfaces.json';
import assetsJson from '../assets.json';
import { checkCounty, CountyDataError } from './load';
import { polylineNearest, polySigned } from './geom';
import type { County, Rules, SurfaceTable } from './types';
import { groundTile, horizonGround, junctions, roadMeshes, tileHeight } from './mesh';
import { BED, buildWorld, lineLevels, lineTaper, SHOULDER } from './world';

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
  it('rejects data that would quietly break the ground: bad landmarks, wrong water shapes, duplicate ids, missing light', () => {
    const broken = structuredClone(county);
    const mesa = broken.landmarks.find((l) => l.kind === 'mesa')!;
    delete (mesa as { x?: number }).x;
    const river = broken.water.find((w) => w.kind === 'river')!;
    river.width = 0;
    broken.water.push({ id: 'pond', name: 'Pond', kind: 'pond' as never, polygon: [[0, 0], [10, 0], [0, 10]] });
    broken.nodes.push({ ...broken.nodes[0] });
    delete (broken.light as { fog?: unknown }).fog;
    const p = (() => {
      try {
        checkCounty(broken, rules, surfaces);
      } catch (e) {
        return (e as CountyDataError).problems.join('\n');
      }
      return '';
    })();
    expect(p).toContain(`county.landmarks.${mesa.id}: needs x and z`);
    expect(p).toContain('county.water.river: a river needs a line of 2 or more [x, z] points and a width > 0');
    expect(p).toContain('county.water.pond.kind: unknown water kind "pond"');
    expect(p).toContain(`county.nodes.${broken.nodes[0].id}: duplicate id`);
    expect(p).toContain('county.light: needs');
  });
});

describe('surface grip comes from data', () => {
  it('every road class and district resolves to a surface with a grip', () => {
    for (const [id, c] of Object.entries(rules.roadClasses)) if (id !== 'offroad') expect(surfaces.surfaces[c.surface!].grip, id).toBeGreaterThan(0);
    for (const d of county.districts) expect(surfaces.surfaces[d.offroad].grip, d.id).toBeGreaterThan(0);
  });
  it('open water is a surface in the table too', () => {
    const g = world.ground(-2450, 0); // out in the Sound
    expect(g.water?.id).toBe('sea');
    expect(surfaces.surfaces[g.surface].grip).toBeGreaterThan(0);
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
  it('has no step where road shoulders overlap (a low road beside one on fill once left a 1.2 m ledge at Three Forks)', () => {
    const n = county.nodes.find((n) => n.id === 'forks')!;
    let worst = 0;
    for (let dz = -10; dz <= 60; dz += 2)
      for (const along of [true, false]) {
        const ys: number[] = [];
        for (let t = -10; t <= 60; t += 0.25) ys.push(along ? world.height(n.x + t, n.z + dz) : world.height(n.x + dz, n.z + t));
        for (let k = 2; k < ys.length; k++) worst = Math.max(worst, Math.abs(ys[k] - 2 * ys[k - 1] + ys[k - 2]));
      }
    expect(worst).toBeLessThan(0.3);
  });
  it("has no fold beside a road where its grading lets go of the land (a crease beside Three Forks' back road)", () => {
    // across Quarry Road, at its points from 30 m out of Three Forks (a fold showed 9 to 9.5 m out at its 7th and 9th
    // points), each cross-section stopping where another road's grading could reach: the graded ground and the fine
    // tiles' corners (what the ground mesh draws) bend smoothly from the verge out to where the grading ends
    const r = road('quarry_rd_n'), half = r.width / 2, d = 0.25;
    const other = (x: number, z: number) => world.roadsNear(x, z, 40).some((o) => o.road !== r && o.d < o.road.width / 2 + SHOULDER + 1);
    let worstH = 0, worstT = 0, whereH = '', whereT = '', points = 0;
    for (let i = 5; i < r.pts.length - 6; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / L, nz = (bx - ax) / L;
      if (r.bridge[i] || r.bridge[i + 1]) continue;
      for (const side of [1, -1]) {
        const h: number[] = [], t: number[] = [];
        for (let o = half; o <= half + SHOULDER + 2; o += d) {
          const x = ax + nx * o * side, z = az + nz * o * side;
          if (other(x, z)) break;
          h.push(world.height(x, z));
          t.push(tileHeight(world, x, z, 4));
        }
        if (h.length > 2) points++;
        for (let k = 2; k < h.length; k++) {
          const ch = Math.abs(h[k] - 2 * h[k - 1] + h[k - 2]), ct = Math.abs(t[k] - 2 * t[k - 1] + t[k - 2]);
          const at = `point ${i}, side ${side}, ${(half + (k - 1) * d).toFixed(2)} m out`;
          if (ch > worstH) { worstH = ch; whereH = at; }
          if (ct > worstT) { worstT = ct; whereT = at; }
        }
      }
    }
    expect(points).toBeGreaterThan(20);
    // (a bend of 0.04 m over 0.25 m steps is a curvature of 0.64 /m²; the fold was 0.9 /m²)
    expect(worstH, whereH).toBeLessThan(0.04);
    expect(worstT, whereT).toBeLessThan(0.04);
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
      expect(Math.abs(world.height(r.pts[i][0], r.pts[i][1]) - (r.y[i] - BED)), r.id).toBeLessThan(0.05);
    }
    const ends = new Map<string, number[]>();
    for (const r of world.roads) {
      ends.set(r.from, [...(ends.get(r.from) ?? []), r.y[0]]);
      ends.set(r.to, [...(ends.get(r.to) ?? []), r.y[r.y.length - 1]]);
    }
    for (const [node, ys] of ends) expect(Math.max(...ys) - Math.min(...ys), node).toBeLessThan(1e-9);
  });
  it('keeps the ground under every road deck, junctions included', () => {
    let worst = -Infinity;
    for (const r of world.roads)
      for (let i = 1; i < r.pts.length - 1; i++) {
        if (r.bridge[i]) continue;
        const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i + 1], L = Math.hypot(bx - ax, bz - az) || 1;
        const nx = -(bz - az) / L, nz = (bx - ax) / L;
        for (const o of [-0.95, -0.5, 0, 0.5, 0.95]) {
          const x = r.pts[i][0] + nx * o * (r.width / 2), z = r.pts[i][1] + nz * o * (r.width / 2);
          worst = Math.max(worst, world.height(x, z) - r.y[i]);
        }
      }
    expect(worst).toBeLessThanOrEqual(-BED + 0.01);
  });
  it('draws no coarse ground over a river: at 8 m and 16 m cells the land under its water stays below its level', () => {
    // (a coarse cell wider than the channel spans it bank to bank; its triangles drew the land over the water in patches)
    const at = (x: number, z: number, step: number) => {
      const x0 = Math.floor(x / step) * step, z0 = Math.floor(z / step) * step, fx = (x - x0) / step, fz = (z - z0) / step;
      const a = tileHeight(world, x0, z0, step), b = tileHeight(world, x0 + step, z0, step);
      const c = tileHeight(world, x0, z0 + step, step), d = tileHeight(world, x0 + step, z0 + step, step);
      // (the tile's two triangles split the cell along its b–c diagonal, as groundTile indexes them)
      return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
    };
    let over = 0, worst = 0, n = 0;
    for (const w of county.water.filter((v) => v.kind === 'river' && v.line)) {
      const { pts, levels } = lineLevels(world, w);
      for (let k = 0; k < pts.length; k++)
        for (const step of [8, 16]) {
          const dy = at(pts[k][0], pts[k][1], step) - levels[k];
          n++;
          if (dy > 0) {
            over++;
            worst = Math.max(worst, dy);
          }
        }
    }
    expect(n).toBeGreaterThan(100);
    expect({ over, worst: +worst.toFixed(2) }).toEqual({ over: 0, worst: 0 });
  });

  it('keeps the land under every junction apron out to its kerbs: the fine tiles\' surface stays below the plate', () => {
    // (round the kerb arcs there is no verge; the land's 4 m cells stood above the plate and cut its edge in teeth)
    const at = (x: number, z: number) => {
      const step = 4, x0 = Math.floor(x / step) * step, z0 = Math.floor(z / step) * step, fx = (x - x0) / step, fz = (z - z0) / step;
      const a = tileHeight(world, x0, z0, step), b = tileHeight(world, x0 + step, z0, step);
      const c = tileHeight(world, x0, z0 + step, step), d = tileHeight(world, x0 + step, z0 + step, step);
      return fx + fz <= 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
    };
    const { aprons, nodes } = junctions(world);
    let over = 0, worst = 0, n = 0;
    for (const [id, ap] of aprons) {
      const nd = nodes.get(id)!;
      for (const [px, pz] of ap.poly) {
        // (just inside the outline, toward the node)
        const L = Math.hypot(nd.x - px, nd.z - pz) || 1, x = px + ((nd.x - px) / L) * 0.3, z = pz + ((nd.z - pz) / L) * 0.3;
        const r = world.nearestRoad(x, z, 40);
        if (!r || r.road.bridge[r.i]) continue;
        const dy = at(x, z) - (r.y + 0.075);
        n++;
        if (dy > 0) {
          over++;
          worst = Math.max(worst, dy);
        }
      }
    }
    expect(n).toBeGreaterThan(100);
    expect({ over, worst: +worst.toFixed(2) }).toEqual({ over: 0, worst: 0 });
  });
  it('leaves each road\'s deck edge along it at every kerb arc: the arc starts and ends on the deck\'s own edges', () => {
    // (an arc found on each arm's straight chord alone met a road that bends near the node off its edge: a notch, or a
    // kink where the outline turned sharply onto the arc)
    let n = 0, off = 0, worst = 0, kinks = 0;
    const edge = (r: { pts: [number, number][]; cum: number[]; width: number }, p: [number, number]) => {
      const q = polylineNearest(p[0], p[1], r.pts, r.cum), a = r.pts[q.i], b = r.pts[q.i + 1] ?? a, L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return { gap: Math.abs(q.d - r.width / 2), t: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] };
    };
    for (const ap of junctions(world).aprons.values())
      for (const k of ap.kerbs) {
        const P = k.pts, ends = [[k.a, P[0], P[1]], [k.b, P[P.length - 1], P[P.length - 2]]] as const;
        for (const [r, p, q] of ends) {
          n++;
          const e = edge(r, p);
          if (e.gap > 0.03) off++;
          worst = Math.max(worst, e.gap);
          // the arc's first step leaves along the edge: it leans at most half a step off it (a half turn split ten ways:
          // 9°), and 2° for the edge's own bends
          const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1;
          if (Math.abs(dx * e.t[0] + dz * e.t[1]) / L < Math.cos(((9 + 2) * Math.PI) / 180)) kinks++;
        }
      }
    expect(n).toBeGreaterThan(100);
    expect({ off, kinks, worst: off ? +worst.toFixed(3) : 0 }).toEqual({ off: 0, kinks: 0, worst: 0 });
  });

  it('gives the river natural banks: the water meets the ground at its level, and the sides rise gently', () => {
    const river = county.water.find((w) => w.id === 'river')!;
    let steepest = 0, edgeOff = 0;
    const { pts, levels } = lineLevels(world, river), cum = [0];
    for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    for (let k = 2; k < pts.length - 12; k += 3) {
      // (as wide as it is there: it rises from a trickle)
      const half = Math.max(0.6, (river.width! / 2) * lineTaper('river', cum[k], cum[cum.length - 1]));
      const [ax, az] = pts[k - 1], [bx, bz] = pts[k + 1], L = Math.hypot(bx - ax, bz - az);
      const [x, z] = pts[k], nx = -(bz - az) / L, nz = (bx - ax) / L, lv = levels[k];
      for (const side of [-1, 1]) {
        edgeOff = Math.max(edgeOff, Math.abs(world.baseHeight(x + side * nx * (half + 1), z + side * nz * (half + 1)) - lv));
        let prev = world.baseHeight(x + side * nx * half, z + side * nz * half);
        for (let d = half + 2; d <= half + 40; d += 2) {
          const y = world.baseHeight(x + side * nx * d, z + side * nz * d);
          steepest = Math.max(steepest, (y - prev) / 2);
          prev = y;
        }
      }
    }
    expect(edgeOff).toBeLessThan(1); // a metre from the water the bank is within a metre of its level
    expect(steepest).toBeLessThan(0.36); // no bank steeper than about 1 in 3 within 40 m of the water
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

describe('lakes and mesas', () => {
  it('shapes the marsh flats broadly enough for a far tile\'s 16 m cells: they draw the same pools as the 4 m cells', () => {
    // (flats with bumps finer than the cells came out as ragged patches of mud standing in the far water)
    const lv = world.waterLevel('marsh'), shore = world.shoreline('marsh')!;
    let n = 0, wrong = 0;
    for (let z = -620; z < -330; z += 16)
      for (let x = -2180; x < -1500; x += 16) {
        // a 16 m cell's two triangles (split on the b-c diagonal), against the ground at 4 m inside it
        const h00 = world.baseHeight(x, z), h10 = world.baseHeight(x + 16, z), h01 = world.baseHeight(x, z + 16), h11 = world.baseHeight(x + 16, z + 16);
        for (let v = 2; v < 16; v += 4)
          for (let u = 2; u < 16; u += 4) {
            // (the flats themselves, clear of the shore, where they blend into the land)
            if (polySigned(x + u, z + v, shore) < 40) continue;
            const a = u / 16, b = v / 16, coarse = a + b <= 1 ? h00 + (h10 - h00) * a + (h01 - h00) * b : h11 + (h01 - h11) * (1 - a) + (h10 - h11) * (1 - b);
            n++;
            if (coarse > lv !== world.baseHeight(x + u, z + v) > lv) wrong++;
          }
      }
    expect(n).toBeGreaterThan(1000);
    // (the share of the marsh where the far cells put mud for water or water for mud: about 0.09 with the old 7 m bumps
    // and 0.03 with these, worked out from a copy of the formulas, not yet from a run of this test)
    expect(wrong / n).toBeLessThan(0.055);
  });
  it('gives the reservoir and the marsh natural shores: no straight runs, wandering off the data outline', () => {
    for (const id of ['reservoir', 'marsh']) {
      const sh = world.shoreline(id)!, poly = county.water.find((w) => w.id === id)!.polygon!;
      expect(sh.length).toBeGreaterThan(poly.length * 8);
      let straightest = Infinity, wander = 0;
      for (let i = 0; i < sh.length; i++) {
        const a = sh[i], b = sh[(i + 4) % sh.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        let dev = 0;
        for (let k = 1; k < 4; k++) {
          const p = sh[(i + k) % sh.length];
          dev = Math.max(dev, Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L);
        }
        straightest = Math.min(straightest, dev);
        wander = Math.max(wander, Math.abs(polySigned(a[0], a[1], poly)));
      }
      expect(straightest).toBeGreaterThan(0.05); // every 80 m of shore bends
      expect(wander).toBeGreaterThan(20); // coves and headlands, not the polygon
    }
  });
  it("meets the reservoir's water at its shore", () => {
    const lv = world.waterLevel('reservoir');
    for (const [x, z] of world.shoreline('reservoir')!.filter((_, i) => i % 5 === 0)) expect(Math.abs(world.baseHeight(x, z) - lv)).toBeLessThan(1);
  });
  it('raises the mesas as flat-topped tables on sheer walls, with no road over them', () => {
    for (const m of county.landmarks.filter((l) => l.kind === 'mesa')) {
      const top = world.baseHeight(m.x, m.z), foot = Math.min(...[0, 1, 2, 3].map((k) => world.baseHeight(m.x + Math.cos(k * 1.57) * m.r! * 2.6, m.z + Math.sin(k * 1.57) * m.r! * 2.6)));
      expect(top - foot).toBeGreaterThan(m.h! * 0.85);
      expect(world.mesaCap(m.x, m.z)).toBe(1);
      for (const r of world.roads) for (const [x, z] of r.pts) expect(world.mesaCap(x, z)).toBe(0);
    }
  });
});

describe('ground tiles', () => {
  it('a tile only holds its own ground and skirt, so it culls as one tile', () => {
    for (const cells of [16, 32, 64]) {
      const g = groundTile(world, 2048, 1280, 256, cells);
      const p = g.getAttribute('position'), idx = g.getIndex()!;
      let top = 0;
      for (let i = 0; i < idx.count; i++) top = Math.max(top, idx.getX(i));
      expect(top, `${cells} cells`).toBe(p.count - 1); // no unused vertices
      expect(g.boundingSphere!.radius, `${cells} cells`).toBeLessThan(256);
    }
  });
});

describe('road and horizon meshes', () => {
  const finite = (o: { traverse: (f: (m: unknown) => void) => void }) => {
    let bad = 0, verts = 0;
    o.traverse((m) => {
      const p = (m as { geometry?: { getAttribute: (k: string) => { array: ArrayLike<number> } } }).geometry?.getAttribute('position');
      if (!p) return;
      verts += p.array.length / 3;
      for (let i = 0; i < p.array.length; i++) if (!Number.isFinite(p.array[i])) bad++;
    });
    return { bad, verts };
  };
  it('builds every road, junction and bridge with finite positions', () => {
    const r = finite(roadMeshes(world));
    expect(r.verts).toBeGreaterThan(1000);
    expect(r.bad).toBe(0);
  }, 30_000); // every road in the county: ~6 s
  it('blends a narrower road\'s tone of the same scan onto a junction\'s plate, out to its mouth', () => {
    // (worn asphalt meeting asphalt: the plate is asphalt, and a step in tone showed where it ended on the worn road)
    const J = junctions(world), S = world.surfaces.surfaces;
    const node = [...J.aprons.keys()].find((id) => {
      const w = J.widest.get(id)!;
      return J.meeting.get(id)!.some((q) => q !== w && S[q.surface].tex === S[w.surface].tex && S[q.surface].color !== S[w.surface].color);
    });
    expect(node).toBeDefined();
    const w = J.widest.get(node!)!, mesh = roadMeshes(world, (q) => q === w).getObjectByName(`roads-${w.surface}`) as unknown as {
      geometry: { getAttribute: (k: string) => { count: number; getX: (i: number) => number; getW: (i: number) => number } };
    };
    const c = mesh.geometry.getAttribute('color');
    // its mouth corners carry the narrower road's tone in full, and no corner of a blended triangle is black (colour and
    // alpha are interpolated apart: a black corner darkened the plate halfway to the mouth)
    let lo = 0, blended = 0, black = 0;
    for (let i = 0; i < c.count; i += 3) {
      const t = [i, i + 1, i + 2], low = Math.min(...t.map((k) => c.getW(k)));
      lo = Math.min(lo, low);
      if (low >= 0) continue;
      blended++;
      black += t.filter((k) => c.getX(k) === 0).length;
    }
    expect(lo).toBe(-1);
    expect(blended).toBeGreaterThan(0);
    expect(black).toBe(0);
    // and both corners of every mouth are known to lie on their road's edge, at its end
    for (const ap of J.aprons.values()) {
      expect(ap.on.length).toBe(ap.poly.length);
      for (const [r, m] of ap.mouth) expect(ap.on.filter((e) => e?.r === r && e.s === m + 0.25).length).toBeGreaterThanOrEqual(2);
    }
  });
  it('builds the horizon with finite positions, out to 32 km', () => {
    const m = horizonGround(world, { x0: -3584, z0: -2560, x1: 3584, z1: 2560 }, 256);
    expect(finite({ traverse: (f) => f(m) }).bad).toBe(0);
    m.geometry.computeBoundingBox();
    expect(m.geometry.boundingBox!.max.x).toBeGreaterThanOrEqual(3584 + 32000);
  });
});
