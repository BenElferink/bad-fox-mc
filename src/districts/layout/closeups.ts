// Draws the modelled close-ups: each file's levels as instanced sets, every vehicle and thing at the level its distance
// and the tier's triangle cap give it (layout/choose.ts). The engine's own instanced sets (engine/instance) stand things
// upright and all in one tone; these also lean with the ground and carry a paint of their own.
import * as THREE from 'three/webgpu';
import type { CloseTier } from '../kit/closeups';
import type { CloseLevel, Look } from '../kit/library';
import { chooseLevels, ITEM, matrixOf, NONE, type Steps } from './choose';

export type Group = keyof CloseTier['most'];

/** the camera moves this far, metres, or turns this much before the levels are picked again */
const REPICK = 3, RETURN = (20 * Math.PI) / 180;
/** items this far behind the camera's plane are still drawn: they cast shadows into view */
const BEHIND = 14;

interface Slot { look: Look; mesh: THREE.InstancedMesh; name: string }
interface Kind { group: Group; steps: Steps; slots: Slot[][] }
interface Batch { kind: Kind; items: Float32Array; level: Int8Array }

const instanced = (look: Look, size: number, name: string) => {
  const mesh = new THREE.InstancedMesh(look.geometry, look.material, size);
  mesh.name = name;
  mesh.count = 0;
  mesh.visible = false;
  mesh.castShadow = look.casts;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false; // (picked round the camera already; bounds would span the district)
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (look.tinted) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 3), 3).setUsage(THREE.DynamicDrawUsage);
  return mesh;
};

export class Closeups {
  private parent: THREE.Object3D;
  private most: CloseTier['most'];
  private kinds = new Map<string, Kind>();
  private batches = new Map<string, Batch[]>();
  private dirty = true;
  private at: [number, number] | null = null;
  private heading = 0;
  /** at the last pick: triangles by group (in view or not), and how many are drawn at each level */
  private picked: Record<Group, { triangles: number; drawn: number[] }> = { vehicle: { triangles: 0, drawn: [] }, thing: { triangles: 0, drawn: [] } };
  // reused between picks
  private dist = new Float32Array(0);
  private level = new Int8Array(0);

  constructor(parent: THREE.Object3D, most: CloseTier['most']) {
    this.parent = parent;
    this.most = most;
  }

  has(key: string) { return this.kinds.has(key); }

  define(key: string, group: Group, levels: CloseLevel[], until: readonly number[], floor: number) {
    const cost = levels.map((l) => l.triangles);
    this.kinds.set(key, { group, steps: { until, cost, floor }, slots: levels.map((l, k) => l.looks.map((look, i) => { const name = `${key} L${k}.${i}`; return { look, name, mesh: this.add(instanced(look, 8, name)) }; })) });
  }

  /** what `source` (a cell, a chunk) shows, instead of what it showed before */
  put(source: string, list: { key: string; items: Float32Array }[]) {
    const batches = list.filter((l) => l.items.length).map((l): Batch => ({ kind: this.kinds.get(l.key)!, items: l.items, level: new Int8Array(l.items.length / ITEM).fill(NONE) }));
    if (batches.length) this.batches.set(source, batches); else if (!this.batches.delete(source)) return;
    this.dirty = true;
  }
  drop(source: string) { if (this.batches.delete(source)) this.dirty = true; }

  /** once a frame */
  update(camera: THREE.Camera) {
    const { x, z } = camera.position, f = camera.getWorldDirection(forward), flat = Math.hypot(f.x, f.z), heading = Math.atan2(f.x, f.z), turn = Math.abs(Math.atan2(Math.sin(heading - this.heading), Math.cos(heading - this.heading)));
    if (!this.dirty && this.at && Math.hypot(x - this.at[0], z - this.at[1]) < REPICK && turn < RETURN) return;
    this.at = [x, z];
    this.heading = heading;
    this.dirty = false;
    // (looking straight down, nothing is behind)
    this.pick(x, z, flat > 0.2 ? f.x / flat : 0, flat > 0.2 ? f.z / flat : 0);
  }

  private pick(x: number, z: number, fx: number, fz: number) {
    for (const k of this.kinds.values()) for (const l of k.slots) for (const s of l) s.mesh.count = 0;
    for (const group of ['vehicle', 'thing'] as const) {
      const batches = [...this.batches.values()].flat().filter((b) => b.kind.group === group), n = batches.reduce((a, b) => a + b.level.length, 0);
      if (this.dist.length < n) { this.dist = new Float32Array(n * 2); this.level = new Int8Array(n * 2); }
      const { dist, level } = this, owner: Kind[] = [];
      for (const b of batches) for (let i = 0; i < b.level.length; i++) {
        dist[owner.length] = Math.hypot(b.items[i * ITEM] - x, b.items[i * ITEM + 2] - z);
        level[owner.length] = b.level[i];
        owner.push(b.kind);
      }
      const drawn: number[] = [], triangles = chooseLevels(n, dist, (i) => owner[i].steps, this.most[group], level);
      let j = 0;
      for (const b of batches) for (let i = 0; i < b.level.length; i++, j++) {
        const k = (b.level[i] = level[j]), o = i * ITEM;
        if (k === NONE || !b.kind.slots[k].length || (b.items[o] - x) * fx + (b.items[o + 2] - z) * fz < -BEHIND) continue;
        drawn[k] = (drawn[k] ?? 0) + 1;
        for (const s of b.kind.slots[k]) this.write(s, b.items, o);
      }
      this.picked[group] = { triangles, drawn: Array.from(drawn, (v) => v ?? 0) };
    }
    for (const k of this.kinds.values()) for (const l of k.slots) for (const { mesh } of l) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private write(s: Slot, items: Float32Array, o: number) {
    if (s.mesh.count >= s.mesh.instanceMatrix.count) {
      // full: one of twice the size takes over what it holds
      const old = s.mesh, mesh = instanced(s.look, old.instanceMatrix.count * 2, s.name);
      mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      if (mesh.instanceColor) mesh.instanceColor.array.set(old.instanceColor!.array);
      mesh.count = old.count;
      this.parent.remove(old);
      old.dispose();
      s.mesh = this.add(mesh);
    }
    const i = s.mesh.count++;
    matrixOf(items, o, s.mesh.instanceMatrix.array, i * 16);
    s.mesh.instanceColor?.array.set(items.subarray(o + 7, o + 10), i * 3);
  }

  private add(mesh: THREE.InstancedMesh) { this.parent.add(mesh); return mesh; }

  stats() { return this.picked; }

  /** its geometry goes too, each once: several kinds may draw the same piece of a file */
  dispose() {
    const shapes = new Set<THREE.BufferGeometry>();
    for (const k of this.kinds.values()) for (const l of k.slots) for (const { mesh } of l) { this.parent.remove(mesh); mesh.dispose(); shapes.add(mesh.geometry); }
    for (const g of shapes) g.dispose();
    this.kinds.clear();
    this.batches.clear();
  }
}
const forward = new THREE.Vector3();
