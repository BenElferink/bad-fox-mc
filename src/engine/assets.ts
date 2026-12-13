// Loads the game's CC0 art from Vercel Blob (the manifest is src/engine/assets.json, written by tools/art), plus the
// guest bikes of the trait library (data/traits/manifest.json). Shared by /play and the lab. Everything is cached per URL.
import * as THREE from 'three/webgpu';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import assetsJson from './assets.json';

const FILES = (assetsJson as { files: Record<string, { url: string; bytes: number }> }).files;

const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const tex = new THREE.TextureLoader();
const hdr = new HDRLoader();
const cache = new Map<string, Promise<unknown>>();
let bytes = 0;
/** bytes of art assets requested so far (sizes from the manifest) */
export const loadedBytes = () => bytes;

function once<T>(key: string, make: () => Promise<T>): Promise<T> {
  let p = cache.get(key) as Promise<T> | undefined;
  if (!p) {
    p = make();
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}
function url(key: string) {
  const f = FILES[key];
  if (!f) throw new Error(`no art asset ${key}`);
  return f;
}

export interface TexSet { diff: THREE.Texture; nor: THREE.Texture; arm: THREE.Texture }

/** A Poly Haven texture set: colour (sRGB), GL normal and ARM (AO, roughness, metalness in R, G, B). Repeating. */
export function textureSet(id: string): Promise<TexSet> {
  return once(`tex/${id}`, async () => {
    const [diff, nor, arm] = await Promise.all(['diff', 'nor', 'arm'].map((m) => {
      const f = url(`tex/${id}/${m}`);
      bytes += f.bytes;
      return tex.loadAsync(f.url);
    }));
    for (const t of [diff, nor, arm]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
    }
    diff.colorSpace = THREE.SRGBColorSpace;
    return { diff, nor, arm };
  });
}

/** A sky: the 1k HDR for lighting and the 4k JPG background (already tone-mapped, sRGB). */
export function sky(id: string): Promise<{ light: THREE.DataTexture; back: THREE.Texture }> {
  return once(`sky/${id}`, async () => {
    const l = url(`sky/${id}/light`), b = url(`sky/${id}/back`);
    bytes += l.bytes + b.bytes;
    const [light, back] = await Promise.all([hdr.loadAsync(l.url), tex.loadAsync(b.url)]);
    light.mapping = THREE.EquirectangularReflectionMapping;
    back.mapping = THREE.EquirectangularReflectionMapping;
    back.colorSpace = THREE.SRGBColorSpace;
    return { light, back };
  });
}

/** A Poly Haven prop (GLB). Returns its scene; clone before placing. */
export function model(id: string): Promise<THREE.Group> {
  return once(`models/${id}`, async () => {
    const f = url(`models/${id}`);
    bytes += f.bytes;
    const g: GLTF = await gltf.loadAsync(f.url);
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
    });
    return g.scene;
  });
}

/**
 * A prop, re-centred on its own base (x, z centred, y from 0). Several Poly Haven files ship variants side by side
 * as top-level nodes (a clean and an aged hydrant): `pick` keeps the top-level nodes whose names it accepts.
 */
export async function prop(id: string, pick?: (name: string) => boolean): Promise<THREE.Group> {
  const scene = await model(id);
  const o = new THREE.Group();
  for (const c of scene.children) if (!pick || pick(c.name)) o.add(c.clone(true));
  if (!o.children.length) throw new Error(`${id}: no node matches`);
  o.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(o);
  const holder = new THREE.Group();
  holder.add(o);
  o.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
  holder.name = id;
  return holder;
}

/** A guest bike (data/traits/manifest.json bikes[id]). */
export function bikeScene(u: string): Promise<GLTF> {
  return once(u, () => gltf.loadAsync(u));
}
