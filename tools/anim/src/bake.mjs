// Bakes every clip, per gender, into one GLB per set (build/sets/<set>_<g>.glb) plus build/clips.json (metadata).
//  - retargeted: the UAL clips named in sources.json, on that gender's rig (src/anim/retarget.ts)
//  - hand-keyed: src/anim/clips, sampled on that gender's rig (src/anim/keyed.ts), so grips and lying heights fit its
//    proportions
// Each GLB holds the gender's joint hierarchy at rest (nodes named exactly as in the trait GLBs, so three.js binds the
// tracks to a composed fox's bones by name) and one animation per clip: a rotation track per bone in the clip's mask, and
// the Pelvis translation for clips that move the body. Keyframes the curve doesn't need are dropped (resample) and the
// buffers are meshopt-compressed, like the trait library.
// bun src/bake.mjs [--keyed-only]   (--keyed-only skips the UAL clips: no fetch needed)
import fs from 'node:fs';
import path from 'node:path';
import { Document } from '@gltf-transform/core';
import { resample, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { BUILD, DATA, FPS, GENDERS, TOOL, bakeSources, readJSON, writeJSON, round } from './config.mjs';
import { io } from './gltf.mjs';
import { buildSkeleton, UPPER, LOWER } from '../../../src/anim/rig.ts';
import { sampleClip } from '../../../src/anim/keyed.ts';
import { retarget } from '../../../src/anim/retarget.ts';
import { measureLocomotion, endsLying, liftOntoFloor } from '../../../src/anim/measure.ts';
import { KEYED_CLIPS, setOf } from '../../../src/anim/clips/index.ts';

const KEYED_ONLY = process.argv.includes('--keyed-only');
// taken before anything is read, and written down once every set is: staleBake() (config.mjs) goes by it
const sources = bakeSources();
fs.rmSync(path.join(BUILD, 'bake.json'), { force: true });
const RIGS = readJSON(path.join(DATA, 'rigs.json'));
const SOURCES = readJSON(path.join(TOOL, 'src/sources.json')).clips;
const maskOf = (m) => (m === 'upper' ? UPPER : m === 'lower' ? LOWER : null);
const LOCO = new Set(['walk', 'jog', 'run']);

const packs = {};
if (!KEYED_ONLY) {
  const { loadPack } = await import('./ual.mjs');
  for (const n of [1, 2]) packs[n] = await loadPack(n);
}

/** The UAL clip for one of our names: the first candidate (pack order) that passes the 'ends' test on this rig. */
const chosen = {};
function pick(name, spec, sk) {
  const order = spec.pack ? [spec.pack] : [1, 2];
  const cands = chosen[name] ? [chosen[name]] : order.flatMap((n) => spec.try.flatMap((re) => packs[n].clips.filter((c) => new RegExp(re, 'i').test(c.name)).map((clip) => ({ n, clip }))));
  const tried = new Set();
  for (const c of cands) {
    const key = `${c.n}:${c.clip.name}`;
    if (tried.has(key)) continue;
    tried.add(key);
    const s = retarget(sk, packs[c.n].rig, c.clip, packs[c.n].map, { root: spec.root, range: spec.range, speed: spec.speed });
    if (spec.ends && endsLying(sk, s) !== spec.ends) continue;
    chosen[name] = c;
    return { s, source: `ual${c.n}:${c.clip.name}` };
  }
  if (spec.optional) { console.warn(`${name}: no UAL clip matches ${spec.try.join(' | ')}; skipped (optional)`); return null; }
  throw new Error(`${name}: no UAL clip matches ${spec.try.join(' | ')}${spec.ends ? ` and ends face ${spec.ends}` : ''} (see build/ual.txt)`);
}

const meta = {};
const sets = {}; // set -> gender -> [{ sampled, loop }]
for (const g of GENDERS) {
  const rig = RIGS[g];
  const sk = buildSkeleton(rig);
  const add = (set, s, m) => {
    ((sets[set] ??= {})[g] ??= []).push(s);
    if (g === GENDERS[0]) meta[s.name] = m;
    else if (meta[s.name].duration !== +s.duration.toFixed(4)) console.warn(`${s.name}: ${g} duration ${s.duration} differs from ${GENDERS[0]}`);
    else {
      // one entry serves both genders: say so when this one's would have been another
      const was = meta[s.name], ev = m.events ?? [], evWas = was.events ?? [];
      const late = ev.length !== evWas.length ? Infinity : Math.max(0, ...ev.map((e, i) => Math.abs(e.t - evWas[i].t)));
      if (late > 0.05 || Math.abs((m.speed ?? 0) - (was.speed ?? 0)) > 0.05) console.warn(`${s.name}: ${g} has other step times or speed than ${GENDERS[0]} (${JSON.stringify([m.speed, m.events])}); clips.json keeps ${GENDERS[0]}'s`);
    }
  };
  if (!KEYED_ONLY)
    for (const [name, spec] of Object.entries(SOURCES)) {
      const got = pick(name, spec, sk);
      if (!got) continue;
      const { s, source } = got;
      s.name = name;
      const m = { set: spec.set, duration: +s.duration.toFixed(4), loop: spec.loop, mask: 'full', additive: false, source };
      // on its feet: the balls of the feet no lower than at rest (the mannequin's feet sit deeper than the fox's)
      if (!spec.ends) { const lift = liftOntoFloor(sk, s); if (lift) console.log(`${name} (${g}): pelvis raised ${(lift * 100).toFixed(1)} cm onto the floor`); }
      if (LOCO.has(name)) {
        const l = measureLocomotion(sk, s);
        // the authored root motion is the truer speed when the source has it; the planted feet otherwise
        const rm = Math.hypot(s.speed[0], s.speed[2]);
        m.speed = +(rm > 0.05 ? rm : l.speed).toFixed(3);
        m.events = l.events;
        console.log(`${name} (${g}): ${m.speed} m/s (root motion ${rm.toFixed(2)}, planted feet ${l.speed.toFixed(2)})`);
      }
      if (spec.root === 'keep') m.rootOffset = round(s.rootOffset, 4);
      // the travel as runtime curves (metres, fox space) at 15 Hz: the game moves the fox along them
      if (s.rootMotion && Math.hypot(...s.rootOffset) > 1e-3) {
        const step = Math.max(1, Math.round(FPS / 15)), at = (i, k) => +s.rootMotion[i * 3 + k].toFixed(4);
        const idx = s.times.map((_, i) => i).filter((i) => i % step === 0 || i === s.times.length - 1);
        m.curves = { rootX: idx.map((i) => [+s.times[i].toFixed(4), at(i, 0)]), rootZ: idx.map((i) => [+s.times[i].toFixed(4), at(i, 2)]) };
      }
      add(spec.set, s, m);
    }
  for (const clip of KEYED_CLIPS) {
    const s = sampleClip(sk, clip, FPS, maskOf);
    add(setOf(clip), s, {
      set: setOf(clip), duration: +clip.duration.toFixed(4), loop: !!clip.loop, mask: clip.mask ?? 'full', additive: !!clip.additive, source: 'keyed',
      ...(clip.events?.length && { events: clip.events }), ...(clip.curves && { curves: clip.curves }), ...(clip.about && { about: clip.about }),
    });
  }
}

// ---- write one GLB per set and gender ---------------------------------------------------------------------------------

async function writeSet(set, g, clips) {
  const rig = RIGS[g];
  const doc = new Document();
  const buf = doc.createBuffer();
  const scene = doc.createScene(set);
  const top = doc.createNode('anim_root').setMatrix(rig.root);
  scene.addChild(top);
  const nodes = {};
  for (const j of rig.joints) {
    const n = doc.createNode(j.node).setTranslation(j.t).setRotation(j.r).setScale(j.s);
    (j.parent ? nodes[j.parent] : top).addChild(n);
    nodes[j.name] = n;
  }
  const acc = (arr, type) => doc.createAccessor().setType(type).setArray(new Float32Array(arr)).setBuffer(buf);
  for (const s of clips) {
    const anim = doc.createAnimation(s.name);
    const input = acc(s.times, 'SCALAR');
    const track = (node, pathName, values, type) => {
      const smp = doc.createAnimationSampler().setInput(input).setOutput(acc(values, type)).setInterpolation('LINEAR');
      anim.addSampler(smp).addChannel(doc.createAnimationChannel().setTargetNode(node).setTargetPath(pathName).setSampler(smp));
    };
    for (const [b, r] of Object.entries(s.rot)) if (nodes[b]) track(nodes[b], 'rotation', r, 'VEC4');
    if (s.pelvis) track(nodes.Pelvis, 'translation', s.pelvis, 'VEC3');
  }
  await doc.transform(resample({ tolerance: 1e-4 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const file = path.join(BUILD, 'sets', `${set}_${g}.glb`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  await io.write(file, doc);
  return fs.statSync(file).size;
}

let total = 0;
for (const [set, byG] of Object.entries(sets))
  for (const [g, clips] of Object.entries(byG)) {
    const bytes = await writeSet(set, g, clips);
    total += bytes;
    console.log(`${set}_${g}: ${clips.length} clips, ${(bytes / 1024).toFixed(0)} KB`);
  }
writeJSON(path.join(BUILD, 'clips.json'), meta);
writeJSON(path.join(BUILD, 'bake.json'), { sources, keyedOnly: KEYED_ONLY });
console.log(`${Object.keys(meta).length} clips, ${Object.keys(sets).length} sets, ${(total / 1e6).toFixed(2)} MB for both genders`);
