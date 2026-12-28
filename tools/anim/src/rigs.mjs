// Reads each gender's rest rig from the trait library (one Skin part per gender, from our own Blob store) into
// data/anim/rigs.json: every joint's canonical name, GLB node name, parent and rest TRS, the world matrix of the
// Pelvis' parent, and metres per rig unit for a bare 1.75 m fox (src/fox/compose.ts scales each composed fox to
// 1.75 m including its headwear, so tall hats make a fox a few percent smaller; clips are rotations, so they don't care).
import path from 'node:path';
import { DATA, TRAITS, readJSON, writeJSON, round } from './config.mjs';
import { readGLB, apply, mul } from './gltf.mjs';
import { canonical, BONES } from '../../../src/anim/rig.ts';

const parts = readJSON(TRAITS).parts;
const out = {};
for (const g of ['F', 'M']) {
  const slug = Object.keys(parts).filter((s) => s.startsWith(`${g}_Skin_`)).sort()[0];
  if (!slug) throw new Error(`no ${g} skin in the trait manifest`);
  const doc = await readGLB(parts[slug].full);
  const root = doc.getRoot();
  const skin = root.listSkins()[0];
  if (!skin) throw new Error(`${slug} has no skin`);
  const joints = skin.listJoints();
  const set = new Set(joints);
  const pelvis = joints.find((j) => canonical(j.getName()) === 'Pelvis');
  if (!pelvis) throw new Error(`${slug}: no Pelvis joint`);
  const list = joints.map((j) => {
    const p = j.getParentNode();
    return { name: canonical(j.getName()), node: j.getName(), parent: p && set.has(p) ? canonical(p.getName()) : null, t: j.getTranslation(), r: j.getRotation(), s: j.getScale() };
  });
  const names = new Set(list.map((j) => j.name));
  const missing = BONES.filter((b) => !names.has(b));
  if (missing.length) throw new Error(`${slug}: rig lacks ${missing.join(', ')}`);
  const extra = list.filter((j) => !BONES.includes(j.name)).map((j) => j.name);
  // parents first, in BONES order (buildSkeleton adds each joint under its parent)
  list.sort((a, b) => BONES.indexOf(a.name) - BONES.indexOf(b.name));
  // bare-fox height: the skinned meshes' bind-pose bounds in world space, the way three.js skins them: a vertex goes
  // through its node's own matrix (the bind matrix), the joint's inverse bind matrix and the joint's world matrix
  // (the same for every joint at rest, so the Pelvis' is used). The positions are quantized (KHR_mesh_quantization):
  // accessor min/max are raw integers, so they are normalized here like the GPU does.
  const pi = joints.indexOf(pelvis);
  const bindWorld = mul(pelvis.getWorldMatrix(), Array.from(skin.getInverseBindMatrices().getElement(pi, [])));
  const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };
  let lo = Infinity, hi = -Infinity;
  for (const n of root.listNodes()) {
    const m = n.getMesh();
    if (!m || n.getSkin() !== skin) continue;
    const w = mul(bindWorld, n.getMatrix());
    for (const prim of m.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      const k = pos.getNormalized() ? 1 / NORM[pos.getComponentType()] : 1;
      const mn = pos.getMin([]).map((v) => v * k), mx = pos.getMax([]).map((v) => v * k);
      for (let c = 0; c < 8; c++) {
        const y = apply(w, [c & 1 ? mx[0] : mn[0], c & 2 ? mx[1] : mn[1], c & 4 ? mx[2] : mn[2]])[1];
        lo = Math.min(lo, y); hi = Math.max(hi, y);
      }
    }
  }
  const parent = pelvis.getParentNode();
  out[g] = round({ gender: g, from: slug, root: parent ? parent.getWorldMatrix() : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], unitM: 1.75 / (hi - lo), joints: list.filter((j) => BONES.includes(j.name)) }, 6);
  console.log(`${g}: ${list.length} joints from ${slug}, ${(hi - lo).toFixed(3)} units tall${extra.length ? `, ignoring ${extra.join(', ')}` : ''}`);
}
writeJSON(path.join(DATA, 'rigs.json'), out);
