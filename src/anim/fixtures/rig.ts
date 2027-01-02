// A synthetic fox-like rig for the unit tests: every bone of rig.ts BONES, identity rest rotations, metres, an A-pose
// with the thighs and tail under Spine and the clavicles under Neck, as on the real rig. Proportions are roughly a 1.75 m
// fox's, not exact. The real rigs' rest rotations are not identity: what depends on that is tested on data/anim/rigs.json.
import { BONES, type RigData, type RigJoint, type V3 } from '../rig';

const LEFT: Record<string, [string, V3]> = {
  Clavicle: ['Neck', [0.05, -0.04, 0.01]],
  UpperArm: ['Clavicle', [0.12, 0, 0]],
  Forearm: ['UpperArm', [0.1, -0.24, 0]],
  Hand: ['Forearm', [0.09, -0.22, 0.02]],
  Thigh: ['Spine', [0.1, -0.12, 0]],
  Calf: ['Thigh', [0, -0.42, 0.02]],
  Foot: ['Calf', [0, -0.4, -0.02]],
  Toe0: ['Foot', [0, -0.07, 0.11]],
  Toe0Nub: ['Toe0', [0, 0, 0.05]],
};
const FINGER_BASE: V3[] = [[0.015, -0.03, 0.035], [0.025, -0.08, 0.02], [0.025, -0.085, 0], [0.02, -0.08, -0.02]];
const FINGER_SEG: V3[] = [[0.005, -0.025, 0.012], [0, -0.03, 0], [0, -0.032, 0], [0, -0.028, 0]];

export function syntheticRig(gender: 'F' | 'M' = 'F'): RigData {
  const j: Record<string, { parent: string | null; t: V3 }> = {
    Pelvis: { parent: null, t: [0, 1.0, 0] },
    Spine: { parent: 'Pelvis', t: [0, 0.1, 0] },
    Spine1: { parent: 'Spine', t: [0, 0.14, 0] },
    Spine2: { parent: 'Spine1', t: [0, 0.14, 0] },
    Neck: { parent: 'Spine2', t: [0, 0.16, 0.01] },
    Head: { parent: 'Neck', t: [0, 0.09, 0.02] },
    HeadNub: { parent: 'Head', t: [0, 0.22, 0] },
  };
  for (const [s, sx] of [['L', 1], ['R', -1]] as const) {
    for (const [b, [p, t]] of Object.entries(LEFT)) j[`${s} ${b}`] = { parent: `${s} ${p}`.replace(/^[LR] (Spine|Neck)/, '$1'), t: [t[0] * sx, t[1], t[2]] };
    for (let f = 0; f < 4; f++) {
      const seg: V3 = [FINGER_SEG[f][0] * sx, FINGER_SEG[f][1], FINGER_SEG[f][2]];
      j[`${s} Finger${f}`] = { parent: `${s} Hand`, t: [FINGER_BASE[f][0] * sx, FINGER_BASE[f][1], FINGER_BASE[f][2]] };
      j[`${s} Finger${f}1`] = { parent: `${s} Finger${f}`, t: seg };
      j[`${s} Finger${f}2`] = { parent: `${s} Finger${f}1`, t: seg };
      j[`${s} Finger${f}Nub`] = { parent: `${s} Finger${f}2`, t: seg };
    }
  }
  j.Tail = { parent: 'Spine', t: [0, -0.1, -0.1] };
  for (let i = 1; i <= 7; i++) j[`Tail${i}`] = { parent: i === 1 ? 'Tail' : `Tail${i - 1}`, t: [0, -0.01, -0.08] };
  j.TailNub = { parent: 'Tail7', t: [0, 0, -0.06] };
  const prefix = gender === 'F' ? 'Female Fox _ ' : 'MaleFox ';
  const joints: RigJoint[] = BONES.map((name) => ({
    name,
    node: gender === 'M' && name === 'L Thigh' ? 'Bone' : prefix + name,
    parent: j[name].parent,
    t: j[name].t,
    r: [0, 0, 0, 1],
    s: [1, 1, 1],
  }));
  return { gender, root: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], unitM: 1, joints };
}
