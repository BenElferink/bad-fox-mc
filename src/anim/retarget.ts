// Retargeting a humanoid clip (the Quaternius Universal Animation Library, or any rig with a bone map) onto a fox rig.
// Pure maths on three.js objects; tools/anim reads the source GLBs and writes the results (docs/animations.md).
//
//  1. Face the source the fox's way: a basis from the source's own rest pose (left = left shoulder minus right, up =
//     head minus hips) turns its space into fox space, whatever axes its file uses.
//  2. Align the rests: each mapped fox bone is turned so it points where its source bone points at rest. The source may
//     rest in a T-pose and the fox in an A-pose; after this they agree.
//  3. Per frame, each mapped bone takes its source bone's world rotation change since rest, applied to its aligned
//     rest. Unmapped bones (fingers, tail) keep their aligned local rotation.
//  4. The hips move by the source's displacement scaled by leg length (fox pelvis height over source hip height), so
//     a short-legged fox takes short steps at the same rhythm. Horizontal drift is taken out of loops (in place) and
//     reported as the clip's speed.
import * as THREE from 'three';
import { BONES, CHILD, type Q4, type Skeleton, type V3 } from './rig';
import type { Sampled } from './keyed';
import { aimBone } from './bone';

export interface SourceJoint { name: string; parent: string | null; t: V3; r: Q4; s: V3 }
export interface SourceRig {
  joints: SourceJoint[];
  /** world matrix of the top joint's parent, column-major (identity if the joints are at the scene root) */
  root?: number[];
}
export interface SourceClip {
  name: string;
  fps: number;
  /** frames: joint -> local rotations (xyzw) per frame; joints without a track keep their rest rotation */
  rot: Record<string, number[]>;
  /** local positions of the hips joint per frame (xyz), if it moves */
  hips?: number[];
  frames: number;
}

/** Fox bone -> source joint. Every key must name a canonical fox bone (rig.ts BONES). */
export type BoneMap = Record<string, string>;

/** The bones a source must provide, or the retarget fails (the rest are optional: neck, clavicles, toes). */
export const REQUIRED = ['Pelvis', 'Spine', 'Head', 'L UpperArm', 'L Forearm', 'L Hand', 'R UpperArm', 'R Forearm', 'R Hand', 'L Thigh', 'L Calf', 'L Foot', 'R Thigh', 'R Calf', 'R Foot'];

export interface RetargetOptions {
  /** 'inPlace' takes horizontal drift out (loops: walk, run); 'keep' keeps it (a knockdown carries the body back) */
  root?: 'inPlace' | 'keep';
  /** first and last frame to use (inclusive), to cut a clip out of a longer take */
  range?: [number, number];
  /** play speed: 1.2 = 20 % faster */
  speed?: number;
}

export interface Retargeted extends Sampled {
  /** horizontal speed of the source's drift in metres per second, fox space (+Z forward), before it was taken out */
  speed: V3;
  /** where the root ends up relative to where it started, metres, fox space ('keep' clips) */
  rootOffset: V3;
}

interface Built { root: THREE.Object3D; joints: Record<string, THREE.Object3D>; rest: Record<string, THREE.Quaternion> }

function buildSource(rig: SourceRig): Built {
  const root = new THREE.Object3D();
  root.matrixAutoUpdate = false;
  if (rig.root) root.matrix.fromArray(rig.root);
  const joints: Record<string, THREE.Object3D> = {};
  const rest: Record<string, THREE.Quaternion> = {};
  for (const j of rig.joints) {
    const o = new THREE.Object3D();
    o.name = j.name;
    o.position.fromArray(j.t);
    o.quaternion.fromArray(j.r);
    o.scale.fromArray(j.s);
    (j.parent && joints[j.parent] ? joints[j.parent] : root).add(o);
    joints[j.name] = o;
    rest[j.name] = o.quaternion.clone();
  }
  root.updateMatrixWorld(true);
  return { root, joints, rest };
}

const wpos = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
const wquat = (o: THREE.Object3D) => o.getWorldQuaternion(new THREE.Quaternion());

/** The rotation that turns source space into fox space (left +X, up +Y, forward +Z), from the source's rest. */
export function sourceBasis(src: Built, map: BoneMap): THREE.Quaternion {
  const p = (b: string) => wpos(src.joints[map[b]]);
  const left = p('L UpperArm').sub(p('R UpperArm')).normalize();
  // up runs from between the feet to the hips: a rest pose stands straight on its legs, while the head may sit forward
  const up = p('Pelvis').sub(p('L Foot').add(p('R Foot')).multiplyScalar(0.5));
  up.sub(left.clone().multiplyScalar(up.dot(left))).normalize();
  const fwd = new THREE.Vector3().crossVectors(left, up);
  // rows of the source->fox matrix are the source's left, up and forward
  const m = new THREE.Matrix4().makeBasis(left, up, fwd).transpose();
  return new THREE.Quaternion().setFromRotationMatrix(m);
}

/** Height of the hips above the lowest foot joint at rest, in the source's units. */
function hipHeight(get: (b: string) => THREE.Vector3, basis: THREE.Quaternion, feet: string[]) {
  const y = (b: string) => get(b).applyQuaternion(basis).y;
  return y('Pelvis') - Math.min(...feet.map(y));
}

export function retarget(sk: Skeleton, rig: SourceRig, clip: SourceClip, map: BoneMap, opts: RetargetOptions = {}): Retargeted {
  const missing = REQUIRED.filter((b) => !map[b] || !rig.joints.some((j) => j.name === map[b]));
  if (missing.length) throw new Error(`${clip.name}: the source has no bone for ${missing.join(', ')}`);
  const src = buildSource(rig);
  const B = sourceBasis(src, map);

  // fox at rest, then align each mapped bone with its source bone's rest direction (fox space == world here)
  for (const k in sk.rest) sk.bones[k].quaternion.copy(sk.rest[k]);
  sk.bones.Pelvis.position.copy(sk.restPos.Pelvis);
  sk.root.updateMatrixWorld(true);
  const restPelvisW = wpos(sk.bones.Pelvis);
  const foxFeet = ['L Toe0', 'R Toe0', 'L Foot', 'R Foot'];
  const foxHeight = restPelvisW.y - Math.min(...foxFeet.map((b) => wpos(sk.bones[b]).y));
  for (const b of BONES) {
    const c = CHILD[b];
    if (!map[b] || !c || !map[c] || !sk.bones[b] || !sk.bones[c]) continue;
    const d = wpos(src.joints[map[c]]).sub(wpos(src.joints[map[b]])).applyQuaternion(B);
    if (d.lengthSq() > 1e-12) aimBone(sk.bones[b], sk.bones[c], d, new THREE.Quaternion());
  }
  sk.root.updateMatrixWorld(true);
  const aligned: Record<string, THREE.Quaternion> = {};
  const alignedLocal: Record<string, THREE.Quaternion> = {};
  for (const b of BONES) if (sk.bones[b]) { aligned[b] = wquat(sk.bones[b]); alignedLocal[b] = sk.bones[b].quaternion.clone(); }
  const srcRestW: Record<string, THREE.Quaternion> = {};
  for (const b in map) if (src.joints[map[b]]) srcRestW[b] = B.clone().multiply(wquat(src.joints[map[b]]));
  const srcFeet = ['L Foot', 'R Foot', ...(map['L Toe0'] ? ['L Toe0', 'R Toe0'] : [])];
  const srcHips = src.joints[map.Pelvis];
  const srcHipRest = wpos(srcHips);
  const scale = foxHeight / hipHeight((b) => wpos(src.joints[map[b]]), B, srcFeet);

  const [f0, f1] = opts.range ?? [0, clip.frames - 1];
  const speed = opts.speed ?? 1;
  const fps = clip.fps;
  const n = f1 - f0 + 1;
  const duration = (n - 1) / fps / speed;
  const baseW = wquat(sk.bones.Pelvis.parent!);
  const rot: Record<string, number[]> = Object.fromEntries(BONES.filter((b) => sk.bones[b]).map((b) => [b, [] as number[]]));
  const disp: THREE.Vector3[] = [];
  const prev: Record<string, THREE.Quaternion> = {};
  const parentOf: Record<string, string | undefined> = {};
  for (const b of BONES) if (sk.bones[b]) parentOf[b] = BONES.find((p) => sk.bones[p] === sk.bones[b].parent);

  for (let f = f0; f <= f1; f++) {
    for (const [name, o] of Object.entries(src.joints)) {
      const r = clip.rot[name];
      if (r) o.quaternion.fromArray(r, f * 4); else o.quaternion.copy(src.rest[name]);
    }
    if (clip.hips) srcHips.position.fromArray(clip.hips, f * 3);
    src.root.updateMatrixWorld(true);
    const world: Record<string, THREE.Quaternion> = {};
    for (const b of BONES) {
      const bone = sk.bones[b];
      if (!bone) continue;
      const parentKey = parentOf[b];
      const parentW = parentKey ? world[parentKey] : baseW;
      let w: THREE.Quaternion;
      if (srcRestW[b]) {
        const sw = B.clone().multiply(wquat(src.joints[map[b]]));
        w = sw.multiply(srcRestW[b].clone().invert()).multiply(aligned[b]);
      } else {
        w = parentW.clone().multiply(alignedLocal[b]);
      }
      world[b] = w;
      const local = parentW.clone().invert().multiply(w);
      if (prev[b] && prev[b].dot(local) < 0) local.set(-local.x, -local.y, -local.z, -local.w);
      prev[b] = local;
      rot[b].push(local.x, local.y, local.z, local.w);
    }
    disp.push(wpos(srcHips).sub(srcHipRest).applyQuaternion(B).multiplyScalar(scale));
  }

  // root: drift out of loops, kept otherwise; then into the pelvis parent's space
  const drift = disp[n - 1].clone().sub(disp[0]);
  const vel = new THREE.Vector3(drift.x, 0, drift.z).divideScalar(Math.max(duration, 1e-6));
  const pelvis: number[] = [];
  const parent = sk.bones.Pelvis.parent!;
  disp.forEach((d, i) => {
    // start over the rest spot; a loop also loses its drift so it ends where it began (vertical motion stays)
    const u = opts.root === 'keep' ? 0 : i / Math.max(1, n - 1);
    const p = new THREE.Vector3(d.x - disp[0].x - drift.x * u, d.y, d.z - disp[0].z - drift.z * u);
    pelvis.push(...parent.worldToLocal(restPelvisW.clone().add(p)).toArray());
  });
  const times = Array.from({ length: n }, (_, i) => i / fps / speed);
  return {
    name: clip.name, duration, fps: fps * speed, times, rot, pelvis,
    speed: [vel.x, 0, vel.z],
    rootOffset: opts.root === 'keep' ? [drift.x, drift.y, drift.z] : [0, 0, 0],
  };
}
