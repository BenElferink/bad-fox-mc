import { describe, expect, it } from 'bun:test';
import * as THREE from 'three/webgpu';
import { roadMeshes } from '../county/mesh';
import { redtail } from '../county/redtail';
import { nearRoad, nearTile } from './build';
import { TILE } from './chunks';
import { sceneryBuffers, sceneryData } from './scenery';

// The worker builds the roads in two parts (worker.ts): those round the first focus, then the rest. Together they must
// be the very meshes one build of every road makes, and no triangle of the rest may lie in the first view's finest
// tiles, which are built (with the roads' triangles they collide with) before the rest exists.

/** each triangle of each mesh, by mesh name, as a hash of every attribute of its three vertices, sorted */
const triangles = (roots: THREE.Object3D[]) => {
  const out = new Map<string, number[]>();
  const f = new Float32Array(1), u = new Uint32Array(f.buffer);
  for (const root of roots)
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const g = m.geometry, idx = g.getIndex(), n = idx ? idx.count : g.getAttribute('position').count;
      const attrs = Object.keys(g.attributes).sort().map((k) => g.getAttribute(k) as THREE.BufferAttribute);
      const list = out.get(m.name) ?? [];
      for (let t = 0; t + 2 < n; t += 3) {
        let h = 2166136261;
        for (let c = 0; c < 3; c++) {
          const v = idx ? idx.getX(t + c) : t + c;
          for (const a of attrs)
            for (let k = 0; k < a.itemSize; k++) {
              f[0] = a.array[v * a.itemSize + k];
              h = Math.imul(h ^ u[0], 16777619) >>> 0;
            }
        }
        list.push(h);
      }
      out.set(m.name, list);
    });
  for (const l of out.values()) l.sort((a, b) => a - b);
  return out;
};

describe('the roads in two parts', () => {
  it('are the same meshes as one build, and the rest leaves the first view\'s finest tiles alone', () => {
    const world = redtail(), focus: [number, number] = [-500, 0], near = nearRoad(focus);
    const all = roadMeshes(world), first = roadMeshes(world, near), rest = roadMeshes(world, (r) => !near(r));
    expect(world.roads.filter(near).length).toBeGreaterThan(0);
    expect(world.roads.filter((r) => !near(r)).length).toBeGreaterThan(0);

    const one = triangles([all]), two = triangles([first, rest]);
    expect([...two.keys()].sort()).toEqual([...one.keys()].sort());
    for (const [name, l] of one) {
      const m = two.get(name)!;
      expect({ name, n: m.length }).toEqual({ name, n: l.length });
      let differ = 0;
      for (let i = 0; i < l.length; i++) if (l[i] !== m[i]) differ++;
      expect({ name, differ }).toEqual({ name, differ: 0 });
    }

    // (what the finest chunks collide with: the decks, verges and bridges, binned by their triangles' centres)
    let inNear = 0;
    rest.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !(m.name.startsWith('roads-') || m.name === 'verges' || m.name === 'bridge')) return;
      const pos = m.geometry.getAttribute('position'), idx = m.geometry.getIndex(), n = idx ? idx.count : pos.count;
      for (let t = 0; t + 2 < n; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => (idx ? idx.getX(t + k) : t + k));
        const cx = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, cz = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
        if (nearTile(focus, Math.floor(cx / TILE), Math.floor(cz / TILE))) inNear++;
      }
    });
    expect(inNear).toBe(0);

    // and both can be posted, one after the other, from one thread, as the worker does: the markings' textures are kept
    // between the two, and a buffer that went with the first part can't go again (last: this takes the meshes' arrays)
    for (const part of [first, rest]) {
      const data = sceneryData([part]), sent = structuredClone(data, { transfer: sceneryBuffers(data) });
      const maps = sent.flatMap((m) => (m.surface.map ? [m.surface.map] : []));
      expect(maps.length).toBeGreaterThan(0);
      for (const t of maps) expect(t.data.length).toBe(t.width * t.height * 4);
    }
  }, 90_000); // every road in the county, twice: ~12 s
});
