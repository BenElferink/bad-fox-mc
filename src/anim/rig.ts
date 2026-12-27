// The fox rig: one per gender, 66 joints with 3ds Max Biped names, shared by every fox of that gender (docs/traits.md).
// Clips and poses name bones canonically: the node name without its rig prefix ('Female Fox _ L Hand' -> 'L Hand'),
// with one exception: the male rig names its left thigh 'Bone', which is canonically 'L Thigh'.
// Fox space: +Y up, +Z forward (the way the fox faces), +X the fox's left (as in src/fox/pose.ts).
import * as THREE from 'three';

export type V3 = [number, number, number];
export type Q4 = [number, number, number, number];
export type Gender = 'F' | 'M';

const FINGERS = [0, 1, 2, 3].flatMap((f) => [`Finger${f}`, `Finger${f}1`, `Finger${f}2`, `Finger${f}Nub`]);
const SIDE = ['Clavicle', 'UpperArm', 'Forearm', 'Hand', ...FINGERS, 'Thigh', 'Calf', 'Foot', 'Toe0', 'Toe0Nub'];
const TAIL = ['Tail', 'Tail1', 'Tail2', 'Tail3', 'Tail4', 'Tail5', 'Tail6', 'Tail7', 'TailNub'];

/** Every canonical bone name, parents before children. */
export const BONES: readonly string[] = [
  'Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'HeadNub',
  ...['L', 'R'].flatMap((s) => SIDE.map((b) => `${s} ${b}`)),
  ...TAIL,
];

/** The bone each bone points at (aims and IK use the direction from a bone to this child). */
export const CHILD: Record<string, string> = {
  Pelvis: 'Spine', Spine: 'Spine1', Spine1: 'Spine2', Spine2: 'Neck', Neck: 'Head', Head: 'HeadNub',
  ...Object.fromEntries(TAIL.slice(0, -1).map((t, i) => [t, TAIL[i + 1]])),
};
for (const s of ['L', 'R']) {
  const c = (a: string, b: string) => (CHILD[`${s} ${a}`] = `${s} ${b}`);
  c('Clavicle', 'UpperArm'); c('UpperArm', 'Forearm'); c('Forearm', 'Hand'); c('Hand', 'Finger2');
  c('Thigh', 'Calf'); c('Calf', 'Foot'); c('Foot', 'Toe0'); c('Toe0', 'Toe0Nub');
  for (let f = 0; f < 4; f++) { c(`Finger${f}`, `Finger${f}1`); c(`Finger${f}1`, `Finger${f}2`); c(`Finger${f}2`, `Finger${f}Nub`); }
}

/** Bones above the hips: what an upper-body layer (a swing while walking) animates. */
export const UPPER = new Set(BONES.filter((b) => /^(Spine1|Spine2|Neck|Head|HeadNub)$/.test(b) || /^[LR] (Clavicle|UpperArm|Forearm|Hand|Finger)/.test(b)));
export const LOWER = new Set(BONES.filter((b) => !UPPER.has(b)));

/** Canonical name of a rig node, as loaded by three.js (spaces turned into '_') or as written in the GLB. */
export function canonical(nodeName: string): string {
  const k = nodeName.replace(/^(Female[ _]*Fox[ _]*|MaleFox[ _]*)/, '').replace(/_/g, ' ').trim();
  return k === 'Bone' ? 'L Thigh' : k;
}

/** Swaps the side of a canonical bone name ('L Hand' <-> 'R Hand'). */
export const mirrorName = (b: string) => (b.startsWith('L ') ? 'R ' + b.slice(2) : b.startsWith('R ') ? 'L ' + b.slice(2) : b);

/** One joint of a rest rig: canonical name, node name in the GLB, parent (canonical) and rest local transform. */
export interface RigJoint { name: string; node: string; parent: string | null; t: V3; r: Q4; s: V3 }

/**
 * A gender's rest rig, read from the trait library by tools/anim (data/anim/rigs.json).
 * root is the world matrix of the Pelvis' parent in the part GLB (column-major); unitM is metres per rig unit for a
 * 1.75 m fox of that gender (src/fox/compose.ts normalises every fox to 1.75 m; skins differ by a few millimetres).
 */
export interface RigData { gender: Gender; root: number[]; unitM: number; joints: RigJoint[] }

export interface Skeleton {
  /** fox space: scaled so one unit is one metre, feet at y = 0 is not guaranteed (rest pelvis height is restPelvis.y) */
  root: THREE.Object3D;
  bones: Record<string, THREE.Bone>;
  rest: Record<string, THREE.Quaternion>;
  restPos: Record<string, THREE.Vector3>;
  gender: Gender;
  unitM: number;
}

/** Builds a bone hierarchy from rig data (no meshes): what tools/anim bakes clips on and checks run against. */
export function buildSkeleton(rig: RigData): Skeleton {
  const top = new THREE.Group();
  top.scale.setScalar(rig.unitM);
  const base = new THREE.Object3D();
  base.matrixAutoUpdate = false;
  base.matrix.fromArray(rig.root);
  top.add(base);
  const bones: Record<string, THREE.Bone> = {};
  const rest: Record<string, THREE.Quaternion> = {};
  const restPos: Record<string, THREE.Vector3> = {};
  for (const j of rig.joints) {
    const b = new THREE.Bone();
    b.name = j.node;
    b.position.fromArray(j.t);
    b.quaternion.fromArray(j.r);
    b.scale.fromArray(j.s);
    (j.parent ? bones[j.parent] : base).add(b);
    bones[j.name] = b;
    rest[j.name] = b.quaternion.clone();
    restPos[j.name] = b.position.clone();
  }
  top.updateMatrixWorld(true);
  return { root: top, bones, rest, restPos, gender: rig.gender, unitM: rig.unitM };
}

/** A composed fox's bones under canonical names (src/fox/compose.ts keys the male left thigh as 'Bone'). */
export function canonicalBones(bones: Record<string, THREE.Bone>): Record<string, THREE.Bone> {
  const out: Record<string, THREE.Bone> = {};
  for (const k in bones) out[k === 'Bone' ? 'L Thigh' : k] = bones[k];
  return out;
}

/** Resets every bone to its rest rotation (and the pelvis to its rest position). */
export function resetPose(bones: Record<string, THREE.Bone>, rest: Record<string, THREE.Quaternion>, pelvisRest?: THREE.Vector3) {
  for (const k in rest) bones[k]?.quaternion.copy(rest[k]);
  if (pelvisRest) bones.Pelvis?.position.copy(pelvisRest);
}
