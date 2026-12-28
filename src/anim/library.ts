// The clip library: data/anim/manifest.json lists baked sets (one GLB per set and gender on Vercel Blob, named by
// content hash, like the trait library) and every clip's metadata. Clips load per set, once per gender, and are shared
// by every fox of that gender: the baked tracks are named after that gender's rig nodes.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { ClipEvent, Mask } from './keyed';
import type { Gender, V3 } from './rig';
import type { SetName, WeaponClass } from './clips';

export interface FileRef { url: string; bytes: number }

export interface ClipMeta {
  set: SetName;
  duration: number;
  loop: boolean;
  mask: Mask;
  additive: boolean;
  /** 'keyed' or the retarget source ('ual1:<clip>', 'ual2:<clip>') */
  source: string;
  /** locomotion: ground speed the clip was made at, metres per second (play faster or slower to match the game) */
  speed?: number;
  /** clips that move the body ('keep' root): where the root ends, metres, fox space */
  rootOffset?: V3;
  events?: ClipEvent[];
  /** runtime curves (hop on/off: path, lift, ikHands, ikFootL/R, plantL/R): [time, value] */
  curves?: Record<string, [number, number][]>;
  about?: string;
}

/**
 * A loaded clip, ready to play: additive clips become deltas from their first frame. makeClipAdditive rewrites track
 * arrays in place, and the bake dedups accessors, so a constant track can be the very array another clip plays (the
 * rest pelvis of ride_lean_L and ride_scooter): it works on a copy.
 */
export function prepareClip(clip: THREE.AnimationClip, meta: Pick<ClipMeta, 'additive'> | undefined): THREE.AnimationClip {
  return meta?.additive ? THREE.AnimationUtils.makeClipAdditive(clip.clone(), 0) : clip;
}

/** A blade of a back weapon, in the Spine2 bone's local space (where the weapon rides on the back), rig units. */
export interface Blade {
  hand: 'L' | 'R';
  handle: V3;
  tip: V3;
  /** the way the cutting edge (or a rifle's top) faces, perpendicular to handle -> tip */
  edge: V3;
  /** one mesh holding two blades: keep the triangles whose centroid c has n . c > d ([nx, ny, nz, d]) */
  split?: [number, number, number, number];
}

export interface WeaponMeta {
  class: WeaponClass;
  /** name of the weapon's skinned mesh in its part GLB (src/fox/compose.ts adds it to the fox) */
  mesh: string;
  blades: Blade[];
  /** two-handed: the support hand's palm sits this far from the handle toward the tip, rig units */
  support?: number;
}

export interface AnimManifest {
  version: number;
  base: string;
  fps: number;
  sets: Record<string, Partial<Record<Gender, FileRef>>>;
  clips: Record<string, ClipMeta>;
  /** back trait slug (data/traits/manifest.json parts) -> its weapon; wings and no back trait are unarmed */
  weapons: Record<string, WeaponMeta>;
}

export interface AnimLibraryOptions {
  /** preview only (mockups/anim): also accept a library served by this origin over http, the local bake */
  devOrigin?: string;
}

export function createAnimLibrary(manifest: AnimManifest, opts: AnimLibraryOptions = {}) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  // clips come only from our own library on Vercel Blob (or, in the preview viewer, from its own dev server)
  const base = new URL(manifest.base);
  const local = !!opts.devOrigin && base.origin === opts.devOrigin;
  if (base.protocol !== 'https:' && !local) throw new Error('animation library must be served over https');
  const sets = new Map<string, Promise<Map<string, THREE.AnimationClip>>>();

  function loadSet(set: string, gender: Gender): Promise<Map<string, THREE.AnimationClip>> {
    const key = `${set}|${gender}`;
    let p = sets.get(key);
    if (p) return p;
    const ref = manifest.sets[set]?.[gender];
    if (!ref) return Promise.reject(new Error(`no animation set ${set} for ${gender}`));
    if (new URL(ref.url).origin !== base.origin) return Promise.reject(new Error(`set ${set} is not in the animation library`));
    p = loader.loadAsync(ref.url).then((gltf) => {
      const out = new Map<string, THREE.AnimationClip>();
      for (const loaded of gltf.animations) {
        const c = prepareClip(loaded, manifest.clips[loaded.name]);
        out.set(c.name, c);
      }
      return out;
    });
    p.catch(() => sets.delete(key)); // a failed download can be retried
    sets.set(key, p);
    return p;
  }

  /** One clip for a gender (loads its set). */
  async function clip(name: string, gender: Gender): Promise<THREE.AnimationClip> {
    const meta = manifest.clips[name];
    if (!meta) throw new Error(`no clip ${name}`);
    const c = (await loadSet(meta.set, gender)).get(name);
    if (!c) throw new Error(`clip ${name} missing from set ${meta.set} (${gender})`);
    return c;
  }

  /** Clips already loaded (synchronous; null until its set has loaded). */
  const ready = new Map<string, THREE.AnimationClip>();
  async function preload(setNames: string[], gender: Gender) {
    for (const s of setNames) for (const [n, c] of await loadSet(s, gender)) ready.set(`${n}|${gender}`, c);
  }
  const get = (name: string, gender: Gender) => ready.get(`${name}|${gender}`) ?? null;

  /** The weapon a fox carries, from its Back trait slug (null: unarmed). */
  const weaponOf = (backSlug: string | undefined) => (backSlug ? manifest.weapons[backSlug] ?? null : null);

  return { manifest, loadSet, clip, preload, get, weaponOf, meta: (n: string) => manifest.clips[n] };
}

export type AnimLibrary = ReturnType<typeof createAnimLibrary>;
