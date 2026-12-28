// Checks the clips before they ship. Fails (exit 1) on:
//  1. keyed clips: keys out of order or outside the clip, events outside the clip, NaN in a sampled pose (both genders)
//  2. baked sets (when built): a clip of clips.json missing from its set on either gender, NaN or non-unit quaternions,
//     a duration that differs from clips.json
//  3. riding: on all 11 bikes x both genders, through the real FoxAnimator and RideController (live keyed clips):
//     hop on, then riding still, leaning, steering both ways, braking, tucking (the torso must stay within 70 degrees of
//     upright: a reach solver that folds the rider over the bars to touch the grips fails); the worst hand and foot miss after the
//     hands have settled must stay under 1 cm; hop off must end standing beside the bike
//  4. weapons (when measured): every armed back part has its blades, dual ones two (weapons.mjs itself fails when a palm
//     is off the weapon or a pair splits unevenly)
// Warns (no fail) when a standing fight clip pushes a foot more than 3 cm through the floor.
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { BUILD, DATA, GENDERS, TRAITS, readJSON } from './config.mjs';
import { io } from './gltf.mjs';
import { foxFromRig } from '../../../src/anim/headless.ts';
import { sampleClip } from '../../../src/anim/keyed.ts';
import { groundPenetration } from '../../../src/anim/measure.ts';
import { KEYED_CLIPS, FIGHT_CLIPS } from '../../../src/anim/clips/index.ts';
import { FoxAnimator } from '../../../src/anim/animator.ts';
import { RideController } from '../../../src/anim/ride.ts';
import { createLiveLibrary } from '../../../src/anim/live.ts';
import { UPPER, LOWER } from '../../../src/anim/rig.ts';

const RIGS = readJSON(path.join(DATA, 'rigs.json'));
const fails = [], warns = [];
const fail = (m) => { fails.push(m); console.log('FAIL', m); };
const warn = (m) => { warns.push(m); console.log('warn', m); };
const bad = (arr) => arr.some((v) => !Number.isFinite(v));
const maskOf = (m) => (m === 'upper' ? UPPER : m === 'lower' ? LOWER : null);
const tick = () => new Promise((r) => setImmediate(r));

// 1. keyed clips
for (const c of KEYED_CLIPS) {
  const ts = c.keys.map((k) => k.t);
  if (ts.some((t, i) => i && t < ts[i - 1])) fail(`${c.name}: keys out of order`);
  if (ts.some((t) => t < 0 || t > c.duration + 1e-9)) fail(`${c.name}: a key outside 0..${c.duration}`);
  for (const e of c.events ?? []) if (e.t < 0 || e.t > c.duration) fail(`${c.name}: event ${e.name} at ${e.t} is outside the clip`);
}
for (const g of GENDERS) {
  const { sk } = foxFromRig(RIGS[g]);
  for (const c of KEYED_CLIPS) {
    const s = sampleClip(sk, c, 30, maskOf);
    if (Object.values(s.rot).some(bad) || (s.pelvis && bad(s.pelvis))) fail(`${c.name} (${g}): NaN in the sampled pose`);
  }
  for (const c of FIGHT_CLIPS.filter((c) => !c.additive && (c.mask ?? 'full') === 'full' && !/getup/.test(c.name))) {
    const d = groundPenetration(sk, sampleClip(sk, c, 30, maskOf));
    if (d > 0.03) warn(`${c.name} (${g}): a foot goes ${(d * 100).toFixed(1)} cm through the floor`);
  }
}
console.log(`keyed: ${KEYED_CLIPS.length} clips on ${GENDERS.length} genders`);

// 2. baked sets
const SETS = path.join(BUILD, 'sets');
if (fs.existsSync(SETS)) {
  const meta = readJSON(path.join(BUILD, 'clips.json'));
  const bySet = {};
  for (const [n, m] of Object.entries(meta)) (bySet[m.set] ??= []).push(n);
  for (const [set, names] of Object.entries(bySet))
    for (const g of GENDERS) {
      const file = path.join(SETS, `${set}_${g}.glb`);
      if (!fs.existsSync(file)) { fail(`${set}_${g}.glb missing`); continue; }
      const doc = await io.read(file);
      const anims = new Map(doc.getRoot().listAnimations().map((a) => [a.getName(), a]));
      for (const n of names) {
        const a = anims.get(n);
        if (!a) { fail(`${n} missing from ${set}_${g}`); continue; }
        let end = 0;
        for (const smp of a.listSamplers()) {
          end = Math.max(end, smp.getInput().getMax([])[0]);
          const out = smp.getOutput(), arr = Array.from(out.getArray());
          if (bad(arr)) fail(`${n} (${g}): NaN in a track`);
          if (out.getType() === 'VEC4') for (let i = 0; i < arr.length; i += 4) {
            const l = Math.hypot(arr[i], arr[i + 1], arr[i + 2], arr[i + 3]);
            if (Math.abs(l - 1) > 0.01) { fail(`${n} (${g}): quaternion of length ${l.toFixed(3)}`); break; }
          }
        }
        if (Math.abs(end - meta[n].duration) > 1 / 30 + 1e-3) fail(`${n} (${g}): ${end.toFixed(3)} s baked, ${meta[n].duration} s in clips.json`);
      }
    }
  console.log(`baked: ${Object.keys(meta).length} clips in ${Object.keys(bySet).length} sets`);
} else console.log('baked: no build/sets yet (bun run bake), skipped');

// 3. riding
const bikes = readJSON(TRAITS).bikes;
const SCENES = [
  ['still', {}], ['lean left', { lean: 0.6 }], ['lean right', { lean: -0.6 }], ['steer left', { steer: 0.35 }], ['steer right', { steer: -0.35 }],
  ['brake', { brake: 1 }], ['tuck', { speed: 28, throttle: 1 }], ['rough', { rough: 1, speed: 10 }],
];
const rows = [];
for (const [id, bike] of Object.entries(bikes))
  for (const g of GENDERS) {
    const { fox } = foxFromRig(RIGS[g]);
    const lib = createLiveLibrary();
    lib.attach(fox);
    const anim = new FoxAnimator(fox, lib);
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    scene.add(root);
    let steer = null;
    if (bike.rig.steer) {
      steer = new THREE.Group();
      steer.name = bike.rig.steer.node;
      steer.position.fromArray(bike.rig.steer.pivot);
      root.add(steer);
    }
    scene.add(fox);
    const ride = new RideController(anim, root, bike.rig, bike.ride.class);
    const up = new THREE.Vector3(), a = new THREE.Vector3();
    let stoop = 0, stoopAt = '';
    const frames = async (n, input = {}, name = '') => {
      let worst = { hands: 0, feet: 0 };
      for (let i = 0; i < n; i++) {
        ride.set({ ...input });
        if (steer) steer.rotation.y = input.steer ?? 0;
        anim.update(1 / 30);
        await tick();
        if (i > n / 2) worst = { hands: Math.max(worst.hands, ride.miss.hands), feet: Math.max(worst.feet, ride.miss.feet) };
        const torso = up.copy(anim.bones.Neck.getWorldPosition(a)).sub(anim.bones.Pelvis.getWorldPosition(new THREE.Vector3())).normalize();
        const deg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(torso.y, -1, 1)));
        if (deg > stoop) { stoop = deg; stoopAt = name; }
      }
      return worst;
    };
    const mounted = ride.mount();
    for (let i = 0; i < 120 && ride.state !== 'riding'; i++) { anim.update(1 / 30); await tick(); }
    await Promise.race([mounted, tick()]);
    if (ride.state !== 'riding') { fail(`${id} (${g}): still ${ride.state} after 4 s of hop_on`); continue; }
    let worst = { hands: 0, feet: 0 }, where = '';
    for (const [name, input] of SCENES) {
      const m = await frames(30, input, name);
      if (m.hands > worst.hands || m.feet > worst.feet) where = name;
      worst = { hands: Math.max(worst.hands, m.hands), feet: Math.max(worst.feet, m.feet) };
    }
    const p = fox.getWorldPosition(new THREE.Vector3());
    if (bad(p.toArray())) fail(`${id} (${g}): NaN fox position`);
    const off = ride.dismount();
    for (let i = 0; i < 90 && ride.state !== 'off'; i++) { anim.update(1 / 30); await tick(); }
    await Promise.race([off, tick()]);
    if (ride.state !== 'off') fail(`${id} (${g}): still ${ride.state} after 3 s of hop_off`);
    rows.push(`${id.padEnd(11)} ${g}  hands ${(worst.hands * 100).toFixed(2)} cm  feet ${(worst.feet * 100).toFixed(2)} cm  (worst: ${where})  torso ${stoop.toFixed(0)}° (${stoopAt})`);
    if (worst.hands > 0.01) fail(`${id} (${g}): a hand misses its grip by ${(worst.hands * 100).toFixed(1)} cm (${where})`);
    if (worst.feet > 0.01) fail(`${id} (${g}): a foot misses its peg by ${(worst.feet * 100).toFixed(1)} cm (${where})`);
    if (stoop > 70) fail(`${id} (${g}): the torso folds ${stoop.toFixed(0)} degrees from upright (${stoopAt})`);
    ride.dispose();
    anim.dispose();
  }
console.log(rows.join('\n'));

// 4. weapons
const WEAPONS = path.join(DATA, 'weapons.json');
if (fs.existsSync(WEAPONS)) {
  const w = readJSON(WEAPONS);
  for (const [slug, m] of Object.entries(w)) {
    if (!m.blades?.length) fail(`${slug}: no blades`);
    if (m.class === 'dual' && m.blades.length !== 2) fail(`${slug}: dual needs two blades`);
    for (const b of m.blades) if (bad([...b.handle, ...b.tip, ...b.edge])) fail(`${slug}: NaN in a blade`);
  }
  console.log(`weapons: ${Object.keys(w).length} armed back parts`);
}

console.log(`\n${fails.length} failures, ${warns.length} warnings`);
process.exit(fails.length ? 1 : 0);
