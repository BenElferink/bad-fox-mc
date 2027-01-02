// A clip library that samples the hand-keyed clips on the spot, on a fox's own bones, instead of loading baked sets:
// the /mockups/anim viewer tunes clips with it (edit a key, reload, no bake or upload) and tools/anim's check drives the
// real FoxAnimator and RideController with it. Same interface as createAnimLibrary.
// Retargeted clips (idle, walk, run, hits, knockdowns) exist only once baked: until then idle, walk and run are the
// standing pose, so locomotion and hop-off still work (they look wrong, on purpose: nobody mistakes them for the real clips).
import * as THREE from 'three';
import type { Fox } from '../fox/compose';
import type { AnimLibrary, AnimManifest, ClipMeta, WeaponMeta } from './library';
import { sampleClip, type KeyedClip, type Mask, type Sampled } from './keyed';
import { canonicalBones, resetPose, UPPER, LOWER, type Gender, type Skeleton } from './rig';
import { KEYED_CLIPS, setOf } from './clips';
import { STAND } from './clips/poses';

/** A composed fox's bones as a Skeleton (for sampling keyed clips on it). Leaves the fox at rest. */
export function foxSkeleton(fox: Fox): Skeleton {
  const bones = canonicalBones(fox.userData.bones);
  const rest: Record<string, THREE.Quaternion> = {};
  for (const k in fox.userData.rest) rest[k === 'Bone' ? 'L Thigh' : k] = fox.userData.rest[k];
  resetPose(bones, rest);
  const restPos: Record<string, THREE.Vector3> = {};
  for (const k in bones) restPos[k] = bones[k].position.clone();
  fox.updateMatrixWorld(true);
  return { root: fox, bones, rest, restPos, gender: fox.userData.traits.gender, unitM: fox.getWorldScale(new THREE.Vector3()).x };
}

/** A sampled clip as a three.js clip whose tracks are named after the bones' node names (binds to any fox of the gender). */
export function toClip(s: Sampled, bones: Record<string, THREE.Bone>): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  for (const [b, r] of Object.entries(s.rot)) if (bones[b]) tracks.push(new THREE.QuaternionKeyframeTrack(`${bones[b].name}.quaternion`, s.times, r));
  if (s.pelvis) tracks.push(new THREE.VectorKeyframeTrack(`${bones.Pelvis.name}.position`, s.times, s.pelvis));
  return new THREE.AnimationClip(s.name, s.duration, tracks);
}

const maskOf = (m: Mask) => (m === 'upper' ? UPPER : m === 'lower' ? LOWER : null);
const PLACEHOLDERS: KeyedClip[] = ['idle', 'walk', 'run'].map((name) => ({ name, duration: 1, loop: true, keys: [{ t: 0, ...STAND }], about: 'placeholder until the UAL bake' }));

export interface LiveLibrary extends AnimLibrary {
  /** Registers the fox whose bones clips of its gender are sampled on (once per gender, before ready()). */
  attach(fox: Fox): void;
}

/** A library over keyed clips (default: every clip in src/anim/clips, plus placeholder idle, walk and run). */
export function createLiveLibrary(opts: { clips?: KeyedClip[]; weapons?: Record<string, WeaponMeta> } = {}): LiveLibrary {
  const all = [...(opts.clips ?? KEYED_CLIPS)];
  for (const p of PLACEHOLDERS) if (!all.some((c) => c.name === p.name)) all.push(p);
  const byName = new Map(all.map((c) => [c.name, c]));
  const clips: Record<string, ClipMeta> = {};
  for (const c of all)
    clips[c.name] = {
      set: PLACEHOLDERS.includes(c) ? 'core' : setOf(c), duration: c.duration, loop: !!c.loop, mask: c.mask ?? 'full', additive: !!c.additive,
      source: 'keyed', ...(c.events && { events: c.events }), ...(c.curves && { curves: c.curves }), ...(c.about && { about: c.about }),
    };
  const manifest: AnimManifest = { version: 1, base: 'https://live.invalid/', fps: 30, sets: {}, clips, weapons: opts.weapons ?? {} };
  const foxes = new Map<Gender, Fox>();
  const sampled = new Map<string, THREE.AnimationClip>(); // name|gender

  function sample(name: string, gender: Gender): THREE.AnimationClip {
    const key = `${name}|${gender}`;
    let c = sampled.get(key);
    if (c) return c;
    const fox = foxes.get(gender);
    if (!fox) throw new Error(`live library: attach a ${gender} fox first`);
    const kc = byName.get(name);
    if (!kc) throw new Error(`no clip ${name}`);
    // keyed channels are in fox space: sample with the fox out of the scene, unrotated, then put it back
    const parent = fox.parent, pos = fox.position.clone(), quat = fox.quaternion.clone();
    parent?.remove(fox);
    fox.position.set(0, 0, 0);
    fox.quaternion.identity();
    const sk = foxSkeleton(fox);
    c = toClip(sampleClip(sk, kc, 30, maskOf), sk.bones);
    resetPose(sk.bones, sk.rest, sk.restPos.Pelvis);
    fox.position.copy(pos);
    fox.quaternion.copy(quat);
    parent?.add(fox);
    if (kc.additive) THREE.AnimationUtils.makeClipAdditive(c, 0);
    sampled.set(key, c);
    return c;
  }

  async function loadSet(set: string, gender: Gender) {
    const out = new Map<string, THREE.AnimationClip>();
    for (const [n, m] of Object.entries(clips)) if (m.set === set) out.set(n, sample(n, gender));
    return out;
  }
  const ready = new Map<string, THREE.AnimationClip>();
  return {
    manifest,
    attach(fox: Fox) { foxes.set(fox.userData.traits.gender, fox); },
    loadSet,
    async clip(name: string, gender: Gender) { return sample(name, gender); },
    async preload(sets: string[], gender: Gender) { for (const s of sets) for (const [n, c] of await loadSet(s, gender)) ready.set(`${n}|${gender}`, c); },
    get: (name: string, gender: Gender) => ready.get(`${name}|${gender}`) ?? null,
    weaponOf: (slug: string | undefined) => (slug ? manifest.weapons[slug] ?? null : null),
    meta: (n: string) => clips[n],
  };
}
