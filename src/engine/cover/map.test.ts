import { describe, expect, it } from 'bun:test';
import { redtail } from '../county/redtail';
import { buildCoverMap } from './map';

describe('ground-cover map', () => {
  const world = redtail();
  const n = world.county.nodes.find((n) => n.id === 'forks')!;
  const map = buildCoverMap(world, n.x, n.z, 64, 1);
  const at = (x: number, z: number) => {
    const i = Math.floor((x - map.x0) / map.texel), j = Math.floor((z - map.z0) / map.texel), k = (j * map.res + i) * 4;
    return { y: map.data[k], density: map.data[k + 1], height: map.data[k + 2], color: map.data[k + 3] };
  };
  it('grows nothing on a road, and cover from the surface table beside it', () => {
    const r = world.roads.find((r) => r.from === 'forks' || r.to === 'forks')!, [x, z] = r.pts[r.from === 'forks' ? 4 : r.pts.length - 5];
    expect(at(x, z).density).toBe(0);
    let grown = 0;
    for (let k = 0; k < map.res * map.res; k++) if (map.data[k * 4 + 1] > 0) grown++;
    expect(grown).toBeGreaterThan(map.res * map.res * 0.3);
  });
  it('sits on the ground', () => {
    for (const [dx, dz] of [[20, 20], [-25, 10], [5, -28]]) expect(Math.abs(at(n.x + dx, n.z + dz).y - world.height(n.x + dx + 0.5, n.z + dz + 0.5))).toBeLessThan(0.25);
  });
});
