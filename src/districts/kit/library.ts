// The close-up models (kit/closeups.ts) on the page: loads the files there are, checks each against the footprint its
// kit declares, and hands out its levels as geometry in the kit's own frame with the look's materials. A file that is
// missing or wrong is left out, with the reason, and what it stood for is drawn in code.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { model } from '../../engine/assets';
import assetsJson from '../../engine/assets.json';
import { CLOSEUPS, GEAR, isPublished, WILD } from './closeups';
import type { Closeup } from './kit';
import { DOWNLOAD_LIMIT, within } from './limit';
import { rgb, type V3 } from './shape';
import { ROAD_DIRT } from './vehicles';

/** one mesh of a level */
export interface Look { geometry: THREE.BufferGeometry; material: THREE.Material; /** takes each item's own colour */ tinted: boolean; casts: boolean }
export interface CloseLevel { looks: Look[]; triangles: number }

const PUBLISHED = (assetsJson as { files: Record<string, unknown> }).files;
/**
 * Models built on this machine and not uploaded: tools/play's shots name them, by id, before the page starts
 * (tools/play/src/local.mjs). Only a page served from this machine looks.
 */
const LOCAL: Record<string, string> = ['localhost', '127.0.0.1', '[::1]'].includes(globalThis.location?.hostname) ? ((globalThis as { __localModels?: Record<string, string> }).__localModels ?? {}) : {};

const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const scene = async (id: string): Promise<THREE.Object3D> => (LOCAL[id] ? (await gltf.loadAsync(LOCAL[id])).scene : model(id));

const isMesh = (o: THREE.Object3D): o is THREE.Mesh => (o as THREE.Mesh).isMesh;
const meshes = (o: THREE.Object3D) => { const out: THREE.Mesh[] = []; o.traverse((q) => { if (isMesh(q)) out.push(q); }); return out; };

/** a mesh's geometry in the file's own frame, unpacked: the files hold small whole numbers under a scaled node */
function baked(mesh: THREE.Mesh, names: Record<string, number>) {
  const g = new THREE.BufferGeometry(), src = mesh.geometry;
  for (const [name, size] of Object.entries(names)) {
    const a = src.getAttribute(name);
    if (!a) continue;
    const v = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) v[i * size + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(v, size));
  }
  g.setIndex(src.index ? new THREE.BufferAttribute(Uint32Array.from(src.index.array), 1) : null);
  return g.applyMatrix4(mesh.matrixWorld);
}
const count = (g: THREE.BufferGeometry) => (g.index?.count ?? g.getAttribute('position').count) / 3;
const level = (looks: Look[]): CloseLevel => ({ looks, triangles: looks.reduce((a, l) => a + count(l.geometry), 0) });

/** the dirt the kits paint over wheels and sills, evenly: the shade baked into the file stays under it */
function dirty(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position'), c = g.getAttribute('color'), { foot = 0, footH = 1, patch = 0, toward = '#000000' } = ROAD_DIRT, to = rgb(toward);
  for (let i = 0; i < c.count; i++) {
    const k = foot * Math.max(0, 1 - Math.max(0, p.getY(i)) / footH) * 0.82 * 0.55 + patch * 0.5 * 0.35;
    c.setXYZ(i, c.getX(i) * (1 - k) + to[0] * k * 0.8, c.getY(i) * (1 - k) + to[1] * k * 0.8, c.getZ(i) * (1 - k) + to[2] * k * 0.8);
  }
}

/** L0 to L2 of a vehicle: its materials by name (tools/art/blender/build_vehicle.py), paint tinted per vehicle */
function vehicleLevels(root: THREE.Object3D, materials: Record<string, THREE.Material>): CloseLevel[] {
  return [0, 1, 2].map((k) => {
    const node = root.children.find((c) => c.name === `L${k}` || c.name.startsWith(`L${k}_`));
    if (!node) throw new Error(`no level L${k} in it: ${root.children.map((c) => c.name).join(', ')}`);
    const looks = meshes(node).map((m): Look => {
      const name = (m.material as THREE.Material).name, material = materials[name], geometry = baked(m, name === 'glass' ? { position: 3, normal: 3 } : { position: 3, normal: 3, color: 3 });
      if (!material) throw new Error(`L${k} has an unknown material "${name}"`);
      if (name !== 'glass') { if (!geometry.getAttribute('color')) throw new Error(`L${k} has no colours`); dirty(geometry); }
      return { geometry, material, tinted: name === 'paint', casts: name !== 'glass' };
    });
    if (!looks.some((l) => l.tinted)) throw new Error(`L${k} has nothing painted`);
    return level(looks);
  });
}

/** a scanned thing's pieces, each on its own base; the scans' materials as they are, as in /lab/art's Sunlit */
function thingPieces(root: THREE.Object3D, split: boolean, sink: number): CloseLevel[] {
  let nodes = root.children.filter((c) => meshes(c).length);
  while (nodes.length === 1 && !isMesh(nodes[0]) && nodes[0].children.length > 1) nodes = nodes[0].children.filter((c) => meshes(c).length);
  // (a scan's own lower levels lie on top of its first)
  const first = nodes.filter((c) => !/lod_?[1-9]/i.test(c.name)), use = first.length ? first : nodes;
  return (split ? use.map((n) => [n]) : [use]).map((list) => {
    const looks = list.flatMap(meshes).map((m): Look => {
      const material = m.material as THREE.MeshStandardMaterial;
      // leaves: cut out, not blended, or they would sort wrongly among themselves
      if (material.transparent) { material.transparent = false; material.depthWrite = true; material.alphaTest = 0.4; }
      return { geometry: baked(m, { position: 3, normal: 3, uv: 2 }), material, tinted: true, casts: true };
    });
    const box = boxOf(looks), c = box.getCenter(new THREE.Vector3());
    for (const l of looks) l.geometry.translate(-c.x, -box.min.y - sink, -c.z);
    return level(looks);
  });
}
function boxOf(looks: Look[]) {
  const box = new THREE.Box3();
  for (const { geometry: g } of looks) { g.computeBoundingBox(); box.union(g.boundingBox!); }
  return box;
}
/** says so where a model isn't about the size its kit takes the ground for */
function fits(looks: Look[], [w, d, h]: V3, slack: number) {
  const s = boxOf(looks).getSize(new THREE.Vector3());
  if (s.x > w * slack || s.z > d * slack || s.y > h * slack || s.y < h / slack / 2) throw new Error(`it is ${[s.x, s.z, s.y].map((v) => v.toFixed(2)).join(' × ')} m, not about ${w} × ${d} × ${h}`);
}

export class Library {
  /** the files that are there but were left out, and why */
  readonly failed: Record<string, string> = {};
  private levels = new Map<string, CloseLevel[]>();
  private glass: THREE.Material | null = null;

  /** the ids of the files that are in */
  get ids() { return [...this.levels.keys()]; }

  /** a vehicle's three levels, or the one level of the piece of a thing that `c` names */
  of(c: Closeup): CloseLevel[] {
    const l = this.levels.get(c.model)!;
    return c.model in GEAR || c.model in WILD ? [l[(c.piece ?? 0) % l.length]] : l;
  }

  /** `making`: the kits' own materials (kit/materials.ts), still loading perhaps: the files load beside them */
  async load(making: Promise<Map<string, THREE.Material>>): Promise<this> {
    const files = CLOSEUPS.filter((id) => isPublished(PUBLISHED, id) || LOCAL[id]).map((id) => ({ id, file: within(scene(id), DOWNLOAD_LIMIT).then((root) => ({ root }), (e: Error) => ({ e })) }));
    const materials = await making;
    // (seen through, with the sky on it; the code-built panes are dark and solid, and so are the modelled ones from afar)
    const glass = new THREE.MeshStandardNodeMaterial({ color: '#0b1216', roughness: 0.05, metalness: 0, transparent: true, opacity: 0.38, depthWrite: false });
    glass.name = 'kit clear glass';
    this.glass = glass;
    const by = { paint: materials.get('gloss')!, trim: materials.get('paint')!, metal: materials.get('steel')!, glass };
    await Promise.all(files.map(async ({ id, file }) => {
      try {
        const got = await file;
        if ('e' in got) throw got.e;
        const { root } = got, thing = GEAR[id] ?? WILD[id];
        root.updateMatrixWorld(true);
        if (!thing) { this.levels.set(id, vehicleLevels(root, by)); return; }
        // (plants and stones sit a little in the ground, so none hovers on a slope)
        const pieces = thingPieces(root, !!thing.split, id in WILD ? 0.02 : 0);
        for (const p of pieces) fits(p.looks, thing.size, id in WILD ? 2.5 : 1.4);
        this.levels.set(id, pieces);
      } catch (e) {
        this.failed[id] = (e as Error).message;
        console.warn(`model ${id} left out: ${this.failed[id]}`);
      }
    }));
    return this;
  }

  /** what was made here; the files' own materials and textures stay in the engine's cache */
  dispose() { this.glass?.dispose(); }
}
