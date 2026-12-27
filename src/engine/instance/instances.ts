// Instanced sets: everything the districts place (#23-#25: reeds, rocks, fences, lamp posts, trees) goes through here.
// A set adds and drops its items per streamed chunk, draws the nearest within its tier budget, culls past its last level
// of detail and behind the camera, and swaps meshes by distance. Each level's mesh starts sized by the share of the
// budget its ring can hold and grows only if it overflows, never past the budget. The pick reruns only when the camera
// has moved a few metres or turned, or the items changed, and it allocates nothing: distances go into reused buffers and
// a histogram by distance finds the nearest within budget, with no sort.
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
  /** the largest item's radius, metres: how far behind the camera's plane an item may stand and still be drawn */
  radius?: number;
}

export interface InstanceSet {
  add(chunk: ChunkKey, items: Float32Array): void;
  drop(chunk: ChunkKey): void;
  readonly drawn: number;
}

/** the camera moves this far, or turns this much, before the sets pick again */
const RESORT = 4, RETURN = (20 * Math.PI) / 180;
/** distance buckets for the budget's cut */
const BUCKETS = 256;
/** items behind the camera's plane are still drawn this close: they cast shadows into view */
const BEHIND = 10;

const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
const c = new THREE.Color();

interface Slot { mesh: THREE.InstancedMesh; count: number; lod: InstanceLod; shadow: boolean; name: string }

class InstSet implements InstanceSet {
  spec: InstanceSetSpec;
  chunks = new Map<ChunkKey, Float32Array>();
  /** per level: the shadowed slot, and beyond shadowUntil a shadowless one */
  slots: { near: Slot; far: Slot | null }[];
  dirty = true;
  drawn = 0;
  private parent: THREE.Object3D;
  // reused between picks
  private dist = new Float32Array(0);
  private code = new Uint32Array(0);
  private bucket = new Uint16Array(0);
  private hist = new Uint32Array(BUCKETS);
  private refs: Float32Array[] = [];

  constructor(spec: InstanceSetSpec, parent: THREE.Object3D) {
    this.spec = spec;
    this.parent = parent;
    const lods = spec.lods, far = lods[lods.length - 1].until, split = !!spec.castShadow && spec.shadowUntil !== undefined;
    // the share of the budget each ring can hold, by area, with room to spare
    const share = (r0: number, r1: number) => Math.min(spec.budget, Math.max(16, Math.ceil(((r1 * r1 - r0 * r0) / (far * far)) * spec.budget * 1.5)));
    this.slots = lods.map((l, k) => {
      const r0 = k ? lods[k - 1].until : 0, r1 = l.until, sh = spec.shadowUntil ?? Infinity;
      const name = `${spec.key} lod${k}`;
      if (!split) return { near: this.slot(l, share(r0, r1), !!spec.castShadow, name), far: null };
      const nearR1 = Math.min(r1, Math.max(r0, sh)), farR0 = Math.max(r0, Math.min(r1, sh));
      return {
        near: this.slot(l, nearR1 > r0 ? share(r0, nearR1) : 16, true, name),
        far: this.slot(l, r1 > farR0 ? share(farR0, r1) : 16, false, `${name} far`),
      };
    });
  }

  private slot(lod: InstanceLod, size: number, shadow: boolean, name: string): Slot {
    return { mesh: this.mesh(lod, size, shadow, name), count: 0, lod, shadow, name };
  }

  private mesh(lod: InstanceLod, size: number, shadow: boolean, name: string) {
    const mesh = new THREE.InstancedMesh(lod.geometry, lod.material, size);
    mesh.name = name;
    mesh.count = 0;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // the set culls itself (distance, behind the camera); bounds would span the whole ring
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.parent.add(mesh);
    return mesh;
  }

  /** a slot full before the pick is done grows to twice its size, up to the budget */
  private grow(sl: Slot) {
    const size = Math.min(this.spec.budget, sl.mesh.instanceMatrix.count * 2);
    const old = sl.mesh, mesh = this.mesh(sl.lod, size, sl.shadow, sl.name);
    (mesh.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
    if (old.instanceColor) { mesh.setColorAt(0, c.setScalar(1)); (mesh.instanceColor!.array as Float32Array).set(old.instanceColor.array as Float32Array); }
    this.parent.remove(old);
    old.dispose();
    sl.mesh = mesh;
  }

  add(chunk: ChunkKey, items: Float32Array) {
    if (items.length % ITEM_STRIDE) throw new Error(`${this.spec.key}: ${items.length} floats is not whole items of ${ITEM_STRIDE}`);
    this.chunks.set(chunk, items);
    this.dirty = true;
  }

  drop(chunk: ChunkKey) {
    if (this.chunks.delete(chunk)) this.dirty = true;
  }

  /** the nearest `budget` items in range and not behind the camera, each into its level's mesh */
  pick(cx: number, cz: number, fx: number, fz: number) {
    const lods = this.spec.lods, far = lods[lods.length - 1].until, far2 = far * far, behind = -(BEHIND + (this.spec.radius ?? 0));
    let n = 0;
    for (const items of this.chunks.values()) n += items.length / ITEM_STRIDE;
    if (this.dist.length < n) {
      const size = Math.ceil(n * 1.25);
      this.dist = new Float32Array(size);
      this.code = new Uint32Array(size);
      this.bucket = new Uint16Array(size);
    }
    const { dist, code, bucket, hist, refs } = this;
    hist.fill(0);
    refs.length = 0;
    // pass 1: what is in range and in front, its distance and its bucket
    let k = 0;
    for (const items of this.chunks.values()) {
      refs.push(items);
      const slot = (refs.length - 1) << 20; // chunk slot and item: a million items a chunk at most
      for (let i = 0; i < items.length; i += ITEM_STRIDE) {
        const dx = items[i] - cx, dz = items[i + 2] - cz, d2 = dx * dx + dz * dz;
        if (d2 > far2 || dx * fx + dz * fz < behind) continue;
        const d = Math.sqrt(d2), b = Math.min(BUCKETS - 1, (d / far) * BUCKETS) | 0;
        dist[k] = d;
        code[k] = slot | (i / ITEM_STRIDE);
        bucket[k] = b;
        hist[b]++;
        k++;
      }
    }
    // the cut: whole buckets nearest first until the budget, and part of the bucket that crosses it
    let room = this.spec.budget, cut = BUCKETS;
    for (let b = 0; b < BUCKETS; b++) {
      if (hist[b] >= room) { cut = b; break; }
      room -= hist[b];
    }
    // pass 2: write each kept item into its level's mesh
    for (const sl of this.slots) { sl.near.count = 0; if (sl.far) sl.far.count = 0; }
    const shadow = this.spec.shadowUntil ?? Infinity;
    let drawn = 0;
    for (let j = 0; j < k; j++) {
      const b = bucket[j];
      if (b > cut) continue;
      if (b === cut) { if (room <= 0) continue; room--; }
      const d = dist[j];
      let level = 0;
      while (level < lods.length - 1 && d > lods[level].until) level++;
      const pair = this.slots[level], sl = pair.far && d > shadow ? pair.far : pair.near;
      if (sl.count >= sl.mesh.instanceMatrix.count) {
        if (sl.mesh.instanceMatrix.count >= this.spec.budget) continue;
        this.grow(sl);
      }
      const items = refs[code[j] >>> 20], i = (code[j] & 0xfffff) * ITEM_STRIDE;
      q.setFromAxisAngle(up, items[i + 3]);
      p.set(items[i], items[i + 1], items[i + 2]);
      s.setScalar(items[i + 4]);
      sl.mesh.setMatrixAt(sl.count, m.compose(p, q, s));
      sl.mesh.setColorAt(sl.count, c.setScalar(0.82 + 0.18 * items[i + 5]));
      sl.count++;
      drawn++;
    }
    for (const pair of this.slots)
      for (const sl of [pair.near, pair.far]) {
        if (!sl) continue;
        sl.mesh.count = sl.count;
        sl.mesh.instanceMatrix.needsUpdate = true;
        if (sl.mesh.instanceColor) sl.mesh.instanceColor.needsUpdate = true;
      }
    this.drawn = drawn;
    this.dirty = false;
  }

  dispose() {
    for (const pair of this.slots) for (const sl of [pair.near, pair.far]) if (sl) { this.parent.remove(sl.mesh); sl.mesh.dispose(); }
  }
}

const fwd = new THREE.Vector3();

export class Instances {
  private sets: InstSet[] = [];
  private parent: THREE.Object3D;
  private at: [number, number] | null = null;
  private heading = 0;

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
    camera.getWorldDirection(fwd);
    const flat = Math.hypot(fwd.x, fwd.z), heading = Math.atan2(fwd.x, fwd.z);
    let turn = Math.abs(heading - this.heading);
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    const moved = !this.at || Math.hypot(x - this.at[0], z - this.at[1]) > RESORT || turn > RETURN;
    if (moved) { this.at = [x, z]; this.heading = heading; }
    // looking straight down, nothing is behind
    const fx = flat > 0.2 ? Math.sin(this.heading) : 0, fz = flat > 0.2 ? Math.cos(this.heading) : 0;
    for (const set of this.sets) if (moved || set.dirty) set.pick(this.at![0], this.at![1], fx, fz);
  }

  dispose() {
    for (const set of this.sets) set.dispose();
    this.sets = [];
  }
}
