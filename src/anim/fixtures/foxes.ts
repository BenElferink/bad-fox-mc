// Foxes for the unit tests that run the real animator: the synthetic rig (fixtures/rig.ts) and the two real ones.
import * as THREE from 'three';
import rigs from '../../../data/anim/rigs.json';
import { FoxAnimator, type AnimEvent } from '../animator';
import { foxFromRig } from '../headless';
import type { KeyedClip } from '../keyed';
import type { WeaponMeta } from '../library';
import { createLiveLibrary } from '../live';
import type { RigData } from '../rig';
import { syntheticRig } from './rig';

const real = rigs as unknown as Record<'F' | 'M', RigData>;
export const RIGS: Record<string, RigData> = { synthetic: syntheticRig('M'), 'real F': real.F, 'real M': real.M };

export const tick = () => new Promise((r) => setTimeout(r, 0));
export const at = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());

/** A fox at rest in a scene, its animator over live keyed clips (`clips`: only these), everything loaded. */
export async function foxOn(rig: RigData = RIGS.synthetic, opts: { clips?: KeyedClip[]; weapons?: Record<string, WeaponMeta> } = {}) {
  const { fox } = foxFromRig(rig);
  const lib = createLiveLibrary(opts);
  lib.attach(fox);
  const scene = new THREE.Scene();
  scene.add(fox);
  const anim = new FoxAnimator(fox, lib);
  await anim.ready(['core']);
  const heard: AnimEvent[] = [];
  anim.on((e) => heard.push(e));
  /** n frames, the promises of each settled before the next */
  const run = async (n: number, each?: (i: number) => void, dt = 1 / 30) => {
    for (let i = 0; i < n; i++) { each?.(i); anim.update(dt); await tick(); }
  };
  return { fox, lib, scene, anim, heard, run };
}
