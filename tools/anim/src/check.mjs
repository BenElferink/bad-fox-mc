// Checks the clips before they ship: bun src/check.mjs [clips] [ride] [held] (1, 2 and 4; 3; 5; none named: all of it).
// Fails (exit 1) on:
//  1. keyed clips: keys out of order or outside the clip, events outside the clip, NaN in a sampled pose (both genders)
//  2. baked sets (when built): a clip of clips.json missing from its set on either gender, NaN or non-unit quaternions,
//     a duration that differs from clips.json, a bake older than the clips, a hand-keyed clip whose baked tracks are more
//     than a degree (or 2 mm) off the clip as the runtime samples it live (so what 3 checks live holds for the bake too),
//     an additive clip that adds nothing
//  3. riding: on all 11 bikes x both genders, through the real FoxAnimator and RideController (live keyed clips):
//     hop on, then riding still, leaning, steering both ways, braking, tucking (the torso must stay within 70 degrees of
//     upright: a reach solver that folds the rider over the bars to touch the grips fails); the worst hand and foot miss after the
//     hands have settled must stay under 1 cm; hop off must end standing beside the bike; in the air the hips must come
//     at least 2 cm off the seat. The bike stands turned and away from the origin, its bars are turned as the fox gets
//     on, it banks in the leans, and the misses are measured here against the bike's own anchors, not taken from the
//     controller, after everything that runs in a frame (the head looking aside too). On the Tron it reports how far the rider's joints stand above its glass canopy
//  4. weapons (when measured): every armed back part has its blades, dual ones two (weapons.mjs itself fails when a palm
//     is off the weapon, on the blade side of a guard, on what a shaft carries, or a pair splits unevenly)
//  5. held weapons (build/envelope.json from envelope.mjs, build/weapon-shapes.json from weapons.mjs): every class clip
//     on both genders, every armed part, at 30 fps while the weapon is in hand, with the support hand placed as the
//     runtime places it: no hand inside the body or the widest coat (1 cm), no wrist bent past the cap (fists 25
//     degrees), the thumb closed round a held hilt (its tip within 4 cm of the axis), the blade on the index side of the
//     hand, a rifle's barrel and the 2 m in front of its muzzle never through the fox's head or body, and a shaft's cloth
//     or blade never through the face (4 cm) or the body (3 cm)
// Warns (no fail) when a standing fight clip pushes a foot more than 3 cm through the floor.
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { BUILD, DATA, GENDERS, TRAITS, readJSON, staleBake } from './config.mjs';
import { io, readGLB } from './gltf.mjs';
import { foxFromRig } from '../../../src/anim/headless.ts';
import { compile, poseAt, sampleClip, skeletonContext } from '../../../src/anim/keyed.ts';
import { gripFrame, limbs, wristBend, WRIST_MAX } from '../../../src/anim/ik.ts';
import { heldMatrix, placeSupport, supportWeight } from '../../../src/anim/weapons.ts';
import { groundPenetration } from '../../../src/anim/measure.ts';
import { KEYED_CLIPS, FIGHT_CLIPS, classClips, WEAPON_CLASSES } from '../../../src/anim/clips/index.ts';
import { FoxAnimator } from '../../../src/anim/animator.ts';
import { RideController, RIDE_IDLE } from '../../../src/anim/ride.ts';
import { createLiveLibrary } from '../../../src/anim/live.ts';
import { UPPER, LOWER, buildSkeleton, canonical } from '../../../src/anim/rig.ts';

const RIGS = readJSON(path.join(DATA, 'rigs.json'));
const WEAPONS = path.join(DATA, 'weapons.json');
const fails = [], warns = [];
const fail = (m) => { fails.push(m); console.log('FAIL', m); };
const warn = (m) => { warns.push(m); console.log('warn', m); };
const bad = (arr) => arr.some((v) => !Number.isFinite(v));
const maskOf = (m) => (m === 'upper' ? UPPER : m === 'lower' ? LOWER : null);
const tick = () => new Promise((r) => setImmediate(r));

/** degrees between two rotations */
const angle = (a, b) => THREE.MathUtils.radToDeg(new THREE.Quaternion(...a).normalize().angleTo(new THREE.Quaternion(...b).normalize()));
/** a baked track (linear) at time t */
function trackAt(smp, t) {
  const I = smp.getInput(), O = smp.getOutput(), n = I.getCount();
  let i = 0;
  while (i < n - 1 && I.getScalar(i + 1) < t) i++;
  const a = O.getElement(i, []);
  if (i >= n - 1) return a;
  const b = O.getElement(i + 1, []), t0 = I.getScalar(i), t1 = I.getScalar(i + 1), u = THREE.MathUtils.clamp((t - t0) / (t1 - t0), 0, 1);
  return a.length === 4 ? new THREE.Quaternion(...a).slerp(new THREE.Quaternion(...b), u).toArray() : a.map((x, k) => x + (b[k] - x) * u);
}

// 1. keyed clips
async function keyedClips() {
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
      if (c.additive) {
        // what it adds is its last frame against its first
        const turned = Math.max(...Object.values(s.rot).map((r) => angle(r.slice(0, 4), r.slice(-4))));
        const moved = s.pelvis ? Math.hypot(...[0, 1, 2].map((k) => s.pelvis.at(k - 3) - s.pelvis[k])) : 0;
        if (turned < 1 && moved < 0.005) fail(`${c.name} (${g}): an additive clip that adds nothing`);
      }
    }
    for (const c of FIGHT_CLIPS.filter((c) => !c.additive && (c.mask ?? 'full') === 'full' && !/getup/.test(c.name))) {
      const d = groundPenetration(sk, sampleClip(sk, c, 30, maskOf));
      if (d > 0.03) warn(`${c.name} (${g}): a foot goes ${(d * 100).toFixed(1)} cm through the floor`);
    }
  }
  console.log(`keyed: ${KEYED_CLIPS.length} clips on ${GENDERS.length} genders`);
}

// 2. baked sets
async function bakedSets() {
  const SETS = path.join(BUILD, 'sets');
  if (fs.existsSync(SETS)) {
    const stale = staleBake(true); // (a --keyed-only bake can be checked, not published)
    if (stale) { fail(`baked: ${stale} (run bun src/bake.mjs)`); return; }
    const keyed = new Map(KEYED_CLIPS.map((c) => [c.name, c]));
    const rigs = Object.fromEntries(GENDERS.map((g) => [g, buildSkeleton(RIGS[g])]));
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
          if (Math.abs(end - meta[n].duration) > 2e-3) fail(`${n} (${g}): ${end.toFixed(3)} s baked, ${meta[n].duration} s in clips.json`);
          const live = keyed.get(n);
          if (!live) continue;
          const s = sampleClip(rigs[g], live, 30, maskOf), last = s.times.length - 1;
          const tracks = new Map(a.listChannels().map((ch) => [`${canonical(ch.getTargetNode().getName())}.${ch.getTargetPath()}`, ch.getSampler()]));
          let off = '', worst = 0;
          for (const i of new Set([0, 0.25, 0.5, 0.75, 1].map((u) => Math.round(u * last)))) {
            for (const [bone, r] of Object.entries(s.rot)) {
              const smp = tracks.get(`${bone}.rotation`);
              const d = smp ? angle(trackAt(smp, s.times[i]), r.slice(i * 4, i * 4 + 4)) : Infinity;
              if (d > Math.max(1, worst)) { worst = d; off = smp ? `${bone} is ${d.toFixed(1)} degrees off at ${s.times[i].toFixed(2)} s` : `${bone} has no track`; }
            }
            if (!s.pelvis || off) continue;
            const smp = tracks.get('Pelvis.translation'), p = smp && trackAt(smp, s.times[i]);
            const d = p ? Math.hypot(...p.map((x, k) => x - s.pelvis[i * 3 + k])) * rigs[g].unitM : Infinity;
            if (d > 0.002) off = `the pelvis is ${(d * 1000).toFixed(0)} mm off at ${s.times[i].toFixed(2)} s`;
          }
          if (off) fail(`${n} (${g}): the bake is not the clip: ${off}`);
        }
      }
    console.log(`baked: ${Object.keys(meta).length} clips in ${Object.keys(bySet).length} sets`);
  } else console.log('baked: no build/sets yet (bun run bake), skipped');
}

// 3. riding
async function riding() {
  const bikes = readJSON(TRAITS).bikes;
  const SCENES = [
    ['still', {}], ['lean left', { lean: 0.6 }], ['lean right', { lean: -0.6 }], ['steer left', { steer: 0.35 }], ['steer right', { steer: -0.35 }],
    ['brake', { brake: 1 }], ['tuck', { speed: 28, throttle: 1 }], ['rough', { rough: 1, speed: 10 }],
    ['airborne', { airborne: true, speed: 14 }], ['looking aside', { speed: 8 }],
  ];
  // the Tron's glass canopy (its own mesh, Tr_Glass): bike-space vertices, to say how far the rider stands through it
  const canopy = [];
  if (bikes.tron) {
    const doc = await readGLB(bikes.tron.full);
    for (const n of doc.getRoot().listNodes()) {
      const m = n.getMesh();
      if (!m || !/glass/i.test(`${m.getName()} ${n.getName()}`)) continue;
      const w = n.getWorldMatrix();
      for (const prim of m.listPrimitives()) {
        const pos = prim.getAttribute('POSITION');
        for (let i = 0; i < pos.getCount(); i++) {
          const [x, y, z] = pos.getElement(i, []);
          canopy.push(new THREE.Vector3(w[0] * x + w[4] * y + w[8] * z + w[12], w[1] * x + w[5] * y + w[9] * z + w[13], w[2] * x + w[6] * y + w[10] * z + w[14]));
        }
      }
    }
    if (!canopy.length) warn('tron: no glass mesh found');
  }
  const CANOPY_JOINTS = ['Spine1', 'Spine2', 'Neck', 'Head', 'HeadNub', 'L UpperArm', 'R UpperArm', 'L Forearm', 'R Forearm'];
  /** How far each joint stands above the glass over it (cm; negative: under the glass), from the canopy's top surface
   *  within 5 cm across. Joints with no glass over or under them are left out. */
  const throughCanopy = (bones, bike) => CANOPY_JOINTS.flatMap((j) => {
    const p = bike.worldToLocal(bones[j].getWorldPosition(new THREE.Vector3()));
    let top = -Infinity;
    for (const v of canopy) if (Math.hypot(v.x - p.x, v.z - p.z) < 0.05) top = Math.max(top, v.y);
    return top > -Infinity ? [`${j} ${((p.y - top) * 100).toFixed(0)}`] : [];
  });
  const canopyRows = [];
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
      // a bike parked anywhere, its bars turned, the fox beside it
      root.rotation.order = 'YXZ';
      root.position.set(14, 0, -9);
      root.rotation.y = 2.2;
      if (steer) steer.rotation.y = 0.4;
      root.updateMatrixWorld(true);
      fox.position.copy(root.localToWorld(ride.standSpot()));
      fox.quaternion.copy(root.quaternion);
      // where the hands and feet belong, worked out from the bike's rig alone
      const gf = { L: gripFrame(anim.bones, 'L', anim.rest), R: gripFrame(anim.bones, 'R', anim.rest) };
      const side = (v, s) => new THREE.Vector3(s === 'L' ? v[0] : -v[0], v[1] + bike.rig.groundOffset, v[2]);
      const offBy = () => {
        const d = { hands: 0, feet: bike.ride.class === 'bicycle' ? ride.miss.feet : 0 }; // (a bicycle's pedals go round)
        for (const s of ['L', 'R']) {
          const grip = side(bike.rig.anchors.grip, s);
          if (steer) grip.sub(steer.position).applyQuaternion(steer.quaternion).add(steer.position);
          d.hands = Math.max(d.hands, root.localToWorld(grip).distanceTo(anim.bones[`${s} Hand`].localToWorld(gf[s].palm.clone())));
          if (bike.ride.class !== 'bicycle') d.feet = Math.max(d.feet, root.localToWorld(side(bike.rig.anchors.peg, s)).distanceTo(anim.bones[`${s} Toe0`].getWorldPosition(new THREE.Vector3())));
        }
        return d;
      };
      const up = new THREE.Vector3(), a = new THREE.Vector3();
      let stoop = 0, stoopAt = '';
      const frames = async (n, input = {}, name = '') => {
        let worst = { hands: 0, feet: 0 };
        for (let i = 0; i < n; i++) {
          ride.set({ ...RIDE_IDLE, ...input });
          if (steer) steer.rotation.y = input.steer ?? 0;
          root.rotation.z = -(input.lean ?? 0); // the physics banks the bike by the lean (+ left)
          anim.lookAt(name === 'looking aside' ? root.localToWorld(new THREE.Vector3(6, 2, 3)) : null);
          anim.update(1 / 30);
          await tick();
          if (i > n / 2) { const d = offBy(); worst = { hands: Math.max(worst.hands, d.hands), feet: Math.max(worst.feet, d.feet) }; }
          const torso = up.copy(anim.bones.Neck.getWorldPosition(a)).sub(anim.bones.Pelvis.getWorldPosition(new THREE.Vector3())).applyQuaternion(root.quaternion.clone().invert()).normalize(); // from the bike's own upright
          const deg = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(torso.y, -1, 1)));
          if (deg > stoop) { stoop = deg; stoopAt = name; }
        }
        return worst;
      };
      const mounted = ride.mount();
      for (let i = 0; i < 120 && ride.state !== 'riding'; i++) { anim.update(1 / 30); await tick(); }
      await Promise.race([mounted, tick()]);
      if (ride.state !== 'riding') { fail(`${id} (${g}): still ${ride.state} after 4 s of hop_on`); continue; }
      let worst = { hands: 0, feet: 0 }, where = '', seated = 0;
      for (const [name, input] of SCENES) {
        const m = await frames(30, input, name);
        const hips = anim.bones.Pelvis.getWorldPosition(new THREE.Vector3()).y;
        if (name === 'still') seated = hips;
        if (name === 'airborne' && hips - seated < 0.02) fail(`${id} (${g}): in the air the hips rise only ${((hips - seated) * 100).toFixed(1)} cm off the seat`);
        if (id === 'tron' && canopy.length && (name === 'still' || name === 'tuck')) canopyRows.push(`tron ${g} ${name}: cm above the glass: ${throughCanopy(anim.bones, root).join(', ') || 'no joint over or under it'}`);
        if (m.hands > worst.hands || m.feet > worst.feet) where = name;
        worst = { hands: Math.max(worst.hands, m.hands), feet: Math.max(worst.feet, m.feet) };
      }
      const p = fox.getWorldPosition(new THREE.Vector3());
      if (bad(p.toArray())) fail(`${id} (${g}): NaN fox position`);
      const off = ride.dismount();
      for (let i = 0; i < 90 && ride.state !== 'off'; i++) { anim.update(1 / 30); await tick(); }
      await Promise.race([off, tick()]);
      if (ride.state !== 'off') fail(`${id} (${g}): still ${ride.state} after 3 s of hop_off`);
      const beside = fox.getWorldPosition(new THREE.Vector3()).distanceTo(root.localToWorld(ride.standSpot()));
      if (fox.parent === root || beside > 0.02) fail(`${id} (${g}): the hop off ends ${(beside * 100).toFixed(0)} cm from the spot beside the bike`);
      rows.push(`${id.padEnd(11)} ${g}  hands ${(worst.hands * 100).toFixed(2)} cm  feet ${(worst.feet * 100).toFixed(2)} cm  (worst: ${where})  torso ${stoop.toFixed(0)}° (${stoopAt})`);
      if (worst.hands > 0.01) fail(`${id} (${g}): a hand misses its grip by ${(worst.hands * 100).toFixed(1)} cm (${where})`);
      if (worst.feet > 0.01) fail(`${id} (${g}): a foot misses its peg by ${(worst.feet * 100).toFixed(1)} cm (${where})`);
      if (stoop > 70) fail(`${id} (${g}): the torso folds ${stoop.toFixed(0)} degrees from upright (${stoopAt})`);
      ride.dispose();
      anim.dispose();
    }
  console.log(rows.join('\n'));
  if (canopyRows.length) console.log(canopyRows.join('\n'));
}

// 4. weapons
async function weaponData() {
  if (fs.existsSync(WEAPONS)) {
    const w = readJSON(WEAPONS);
    for (const [slug, m] of Object.entries(w)) {
      if (!m.blades?.length) fail(`${slug}: no blades`);
      if (m.class === 'dual' && m.blades.length !== 2) fail(`${slug}: dual needs two blades`);
      for (const b of m.blades) if (bad([...b.handle, ...b.tip, ...b.edge])) fail(`${slug}: NaN in a blade`);
    }
    console.log(`weapons: ${Object.keys(w).length} armed back parts`);
  } else fail('weapons: data/anim/weapons.json missing (bun src/weapons.mjs)');
}

// 5. held weapons
async function heldWeapons() {
  const ENVELOPE = path.join(BUILD, 'envelope.json'), SHAPES = path.join(BUILD, 'weapon-shapes.json');
  if (!fs.existsSync(ENVELOPE) || !fs.existsSync(SHAPES)) fail('held weapons: build/envelope.json or build/weapon-shapes.json missing (bun src/envelope.mjs, bun src/weapons.mjs)');
  else {
    const env = readJSON(ENVELOPE), shapes = readJSON(SHAPES), weapons = readJSON(WEAPONS);
    const TORSO = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'L Thigh', 'R Thigh'];
    const v3 = (a) => new THREE.Vector3(...a);
    const seen = new Map(); // one line per part, clip and kind of fault: its worst frame
    const note = (key, depth, msg) => { const was = seen.get(key); if (!was || depth > was.depth) seen.set(key, { depth, msg }); };
    for (const g of GENDERS) {
      const { sk } = foxFromRig(RIGS[g]);
      const b = sk.bones;
      const E = env[g];
      const q = new THREE.Vector3();
      let invs = new Map(); // each bone's inverse world matrix and scale, per pose
      const local = (bone) => {
        let m = invs.get(bone);
        if (!m) { m = { inv: b[bone].matrixWorld.clone().invert(), sc: b[bone].getWorldScale(new THREE.Vector3()).x }; invs.set(bone, m); }
        return m;
      };
      /** How deep the world point p is inside a bone's envelope inflated by `grow` metres (> 0: inside), or -Infinity. */
      const depthIn = (bone, p, grow = 0) => {
        const e = E[bone], { inv, sc } = local(bone);
        q.copy(p).applyMatrix4(inv);
        const h = q.x * e.axis[0] + q.y * e.axis[1] + q.z * e.axis[2];
        const s = Math.floor((h - e.h0) / e.dh);
        if (s < 0 || s >= e.r.length) return -Infinity;
        const rx = q.x - h * e.axis[0], ry = q.y - h * e.axis[1], rz = q.z - h * e.axis[2];
        const cu = rx * e.u[0] + ry * e.u[1] + rz * e.u[2], cv = rx * e.v[0] + ry * e.v[1] + rz * e.v[2];
        const n = e.r[0].length, k = Math.floor((Math.atan2(cv, cu) / (2 * Math.PI) + 1) * n) % n;
        const surf = e.r[s][k];
        return surf > 0 ? (surf - Math.hypot(rx, ry, rz)) * sc + grow : -Infinity;
      };
      const deepest = (bones, p, grow) => bones.reduce((best, bn) => { const d = depthIn(bn, p, grow); return d > best.d ? { d, bn } : best; }, { d: -Infinity, bn: '' });
      const grips = { L: gripFrame(b, 'L', sk.rest), R: gripFrame(b, 'R', sk.rest) };
      const handPoints = (s) => [b[`${s} Hand`].localToWorld(grips[s].palm.clone()), ...['Finger1', 'Finger2', 'Finger3', 'Finger0'].map((f) => b[`${s} ${f}`].getWorldPosition(new THREE.Vector3()))];
      const byName = new Map(KEYED_CLIPS.map((c) => [c.name, c]));
      const restHeight = skeletonContext(sk).restHeight;
      for (const cls of WEAPON_CLASSES) {
        const names = Object.values(classClips(cls));
        const armed = cls === 'unarmed' ? [[null, null]] : Object.entries(weapons).filter(([slug, m]) => m.class === cls && slug[0] === g);
        for (const name of names) {
          const clip = byName.get(name);
          if (!clip) { fail(`${name}: no such clip`); continue; }
          const c = compile(clip, restHeight);
          const grab = clip.events?.find((e) => e.name === 'grab')?.t ?? 0, release = clip.events?.find((e) => e.name === 'release')?.t ?? clip.duration;
          for (let t = 0; t <= clip.duration + 1e-9; t += 1 / 30) {
            if (t < grab || t > release) continue; // the weapon is on the back
            for (const [slug, meta] of armed) {
              poseAt(sk, c, t);
              invs = new Map();
              const at = `${g} ${slug ?? cls} ${name} at ${t.toFixed(2)} s`;
              // the held blades in the world, the support hand on the shaft as the runtime puts it
              const held = (meta?.blades ?? []).map((bl) => {
                const M = b[`${bl.hand} Hand`].matrixWorld.clone().multiply(heldMatrix(grips[bl.hand], { handle: bl.handle, tip: bl.tip, edge: bl.edge }));
                const handle = v3(bl.handle).applyMatrix4(M), tip = v3(bl.tip).applyMatrix4(M);
                const edge = v3(bl.handle).add(v3(bl.edge)).applyMatrix4(M).sub(handle);
                return { hand: bl.hand, M, handle, tip, edge };
              });
              const supW = meta?.support && held.length ? supportWeight(cls, name.endsWith('_draw') ? t : null, name.endsWith('_holster') ? t : null) : 0;
              if (supW > 0) {
                const h = held[0];
                placeSupport(b, grips.L, skeletonContext(sk).chestRest, h.handle, h.tip, h.edge, meta.support * b.Spine2.getWorldScale(new THREE.Vector3()).x, cls, sk.root, supW);
                sk.root.updateMatrixWorld(true);
                invs = new Map();
              }
              const holding = cls === 'unarmed' ? ['L', 'R'] : [...new Set([...held.map((h) => h.hand), ...(supW > 0.5 ? ['L'] : [])])];
              for (const s of holding) {
                // inside the body or the widest coat
                for (const p of handPoints(s)) {
                  const d = deepest([...TORSO, 'Head'], p, -0.01);
                  if (d.d > 0) note(`${g} ${slug ?? cls} ${name} ${s} inside`, d.d, `${at}: the ${s} hand is ${((d.d + 0.01) * 100).toFixed(1)} cm inside the ${d.bn === 'Head' ? 'head' : 'body or clothes'} (${d.bn})`);
                }
                // the wrist
                const { bend } = wristBend(limbs(b, s).arm, grips[s]);
                const cap = cls === 'unarmed' ? 25 : WRIST_MAX + 3;
                if (bend > cap) note(`${g} ${slug ?? cls} ${name} ${s} wrist`, bend, `${at}: the ${s} wrist bends ${bend.toFixed(0)} degrees (cap ${cap})`);
              }
              for (const h of held) {
                const dir = h.tip.clone().sub(h.handle).normalize();
                // the thumb closed round the hilt
                const thumb = b[`${h.hand} Finger0Nub`].getWorldPosition(new THREE.Vector3());
                const off = thumb.clone().sub(h.handle), across = off.clone().sub(dir.clone().multiplyScalar(off.dot(dir))).length();
                if (across > 0.04) note(`${g} ${slug} ${name} ${h.hand} thumb`, across, `${at}: the ${h.hand} thumb tip is ${(across * 100).toFixed(1)} cm from the hilt's axis (open)`);
                // the blade leaves the hand on the index side (a guard on the little-finger side means the grip is on the blade)
                const index = b[`${h.hand} Finger1`].getWorldPosition(new THREE.Vector3()).sub(b[`${h.hand} Finger3`].getWorldPosition(new THREE.Vector3()));
                if (index.dot(dir) <= 0) note(`${g} ${slug} ${name} ${h.hand} side`, 1, `${at}: the ${h.hand} hand holds the blade on its little-finger side`);
                // a rifle's barrel and the line of fire
                if (cls === 'rifle') {
                  const len = h.tip.distanceTo(h.handle);
                  for (let x = 0.06; x <= len + 2 + 1e-9; x += 0.02) { // from beyond the palm
                    const p = h.handle.clone().addScaledVector(dir, x), fire = x > len;
                    const d = deepest([...TORSO, 'Head'], p, fire ? 0.02 : 0.01);
                    if (d.d > 0) { note(`${g} ${slug} ${name} ${fire ? 'aim' : 'barrel'}`, d.d, `${at}: ${fire ? `the muzzle points at the fox's own ${d.bn === 'Head' || d.bn === 'Neck' ? 'head' : 'body'} (${(x - len).toFixed(2)} m out)` : `the barrel runs through the fox's ${d.bn === 'Head' ? 'head' : 'body'} (${d.bn})`}`); break; }
                  }
                }
                // what a shaft carries (a flag's cloth, a scythe's blade): out of the face and the body
                for (const p of shapes[slug]?.head ?? []) {
                  const w = v3(p).applyMatrix4(h.M);
                  const face = depthIn('Head', w, 0.04), body = deepest(TORSO, w, 0.03);
                  if (face > 0) note(`${g} ${slug} ${name} face`, face, `${at}: what the shaft carries goes through the face`);
                  if (body.d > 0) note(`${g} ${slug} ${name} body`, body.d, `${at}: what the shaft carries goes through the body (${body.bn})`);
                }
              }
            }
          }
        }
      }
    }
    for (const { msg } of seen.values()) fail(msg);
    console.log(`held weapons: ${seen.size} faults over ${WEAPON_CLASSES.length} classes`);
  }
}

// The parts: `bun src/check.mjs` runs them all, `bun src/check.mjs <part ...>` only those (proof.sh runs each on its own).
const PARTS = { clips: [keyedClips, bakedSets, weaponData], ride: [riding], held: [heldWeapons] };
const asked = process.argv.slice(2);
const unknown = asked.filter((p) => !Object.hasOwn(PARTS, p));
if (unknown.length) { console.error(`no part ${unknown.join(', ')}; the parts: ${Object.keys(PARTS).join(', ')}`); process.exit(2); }
for (const p of asked.length ? asked : Object.keys(PARTS)) for (const run of PARTS[p]) await run();

console.log(`\n${fails.length} failures, ${warns.length} warnings`);
process.exit(fails.length ? 1 : 0);
