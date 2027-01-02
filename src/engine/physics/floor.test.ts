import { describe, expect, it } from 'bun:test';
import { redtail } from '../county/redtail';
import { chunkDecks } from '../stream/build';
import { chunkKey, TILE } from '../stream/chunks';
import { Physics } from './client';
import { Floor, madeOf } from './floor';

const world = redtail();
/** the client with no worker behind it: what it is given is all there is */
const client = () => new Physics({ onmessage: null, postMessage() {}, terminate() {} } as unknown as Worker);

/** flat ground at `y` in the chunk over (x, z) */
function flat(p: Physics, x: number, z: number, y: number) {
  const ix = Math.floor(x / TILE), iz = Math.floor(z / TILE);
  p.addChunk(chunkKey(ix, iz), ix * TILE, iz * TILE, TILE, 64, new Float32Array(65 * 65).fill(y));
}
/** a level deck, its corners in world metres */
function slab(p: Physics, key: string, x0: number, z0: number, x1: number, z1: number, y: number, surface: string) {
  p.addDeck(key, new Float32Array([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1]), new Uint32Array([0, 2, 1, 0, 3, 2]), surface);
}

/** the roads' own decks in the chunks around (x, z), but for the bridges' parapets and piers, which may stand right there */
function roads(p: Physics, x: number, z: number) {
  const ix = Math.floor(x / TILE), iz = Math.floor(z / TILE);
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++)
      for (const d of chunkDecks(world, chunkKey(ix + dx, iz + dz))) if (d.surface !== 'bridge') p.addDeck(`${ix + dx},${iz + dz}:${d.surface}`, d.vertices, d.indices, d.surface);
}

describe('what is under a point', () => {
  it('is a pier on it, the bed and its water under and beside it, and the bed again once it is gone', () => {
    const p = client(), floor = new Floor(world, p), x = -2500, z = 40; // out in the Sound
    flat(p, x, z, -5);
    slab(p, 'pier', x - 3, z - 30, x + 3, z + 30, 1.2, 'planks');
    slab(p, 'loft', x - 3, z - 30, x + 3, z - 20, 5, 'steel_deck'); // one over part of the other

    for (const y of [1.2, 1.25, 1, 4]) expect({ ...floor.at(x + 1, y, z) }).toEqual({ y: expect.closeTo(1.2, 5), surface: 'planks', water: null });
    for (const [px, py] of [[x + 1, -5], [x + 1, 0], [x + 4, 1.2]]) {
      const u = floor.at(px, py, z);
      expect(u.y).toBeCloseTo(-5, 5);
      expect(u.surface).toBe('water');
      expect(u.water?.id).toBe('sea');
      expect(floor.height(px, py, z)).toBeCloseTo(-5, 5);
    }
    expect(floor.at(x + 1, 5, z - 25).surface).toBe('steel_deck');
    expect(floor.at(x + 1, 1.2, z - 25).surface).toBe('planks');

    p.removeDeck('pier');
    expect(floor.at(x + 1, 1.2, z).y).toBeCloseTo(-5, 5);
    expect(floor.at(x + 1, 1.2, z).surface).toBe('water');
    expect(floor.at(x + 1, 5, z - 25).surface).toBe('steel_deck');
  });

  it('is never a deck\'s underside', () => {
    const p = client(), floor = new Floor(world, p), x = -2500, z = 40;
    flat(p, x, z, 0.5);
    // a slab 0.6 m thick, its top 0.7 m above the point and its underside 0.1 m
    const ring = (y: number) => [x - 3, y, z - 3, x + 3, y, z - 3, x + 3, y, z + 3, x - 3, y, z + 3];
    p.addDeck('slab', new Float32Array([...ring(1.7), ...ring(1.1)]), new Uint32Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7]), 'planks');
    expect(floor.height(x + 1, 1, z)).toBeCloseTo(0.5, 5);
    expect(floor.height(x + 1, 1.3, z)).toBeCloseTo(1.7, 5);
  });

  it('follows the ground\'s own triangles, a sloping deck, and only the decks that are there when one takes another\'s key', () => {
    const p = client(), floor = new Floor(world, p), x0 = -10 * TILE, h = new Float32Array(65 * 65);
    h[1] = 4; // the corner 4 m east of the chunk's own
    h[65] = 2; // and the one 4 m south
    p.addChunk(chunkKey(-10, 0), x0, 0, TILE, 64, h);
    expect(floor.height(x0 + 2, 0, 0)).toBeCloseTo(2, 5);
    expect(floor.height(x0 + 1, 0, 1)).toBeCloseTo(1.5, 5);
    expect(floor.height(x0 + 3, 0, 3)).toBeCloseTo(1.5, 5); // past the split: 1/4 of each, the far corner at 0

    // a ramp up along +z, 1 in 4, and a wall at its end, which is no floor
    p.addDeck('ramp', new Float32Array([x0 + 100, 0, 100, x0 + 104, 0, 100, x0 + 104, 10, 140, x0 + 100, 10, 140, x0 + 104, 0, 140.1, x0 + 100, 0, 140.1]),
      new Uint32Array([0, 2, 1, 0, 3, 2, 3, 4, 2, 3, 5, 4]), 'concrete');
    for (const z of [101, 117, 133]) expect(floor.height(x0 + 101, 12, z)).toBeCloseTo((z - 100) / 4, 4);
    expect(floor.height(x0 + 101, 12, 140.05)).toBeCloseTo(0, 5);

    slab(p, 'ramp', x0 + 100, 200, x0 + 104, 210, 3, 'planks');
    expect(floor.height(x0 + 101, 12, 117)).toBeCloseTo(0, 5);
    expect(floor.height(x0 + 101, 12, 205)).toBeCloseTo(3, 5);
  });

  it('has a bridge of the county as its road on it and the land under it, with its chunks solid or not', () => {
    const p = client(), floor = new Floor(world, p), r = world.roads.find((r) => r.id === 'iron_bridge_n')!;
    const span = r.pts.map((_, i) => i).filter((i) => r.bridge[i]), m = span[Math.floor(span.length / 2)], [x, z] = r.pts[m], y = r.y[m];
    const land = world.land(x, z);
    expect(world.ground(x, z).road?.id).toBe(r.id);
    expect(land.road).toBeNull();
    const both = () => {
      const on = { ...floor.at(x, y, z) }, under = { ...floor.at(x, y - 3, z) };
      expect(Math.abs(on.y - y)).toBeLessThan(0.1);
      expect(on.surface).toBe(r.surface);
      expect(on.water).toBeNull();
      expect(under.surface).toBe(land.surface);
      expect(under.water?.id).toBe(land.water?.id);
      return under.y;
    };
    expect(both()).toBeCloseTo(land.y, 5);

    flat(p, x, z, y - 12);
    roads(p, x, z);
    expect(both()).toBeCloseTo(y - 12, 4);

    // and right up to its end: 3 m back from the last point on it
    const e = span[span.length - 1], [ex, ez] = r.pts[e], [fx, fz] = r.pts[e - 1], u = 3 / Math.hypot(fx - ex, fz - ez), end = world.land(ex + (fx - ex) * u, ez + (fz - ez) * u);
    expect(end.road).toBeNull();
    expect(end.water?.id).toBe('river');
  }, 30_000); // the county's roads: ~6 s

  it('has a dirt track, whose only deck is called a verge, as the track', () => {
    const p = client(), floor = new Floor(world, p), r = world.roads.find((r) => r.class === 'dirt')!, m = Math.floor(r.pts.length / 2), [x, z] = r.pts[m];
    flat(p, x, z, r.y[m] - 12);
    expect(floor.height(x, r.y[m], z)).toBeCloseTo(r.y[m] - 12, 4);
    roads(p, x, z);
    expect(Math.abs(floor.at(x, r.y[m], z).y - r.y[m])).toBeLessThan(0.1);
    expect(floor.at(x, r.y[m], z).surface).toBe('dirt');
    expect(madeOf(world, x, z, 'verge')).toEqual({ surface: 'dirt', made: true, water: null });
  }, 30_000);
});
