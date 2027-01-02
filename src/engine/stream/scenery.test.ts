import { describe, expect, it } from 'bun:test';
import * as THREE from 'three/webgpu';
import { roadMeshes, waterMeshes } from '../county/mesh';
import { redtail } from '../county/redtail';
import type { Surface } from '../look/surface';
import { sceneryBuffers, sceneryData, sceneryMeshes } from './scenery';

const meshesOf = (root: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.userData.surface) out.push(o as THREE.Mesh); });
  return out;
};

describe('scenery from the worker', () => {
  it('comes back as the same meshes: geometry, surfaces (a mark texture as its pixels), shadows and draw order', () => {
    const world = redtail();
    const roads = roadMeshes(world), water = waterMeshes(world);
    const before = [...meshesOf(roads), ...meshesOf(water)].map((m) => ({
      name: m.name, key: (m.userData.surface as Surface).key, cast: m.castShadow, order: m.renderOrder,
      count: m.geometry.getAttribute('position').count, index: m.geometry.index?.count ?? 0,
      attrs: Object.keys(m.geometry.attributes).sort(), sum: Array.from(m.geometry.getAttribute('position').array as Float32Array).reduce((a, b) => a + b, 0),
      map: (m.userData.surface as Surface).map ? ((m.userData.surface as Surface).map!.image as { width: number }).width : 0,
      // (a mark's texture is placed on the road by its repeat and offset)
      place: (m.userData.surface as Surface).map ? [...(m.userData.surface as Surface).map!.repeat.toArray(), ...(m.userData.surface as Surface).map!.offset.toArray()] : [],
    }));
    const data = sceneryData([roads, water]);
    // (every array's buffer is in the transfer list)
    const buffers = new Set(sceneryBuffers(data));
    for (const d of data) for (const a of Object.values(d.attributes)) expect(buffers.has(a.array.buffer as ArrayBuffer)).toBe(true);
    const after = sceneryMeshes(structuredClone(data)).map((m) => ({
      name: m.name, key: (m.userData.surface as Surface).key, cast: m.castShadow, order: m.renderOrder,
      count: m.geometry.getAttribute('position').count, index: m.geometry.index?.count ?? 0,
      attrs: Object.keys(m.geometry.attributes).sort(), sum: Array.from(m.geometry.getAttribute('position').array as Float32Array).reduce((a, b) => a + b, 0),
      map: (m.userData.surface as Surface).map ? ((m.userData.surface as Surface).map!.image as { width: number }).width : 0,
      // (a mark's texture is placed on the road by its repeat and offset)
      place: (m.userData.surface as Surface).map ? [...(m.userData.surface as Surface).map!.repeat.toArray(), ...(m.userData.surface as Surface).map!.offset.toArray()] : [],
    }));
    expect(after).toEqual(before);
    expect(before.some((b) => b.map > 0)).toBe(true); // a road's markings went over as pixels
  }, 30_000); // every road and the water in the county: ~6 s

  it('gives meshes of one surface one Surface object, and keeps a surface the page already has', () => {
    const ground: Surface = { key: 'ground', color: '#ffffff' };
    const a = new THREE.Mesh(new THREE.PlaneGeometry(1, 1)), b = new THREE.Mesh(new THREE.PlaneGeometry(1, 1)), c = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
    a.userData.surface = { key: 'deck', color: '#333333' };
    b.userData.surface = { key: 'deck', color: '#333333' };
    c.userData.surface = { key: 'ground', color: '#00ff00' };
    c.position.set(10, 2, 0); // a mesh's own placement is baked into its geometry
    const [ma, mb, mc] = sceneryMeshes(sceneryData([a, b, c]), new Map([['ground', ground]]));
    expect(ma.userData.surface).toBe(mb.userData.surface);
    expect(mc.userData.surface).toBe(ground);
    mc.geometry.computeBoundingBox();
    expect(mc.geometry.boundingBox!.min.x).toBeCloseTo(9.5);
    expect(mc.geometry.boundingBox!.min.y).toBeCloseTo(1.5);
  });
});
