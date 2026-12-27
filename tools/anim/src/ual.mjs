// Reads a Universal Animation Library pack: its armature (as a SourceRig for src/anim/retarget.ts), the fox->source
// bone map, and its clips sampled at 30 fps. Packs that ship only FBX are converted once with Blender (fbx2glb.py).
// bun src/ual.mjs --list   prints every clip of both packs, and the bone map, to build/ual.txt
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { BUILD, BLENDER, FPS, TOOL, readJSON, ualDir, walk } from './config.mjs';
import { readGLB } from './gltf.mjs';

const norm = (n) => n.toLowerCase().replace(/^.*[:|]/, '').replace(/^(def|org|mch|bip0?1|armature)[-_ .]?/, '').replace(/[-_. ]/g, '');
const MAP = readJSON(path.join(TOOL, 'src/ual_map.json'));
const mirror = (b) => b.replace(/^L /, 'R ');
const mirrorCand = (c) => c.replace(/_l(?=$|_end$)/, '_r').replace(/^left/, 'right').replace(/l$/, 'r');

/** The pack's glTF files, converting FBX with Blender the first time. */
function packFiles(n) {
  const dir = ualDir(n);
  let files = walk(dir, ['.glb', '.gltf']);
  if (files.length) return files;
  const fbx = walk(dir, ['.fbx']);
  if (!fbx.length) throw new Error(`UAL ${n}: no .glb, .gltf or .fbx under ${dir}`);
  const out = path.join(BUILD, `ual${n}_glb`);
  files = fs.existsSync(out) ? walk(out, ['.glb']) : [];
  if (files.length < fbx.length) {
    fs.mkdirSync(out, { recursive: true });
    execFileSync(BLENDER, ['-b', '--factory-startup', '-P', path.join(TOOL, 'src/fbx2glb.py'), '--', dir, out], { stdio: 'inherit' });
    files = walk(out, ['.glb']);
  }
  return files;
}

// ---- sampling ---------------------------------------------------------------------------------------------------------

function slerp(a, b, t) {
  let [bx, by, bz, bw] = b;
  let d = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (d < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; d = -d; }
  let s0 = 1 - t, s1 = t;
  if (d < 0.9995) { const th = Math.acos(d), s = Math.sin(th); s0 = Math.sin((1 - t) * th) / s; s1 = Math.sin(t * th) / s; }
  const o = [a[0] * s0 + bx * s1, a[1] * s0 + by * s1, a[2] * s0 + bz * s1, a[3] * s0 + bw * s1];
  const l = Math.hypot(...o);
  return o.map((v) => v / l);
}

/** Samples one glTF animation sampler at time t (LINEAR, STEP and CUBICSPLINE). */
function sampleAt(sampler, t, size, isQuat) {
  const times = sampler.getInput().getArray(), vals = sampler.getOutput().getArray();
  const interp = sampler.getInterpolation(), cubic = interp === 'CUBICSPLINE';
  const stride = cubic ? size * 3 : size;
  const at = (i, off = cubic ? size : 0) => Array.from(vals.subarray(i * stride + off, i * stride + off + size));
  if (t <= times[0]) return at(0);
  const last = times.length - 1;
  if (t >= times[last]) return at(last);
  let i = 0;
  while (times[i + 1] < t) i++;
  const dt = times[i + 1] - times[i], u = (t - times[i]) / dt;
  if (interp === 'STEP') return at(i);
  if (!cubic) return isQuat ? slerp(at(i), at(i + 1), u) : at(i).map((v, k) => v + (at(i + 1)[k] - v) * u);
  const p0 = at(i), m0 = at(i, 2 * size), p1 = at(i + 1), m1 = at(i + 1, 0);
  const u2 = u * u, u3 = u2 * u;
  const o = p0.map((_, k) => (2 * u3 - 3 * u2 + 1) * p0[k] + (u3 - 2 * u2 + u) * dt * m0[k] + (-2 * u3 + 3 * u2) * p1[k] + (u3 - u2) * dt * m1[k]);
  if (!isQuat) return o;
  const l = Math.hypot(...o);
  return o.map((v) => v / l);
}

// ---- pack -------------------------------------------------------------------------------------------------------------

/** Loads a pack: { rig, map, clips: SourceClip[] (with .file) }. All files must share one armature. */
export async function loadPack(n) {
  let rig = null, map = null, hipsName = null;
  const clips = [];
  for (const file of packFiles(n)) {
    const doc = await readGLB(file);
    const root = doc.getRoot();
    const skin = root.listSkins()[0];
    const nodes = skin ? skin.listJoints() : root.listNodes().filter((x) => x.listChildren().length || x.getName());
    const set = new Set(nodes);
    if (!rig) {
      const joints = nodes.map((j) => {
        const p = j.getParentNode();
        return { name: j.getName(), parent: p && set.has(p) ? p.getName() : null, t: j.getTranslation(), r: j.getRotation(), s: j.getScale() };
      });
      const top = nodes.find((j) => !set.has(j.getParentNode()));
      const parent = top?.getParentNode();
      rig = { joints, root: parent ? parent.getWorldMatrix() : undefined };
      map = boneMap(joints.map((j) => j.name));
      hipsName = map.Pelvis;
    }
    for (const a of root.listAnimations()) {
      let end = 0;
      for (const s of a.listSamplers()) end = Math.max(end, s.getInput().getMax([])[0]);
      const frames = Math.max(2, Math.round(end * FPS) + 1);
      const rot = {};
      let hips;
      for (const ch of a.listChannels()) {
        const node = ch.getTargetNode(), p = ch.getTargetPath(), name = node?.getName();
        if (!name) continue;
        if (p === 'rotation') {
          const out = [];
          let prev = null;
          for (let f = 0; f < frames; f++) {
            const q = sampleAt(ch.getSampler(), f / FPS, 4, true);
            if (prev && prev[0] * q[0] + prev[1] * q[1] + prev[2] * q[2] + prev[3] * q[3] < 0) q.forEach((v, k) => (q[k] = -v));
            out.push(...q); prev = q;
          }
          rot[name] = out;
        } else if (p === 'translation' && name === hipsName) {
          hips = [];
          for (let f = 0; f < frames; f++) hips.push(...sampleAt(ch.getSampler(), f / FPS, 3, false));
        }
      }
      clips.push({ name: a.getName(), fps: FPS, rot, hips, frames, file: path.relative(ualDir(n), file) });
    }
  }
  return { rig, map, clips };
}

/** Fox bone -> source joint, from ual_map.json (right side mirrored from the left candidates). */
export function boneMap(sourceNames) {
  const byNorm = new Map(sourceNames.map((s) => [norm(s), s]));
  const map = {};
  for (const [fox, cands] of Object.entries({ ...MAP.map, ...MAP.fingerTips })) {
    for (const [bone, list] of fox.startsWith('L ') ? [[fox, cands], [mirror(fox), cands.map(mirrorCand)]] : [[fox, cands]]) {
      const hit = list.map((c) => byNorm.get(norm(c))).find(Boolean);
      if (hit) map[bone] = hit;
    }
  }
  return map;
}

if (process.argv.includes('--list')) {
  const lines = [];
  for (const n of [1, 2]) {
    const { rig, map, clips } = await loadPack(n);
    lines.push(`# UAL ${n}: ${rig.joints.length} joints, ${clips.length} clips`, `map: ${JSON.stringify(map)}`);
    const unmapped = rig.joints.map((j) => j.name).filter((j) => !Object.values(map).includes(j));
    lines.push(`unmapped joints: ${unmapped.join(', ')}`);
    for (const c of clips) lines.push(`${c.name}\t${((c.frames - 1) / c.fps).toFixed(2)} s\t${c.file}`);
  }
  fs.mkdirSync(BUILD, { recursive: true });
  fs.writeFileSync(path.join(BUILD, 'ual.txt'), lines.join('\n') + '\n');
  console.log(lines.slice(0, 6).join('\n'), `\n… build/ual.txt`);
}
