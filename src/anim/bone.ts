// World-space bone helpers: rotations about a bone's own pivot, keeping its parent.
import * as THREE from 'three';

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3();

/** Rotates a bone by a world-space rotation about its pivot. */
export function rotateWorld(bone: THREE.Object3D, rot: THREE.Quaternion) {
  bone.getWorldQuaternion(_q2);
  bone.parent!.getWorldQuaternion(_q3);
  bone.quaternion.copy(_q3.invert().multiply(_q.copy(rot).multiply(_q2)));
  bone.updateMatrixWorld(true);
}

/** Sets a bone's world rotation, keeping its parent. */
export function setWorldQuaternion(bone: THREE.Object3D, q: THREE.Quaternion) {
  bone.parent!.getWorldQuaternion(_q3);
  bone.quaternion.copy(_q3.invert().multiply(q));
  bone.updateMatrixWorld(true);
}

/** Points a bone at a fox-space direction (from the bone to `child`). `space` turns fox-space directions into world. */
export function aimBone(bone: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3, space: THREE.Quaternion, weight = 1) {
  const cur = child.getWorldPosition(_v2).sub(bone.getWorldPosition(_v)).normalize();
  const tgt = _v.copy(dir).normalize().applyQuaternion(space);
  const swing = new THREE.Quaternion().setFromUnitVectors(cur, tgt);
  if (weight < 1) swing.slerp(new THREE.Quaternion(), 1 - weight);
  rotateWorld(bone, swing);
}
