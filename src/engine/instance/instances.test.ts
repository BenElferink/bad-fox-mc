import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Instances, ITEM_STRIDE } from './instances';

const items = (pts: [number, number][]) => {
  const a = new Float32Array(pts.length * ITEM_STRIDE);
  pts.forEach(([x, z], k) => a.set([x, 0, z, 0, 1, 1], k * ITEM_STRIDE));
  return a;
};

describe('instanced sets', () => {
  const geo = new THREE.BoxGeometry(), mat = new THREE.MeshBasicMaterial();
  const setup = (budget: number) => {
    const root = new THREE.Group(), inst = new Instances(root), cam = new THREE.PerspectiveCamera();
    const set = inst.define({ key: 't', budget, lods: [{ geometry: geo, material: mat, until: 10 }, { geometry: geo, material: mat, until: 50 }] });
    const count = (k: number) => (root.children[k] as THREE.InstancedMesh).count;
    return { inst, cam, set, count };
  };

  it('splits by distance, culls past the last level, and frees a dropped chunk', () => {
    const { inst, cam, set, count } = setup(100);
    set.add('0,0', items([[1, 1], [5, 0], [20, 0], [49, 0], [80, 0]]));
    inst.update(cam);
    expect([count(0), count(1), set.drawn]).toEqual([2, 2, 4]);
    set.drop('0,0');
    inst.update(cam);
    expect(set.drawn).toBe(0);
  });

  it('keeps the nearest within its budget', () => {
    const { inst, cam, set, count } = setup(3);
    set.add('a', items([[40, 0], [2, 0], [30, 0]]));
    set.add('b', items([[3, 0], [45, 0]]));
    inst.update(cam);
    expect([count(0), count(1)]).toEqual([2, 1]);
  });
});
