// Compose a Bad Fox from its on-chain traits with our trait library (data/traits/manifest.json, served from Vercel
// Blob). Ported from tools/traits/preview/compose.js and the seed prototype's fox.js; see docs/traits.md.
// Each part GLB carries the full raw rig of its gender; its skinned meshes are rebound to the skin's bones by name.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export const CATS = ['Skin', 'Clothes', 'Headwear', 'Eyewear', 'Ear', 'Back'] as const;
export type PartCat = (typeof CATS)[number];
export const FOX_H = 1.75;

export interface TraitsFile {
  cats: string[];
  values: Record<string, string[]>;
  /** foxes[n - 1] is fox #n: one value index per category in `cats`, -1 = none */
  foxes: number[][];
}

export interface Manifest {
  version: number;
  base: string;
  parts: Record<string, { full: string; lod: string; bytes: number; lodBytes: number }>;
  skinColor: Record<string, string>;
  notes?: Record<string, string>;
}

export interface FoxTraits {
  id: number;
  gender: 'F' | 'M';
  /** category -> on-chain value, e.g. { Skin: '(F) Aqua', Background: 'Orange' } */
  values: Record<string, string>;
}

export interface Fox extends THREE.Group {
  userData: { traits: FoxTraits; bones: Record<string, THREE.Bone>; rest: Record<string, THREE.Quaternion>; missing: string[]; lod: boolean };
}

export const slugOf = (g: string, c: string, v: string) =>
  `${g}_${c}_${v.replace(/^\(\w\)\s*/, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
/** the trait value without its (F)/(M)/(U) prefix */
export const plain = (v: string) => v.replace(/^\(\w\)\s*/, '');
// three.js sanitises node names ('Female Fox _ L Hand' -> 'Female_Fox___L_Hand')
export const boneKey = (n: string) => n.replace(/^(Female[ _]*Fox[ _]*|MaleFox[ _]*)/, '').replace(/_/g, ' ');

export function traitsOf(traits: TraitsFile, n: number): FoxTraits {
  const row = traits.foxes[n - 1];
  if (!row) throw new Error(`no fox #${n}`);
  const values: Record<string, string> = {};
  traits.cats.forEach((c, i) => {
    if (row[i] >= 0) values[c] = traits.values[c][row[i]];
  });
  return { id: n, gender: values.Gender?.[0] === 'M' ? 'M' : 'F', values };
}

/** The part slugs a fox is built from, skin first. */
export const partSlugs = (t: FoxTraits) => CATS.filter((c) => t.values[c]).map((c) => slugOf(t.gender, c, t.values[c]));

/** Average skin colour of a fox: a placeholder while its parts load. */
export const skinColorOf = (manifest: Manifest, t: FoxTraits) => manifest.skinColor[slugOf(t.gender, 'Skin', t.values.Skin)] ?? '#8a6a55';

export function createComposer({ traits, manifest }: { traits: TraitsFile; manifest: Manifest }) {
  const loader = new GLTFLoader();
  const cache = new Map<string, Promise<GLTF>>();
  // parts come only from our own library on Vercel Blob: never IPFS, nftcdn or another host
  const base = new URL(manifest.base);
  if (base.protocol !== 'https:') throw new Error('trait library must be served over https');

  function load(slug: string, lod: boolean): Promise<GLTF> {
    const p = manifest.parts[slug];
    if (!p) return Promise.reject(new Error(`no part ${slug}`));
    const url = lod ? p.lod : p.full;
    if (new URL(url).origin !== base.origin) return Promise.reject(new Error(`part ${slug} is not in the trait library`));
    let g = cache.get(url);
    if (!g) {
      g = loader.loadAsync(url);
      g.catch(() => cache.delete(url)); // a failed download can be retried
      cache.set(url, g);
    }
    return g;
  }

  async function compose(n: number, { lod = false, height = FOX_H }: { lod?: boolean; height?: number } = {}): Promise<Fox> {
    const t = traitsOf(traits, n);
    const slugs = partSlugs(t);
    const missing: string[] = [];
    const [skin, ...parts] = await Promise.all(slugs.map((s) => load(s, lod)));
    const root = SkeletonUtils.clone(skin.scene);
    const bones: Record<string, THREE.Bone> = {};
    let body: THREE.SkinnedMesh | null = null;
    root.traverse((o) => {
      if ((o as THREE.Bone).isBone) bones[boneKey(o.name)] = o as THREE.Bone;
      if ((o as THREE.SkinnedMesh).isSkinnedMesh && !body) body = o as THREE.SkinnedMesh;
    });
    const arm = (body as THREE.SkinnedMesh | null)?.parent;
    if (!arm || !bones.Pelvis) throw new Error(`skin ${slugs[0]} has no rig`);

    parts.forEach((p, i) => {
      const meshes: THREE.SkinnedMesh[] = [];
      SkeletonUtils.clone(p.scene).traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh);
      });
      for (const m of meshes) {
        const nb = m.skeleton.bones.map((b) => bones[boneKey(b.name)]);
        if (nb.some((b) => !b)) {
          missing.push(slugs[i + 1]);
          continue;
        }
        const bm = m.bindMatrix.clone();
        arm.add(m);
        m.bind(new THREE.Skeleton(nb, m.skeleton.boneInverses), bm);
      }
    });
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.frustumCulled = false; // skinned bounds don't follow the pose
      for (const mt of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const map = (mt as THREE.MeshStandardMaterial).map;
        if (map) map.anisotropy = 4;
      }
    });

    // feet on the ground, pelvis on the axis, fixed height
    const inner = new THREE.Group();
    inner.add(root);
    const fox = new THREE.Group() as Fox;
    fox.add(inner);
    fox.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, true);
    inner.scale.setScalar(height / (box.max.y - box.min.y));
    fox.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(root, true);
    const pv = bones.Pelvis.getWorldPosition(new THREE.Vector3());
    inner.position.set(-pv.x, -box2.min.y, -pv.z);
    const rest: Record<string, THREE.Quaternion> = {};
    for (const k in bones) rest[k] = bones[k].quaternion.clone();
    fox.userData = { traits: t, bones, rest, missing, lod };
    fox.name = `Bad Fox #${n}`;
    return fox;
  }

  return { compose, traitsOf: (n: number) => traitsOf(traits, n) };
}

export type Composer = ReturnType<typeof createComposer>;

/**
 * Frees what compose() made for one fox: its skeletons (bone textures). Geometries, materials and textures are shared
 * with the composer's part cache and stay.
 */
export function disposeFox(fox: Fox) {
  fox.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh) m.skeleton.dispose();
  });
  fox.removeFromParent();
}
