// Compose a Bad Fox from its on-chain traits with the trait library (data/traits/manifest.json).
// Each part GLB carries the full raw rig; its skinned meshes are rebound to the skin's bones by name.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export const CATS = ['Skin', 'Clothes', 'Headwear', 'Eyewear', 'Ear', 'Back'];
export const FOX_H = 1.75;
export const slugOf = (g, c, v) => `${g}_${c}_${v.replace(/^\(\w\)\s*/, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}`;
// three.js sanitises node names ('Female Fox _ L Hand' -> 'Female_Fox___L_Hand')
export const boneKey = n => n.replace(/^(Female[ _]*Fox[ _]*|MaleFox[ _]*)/, '').replace(/_/g, ' ');

export function createComposer({ traits, manifest, lod = false, url = u => u }) {
  const loader = new GLTFLoader(); const cache = new Map();
  const load = slug => {
    const p = manifest.parts[slug]; if (!p) return Promise.reject(new Error('no part ' + slug));
    const u = url(lod ? p.lod : p.full, slug, lod);
    if (!cache.has(u)) cache.set(u, loader.loadAsync(u)); return cache.get(u);
  };
  const traitsOf = n => { const row = traits.foxes[n - 1]; const o = { id: n }; traits.cats.forEach((c, i) => { if (row[i] >= 0) o[c] = traits.values[c][row[i]]; }); o.g = o.Gender[0]; return o; };
  async function compose(n, { height = FOX_H } = {}) {
    const t = traitsOf(n); const missing = [];
    const slugs = CATS.filter(c => t[c]).map(c => slugOf(t.g, c, t[c]));
    const [skin, ...parts] = await Promise.all(slugs.map(load));
    const root = SkeletonUtils.clone(skin.scene);
    const bones = {}; let body = null;
    root.traverse(o => { if (o.isBone) bones[boneKey(o.name)] = o; if (o.isSkinnedMesh && !body) body = o; });
    const arm = body.parent;
    parts.forEach((p, i) => {
      const meshes = []; SkeletonUtils.clone(p.scene).traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
      for (const m of meshes) {
        const nb = m.skeleton.bones.map(b => bones[boneKey(b.name)]);
        if (nb.some(b => !b)) { missing.push(slugs[i + 1]); continue; }
        const bm = m.bindMatrix.clone(); arm.add(m); m.bind(new THREE.Skeleton(nb, m.skeleton.boneInverses), bm);
      }
    });
    root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    // feet on the ground, pelvis on the axis, fixed height
    const inner = new THREE.Group(); inner.add(root); const fox = new THREE.Group(); fox.add(inner);
    fox.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, true); inner.scale.setScalar(height / (box.max.y - box.min.y)); fox.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(root, true); const pv = bones.Pelvis.getWorldPosition(new THREE.Vector3());
    inner.position.set(-pv.x, -box2.min.y, -pv.z);
    fox.userData = { traits: t, bones, missing };
    return fox;
  }
  return { compose, traitsOf };
}
