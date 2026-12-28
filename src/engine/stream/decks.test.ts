import { describe, expect, it } from 'bun:test';
import { redtail } from '../county/redtail';
import { chunkDecks } from './build';
import { chunkKey, TILE } from './chunks';

/** the height of the first deck triangle over (x, z), from the decks of its chunk and the eight around it */
function deckAt(world: ReturnType<typeof redtail>, x: number, z: number) {
  const ix = Math.floor(x / TILE), iz = Math.floor(z / TILE);
  for (let dz = -1; dz <= 1; dz++)
    for (let dx = -1; dx <= 1; dx++)
      for (const d of chunkDecks(world, chunkKey(ix + dx, iz + dz))) {
        // (not the bridge's parapets and piers; 'verge' counts, since an unpaved road's track is drawn with the verges,
        // and the verges themselves stop at a bridge)
        if (d.surface === 'bridge') continue;
        const v = d.vertices;
        for (let k = 0; k < v.length; k += 9) {
          const [ax, ay, az, bx, by, bz, cx, cy, cz] = v.subarray(k, k + 9);
          const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
          if (Math.abs(den) < 1e-9) continue;
          const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den, w = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den;
          if (u >= -1e-6 && w >= -1e-6 && u + w <= 1 + 1e-6) return u * ay + w * by + (1 - u - w) * cy;
        }
      }
  return null;
}

describe('deck colliders', () => {
  const world = redtail();
  it('cover the middle of every bridge in the county, at the deck height', () => {
    const spans: { road: string; x: number; z: number; y: number }[] = [];
    for (const r of world.roads)
      for (let i = 0; i < r.bridge.length; i++) {
        if (!r.bridge[i] || (i > 0 && r.bridge[i - 1])) continue;
        let j = i;
        while (j + 1 < r.bridge.length && r.bridge[j + 1]) j++;
        const m = Math.floor((i + j) / 2);
        spans.push({ road: r.id, x: r.pts[m][0], z: r.pts[m][1], y: r.y[m] });
      }
    expect(spans.length).toBeGreaterThan(0);
    const missed = spans.filter((s) => {
      const y = deckAt(world, s.x, s.z);
      return y === null || Math.abs(y - s.y) > 0.25;
    }).map((s) => `${s.road} at ${s.x.toFixed(0)},${s.z.toFixed(0)}`);
    expect(missed).toEqual([]);
  }, 30_000); // every bridge in the county: ~6 s
});
