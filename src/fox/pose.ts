// Procedural poses, ported from the seed prototype's fox.js. The raw rig rests in an A-pose; a pose is a list of
// [bone, child, direction in fox space] aims, applied parent-first.
// Fox space: +Y up, +Z forward (the way the fox faces), +X the fox's left.
import * as THREE from 'three';
import type { Fox } from './compose';

type Aim = [bone: string, child: string, dir: [number, number, number]];

const both = (side: Aim[]): Aim[] =>
  side.flatMap(([b, c, d]) => [
    ['L ' + b, 'L ' + c, [d[0], d[1], d[2]]],
    ['R ' + b, 'R ' + c, [-d[0], d[1], d[2]]],
  ]);

export const POSES = {
  stand: both([
    ['UpperArm', 'Forearm', [0.3, -1, 0.04]],
    ['Forearm', 'Hand', [0.14, -1, 0.32]],
  ]),
} satisfies Record<string, Aim[]>;

const v1 = new THREE.Vector3();
const v2 = new THREE.Vector3();
const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const q3 = new THREE.Quaternion();

function aim(fox: Fox, bk: string, ck: string, d: [number, number, number]) {
  const { bones } = fox.userData;
  const b = bones[bk];
  const c = bones[ck];
  if (!b || !c || !b.parent) return;
  b.updateWorldMatrix(true, true);
  const cur = c.getWorldPosition(v2).sub(b.getWorldPosition(v1)).normalize();
  const tgt = v1.set(d[0], d[1], d[2]).normalize().transformDirection(fox.matrixWorld);
  q3.setFromUnitVectors(cur, tgt);
  b.getWorldQuaternion(q1);
  b.parent.getWorldQuaternion(q2);
  b.quaternion.copy(q2.invert().multiply(q3.multiply(q1)));
}

/** Puts the fox in a pose, starting from its rest pose. Call with the fox unrotated (facing +Z). */
export function pose(fox: Fox, aims: Aim[] = POSES.stand) {
  const { bones, rest } = fox.userData;
  for (const k in rest) bones[k].quaternion.copy(rest[k]);
  fox.updateMatrixWorld(true);
  for (const [b, c, d] of aims) aim(fox, b, c, d);
  fox.updateMatrixWorld(true);
}
