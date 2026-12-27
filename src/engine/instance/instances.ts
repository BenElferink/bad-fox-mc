// Instanced sets: everything the districts place (#23-#25: reeds, rocks, fences, lamp posts, trees) goes through here.
// A set adds and drops its items per streamed chunk, draws the nearest within its tier budget, culls past its last level
// of detail, and swaps meshes by distance. One InstancedMesh per level of detail, sized to the budget once, so nothing is
// allocated as chunks come and go. The sort reruns only when the camera has moved a few metres or the items changed.
import * as THREE from 'three/webgpu';
import type { ChunkKey } from '../stream/chunks';

/** floats per item: x y z (world), yaw (radians), scale, tint (0..1, a brightness step for variety) */
export const ITEM_STRIDE = 6;

export interface InstanceLod {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** drawn up to this distance from the camera, metres; the last level's `until` is where the set is culled */
  until: number;
}

export interface InstanceSetSpec {
  key: string;
  /** nearest first */
  lods: InstanceLod[];
  /** most instances drawn at once, for this tier */
  budget: number;
  castShadow?: boolean;
  /** shadows only for instances nearer than this (they move to a shadowless copy beyond it); default: all */
  shadowUntil?: number;
}

export interface InstanceSet {
  add(chunk: ChunkKey, items: Float32Array): void;
  drop(chunk: ChunkKey): void;
  readonly drawn: number;
}

/** the camera moves this far before the sets sort again, metres */
const RESORT = 4;

const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
const c = new THREE.Color();

class InstSet implements InstanceSet {
  spec: InstanceSetSpec;
  chunks = new Map<ChunkKey, Float32Array>();
  /** per level: the shadowed mesh, and beyond shadowUntil a shadowless one */
  meshes: { near: THREE.InstancedMesh; far: THREE.InstancedMesh | null }[];
  dirty = true;
  drawn = 0;
  private order = new Float32Array(0);
  private index = new Uint32Array(0);

  constructor(spec: InstanceSetSpec, parent: THREE.Object3D) {
    this.spec = spec;
    const split = spec.castShadow && spec.shadowUntil !== undefined;
    this.meshes = spec.lods.map((l, k) => {
      const make = (shadow: boolean, tag: string) => {
        const mesh = new THREE.InstancedMesh(l.geometry, l.material, spec.budget);
        mesh.name = `${spec.key} lod${k}${tag}`;
        mesh.count = 0;
        mesh.castShadow = shadow;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false; // the set culls by distance itself; bounds would cover the whole ring
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        parent.add(mesh);
        return mesh;
      };
      return { near: make(!!spec.castShadow, ''), far: split ? make(false, ' far') : null };
    });
  }

  add(chunk: ChunkKey, items: Float32Array) {
    if (items.length % ITEM_STRIDE) throw new Error(`${this.spec.key}: ${items.length} floats is not whole items of ${ITEM_STRIDE}`);
    this.chunks.set(chunk, items);
    this.dirty = true;
  }

  drop(chunk: ChunkKey) {
    if (this.chunks.delete(chunk)) this.dirty = true;
  }

  /** the nearest `budget` items inside the last level's range, each into its level's mesh */
  update(cx: number, cz: number) {
    const lods = this.spec.lods, far2 = lods[lods.length - 1].until ** 2;
    let n = 0;
    for (const items of this.chunks.values()) n += items.length / ITEM_STRIDE;
    if (this.order.length < n) { this.order = new Float32Array(n); this.index = new Uint32Array(n); }
    // gather what is in range, with its squared distance
    const refs: Float32Array[] = [];
    let k = 0;
    for (const items of this.chunks.values()) {
      refs.push(items);
      for (let i = 0; i < items.length; i += ITEM_STRIDE) {
        const dx = items[i] - cx, dz = items[i + 2] - cz, d2 = dx * dx + dz * dz;
        if (d2 > far2) continue;
        this.order[k] = d2;
        this.index[k] = ((refs.length - 1) << 20) | (i / ITEM_STRIDE); // chunk slot, item: a million items a chunk at most
        k++;
      }
    }
    // nearest first: the budget keeps the nearest, and the levels are handed out in distance order
    const idx = Array.from({ length: k }, (_, j) => j).sort((a, b) => this.order[a] - this.order[b]);
    const take = Math.min(idx.length, this.spec.budget);
    const counts = this.meshes.map(() => ({ near: 0, far: 0 }));
    const shadow2 = this.spec.shadowUntil !== undefined ? this.spec.shadowUntil ** 2 : Infinity;
    let level = 0;
    for (let r = 0; r < take; r++) {
      const j = idx[r], d2 = this.order[j];
      while (level < lods.length - 1 && d2 > lods[level].until ** 2) level++;
      const code = this.index[j], items = refs[code >>> 20], i = (code & 0xfffff) * ITEM_STRIDE;
      const slot = this.meshes[level], useFar = slot.far && d2 > shadow2;
      const mesh = useFar ? slot.far! : slot.near, cnt = counts[level];
      const at = useFar ? cnt.far++ : cnt.near++;
      q.setFromAxisAngle(up, items[i + 3]);
      p.set(items[i], items[i + 1], items[i + 2]);
      s.setScalar(items[i + 4]);
      mesh.setMatrixAt(at, m.compose(p, q, s));
      mesh.setColorAt(at, c.setScalar(0.82 + 0.18 * items[i + 5]));
    }
    this.meshes.forEach((slot, l) => {
      slot.near.count = counts[l].near;
      slot.near.instanceMatrix.needsUpdate = true;
      if (slot.near.instanceColor) slot.near.instanceColor.needsUpdate = true;
      if (slot.far) {
        slot.far.count = counts[l].far;
        slot.far.instanceMatrix.needsUpdate = true;
        if (slot.far.instanceColor) slot.far.instanceColor.needsUpdate = true;
      }
    });
    this.drawn = take;
    this.dirty = false;
  }

  dispose(parent: THREE.Object3D) {
    for (const slot of this.meshes) for (const mesh of [slot.near, slot.far]) if (mesh) { parent.remove(mesh); mesh.dispose(); }
  }
}

export class Instances {
  private sets: InstSet[] = [];
  private parent: THREE.Object3D;
  private at: [number, number] | null = null;

  constructor(parent: THREE.Object3D) {
    this.parent = parent;
  }

  define(spec: InstanceSetSpec): InstanceSet {
    if (!spec.lods.length) throw new Error(`${spec.key}: no levels of detail`);
    for (let k = 1; k < spec.lods.length; k++)
      if (spec.lods[k].until <= spec.lods[k - 1].until) throw new Error(`${spec.key}: levels must reach further each`);
    const set = new InstSet(spec, this.parent);
    this.sets.push(set);
    return set;
  }

  /** once a frame */
  update(camera: THREE.Camera) {
    const x = camera.position.x, z = camera.position.z;
    const moved = !this.at || Math.hypot(x - this.at[0], z - this.at[1]) > RESORT;
    if (moved) this.at = [x, z];
    for (const set of this.sets) if (moved || set.dirty) set.update(this.at![0], this.at![1]);
  }

  dispose() {
    for (const set of this.sets) set.dispose(this.parent);
    this.sets = [];
  }
}
