// A fox without meshes, built from rig data (data/anim/rigs.json, or a test fixture) and shaped like
// src/fox/compose.ts' output: feet near y = 0, pelvis on the axis, userData.bones/rest/traits. The real FoxAnimator,
// RideController and live library run on it headless (tools/anim's check, the unit tests).
import * as THREE from 'three';
import type { Fox } from '../fox/compose';
import { buildSkeleton, type RigData, type Skeleton } from './rig';

export function foxFromRig(rig: RigData): { fox: Fox; sk: Skeleton } {
  const sk = buildSkeleton(rig);
  const inner = new THREE.Group();
  inner.add(sk.root);
  const fox = new THREE.Group() as Fox;
  fox.add(inner);
  fox.updateMatrixWorld(true);
  const w = (b: string) => sk.bones[b].getWorldPosition(new THREE.Vector3());
  const ground = Math.min(...['L Toe0', 'R Toe0', 'L Toe0Nub', 'R Toe0Nub'].map((b) => w(b).y)) - 0.02; // the sole sits under the toe joints
  const pv = w('Pelvis');
  inner.position.set(-pv.x, -ground, -pv.z);
  fox.updateMatrixWorld(true);
  fox.userData = { traits: { id: 0, gender: rig.gender, values: {} }, bones: sk.bones, rest: sk.rest, missing: [], lod: false };
  fox.name = `rig ${rig.gender}`;
  return { fox, sk };
}
