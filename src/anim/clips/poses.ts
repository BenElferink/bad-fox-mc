// Shared poses for the hand-keyed clips. Directions are fox space (+X the fox's left, +Y up, +Z forward), written for
// the left side; `sym` adds the mirrored right side. Grips are in arm lengths from the shoulder centre (keyed.ts).
import type { Grip, Pose } from '../keyed';
import type { V3 } from '../rig';

/** Left-side aims, plus the same for the right side mirrored. */
export function sym(aim: Record<string, V3>): Record<string, V3> {
  const out: Record<string, V3> = {};
  for (const [b, v] of Object.entries(aim)) {
    out[`L ${b}`] = v;
    out[`R ${b}`] = [-v[0], v[1], v[2]];
  }
  return out;
}

/** A grip: palm position (arm lengths from the shoulder centre), weapon axis, knuckle direction; chest frame. */
export const G = (p: V3, axis: V3, knuckle: V3): Grip => [...p, ...axis, ...knuckle];

/** The support hand on a two-handed weapon: `along` arm lengths further up the shaft, holding it the same way. */
export function support(g: Grip, along: number, knuckle?: V3): Grip {
  const n = Math.hypot(g[3], g[4], g[5]) || 1;
  return [g[0] + (g[3] / n) * along, g[1] + (g[4] / n) * along, g[2] + (g[5] / n) * along, g[3], g[4], g[5], ...(knuckle ?? [g[6], g[7], g[8]])] as Grip;
}

const LEGS_STAND = sym({ Thigh: [0.06, -1, 0.02], Calf: [0.04, -1, -0.06], Foot: [0.05, -0.55, 1] });
const ARMS_DOWN = sym({ UpperArm: [0.25, -1, 0.02], Forearm: [0.1, -1, 0.25] });

/** Standing at ease: arms down, hands relaxed. */
export const STAND: Pose = { aim: { ...LEGS_STAND, ...ARMS_DOWN }, turn: {}, curl: { L: 0.35, R: 0.35 } };

/** Fighting stance legs: left foot forward, knees soft, hips turned a little to the right. */
export const STANCE: Pose = {
  aim: {
    'L Thigh': [0.12, -1, 0.28], 'L Calf': [0.05, -1, -0.12], 'L Foot': [0.15, -0.5, 1],
    'R Thigh': [-0.14, -1, -0.22], 'R Calf': [-0.05, -1, -0.22], 'R Foot': [-0.35, -0.5, 1],
  },
  turn: { Pelvis: [0, -18, 0], Spine1: [4, 6, 0], Spine2: [3, 8, 0], Head: [-4, 4, 0] },
  root: [0, -0.05, 0],
};

/** Fists up. */
export const GUARD_ARMS: Pose = {
  grip: { L: G([0.14, 0.12, 0.52], [0.1, 1, 0.35], [0, 0.25, 1]), R: G([-0.16, 0.08, 0.36], [-0.1, 1, 0.3], [0, 0.25, 1]) },
  elbow: { L: [0.5, -1, 0], R: [-0.5, -1, 0] },
  curl: { L: 1, R: 1 },
};

/** Lying on the back, face up, arms out (the end of a knockdown backwards). */
export const LIE_UP: Pose = {
  turn: { Pelvis: [-88, 0, 0], Head: [-6, 0, 8] },
  height: 0.13,
  aim: {
    ...sym({ Thigh: [0.14, 0.04, 1], Calf: [0.06, 0.02, 1], Foot: [0.2, 1, 0.25], UpperArm: [0.9, 0.02, -0.35], Forearm: [0.75, 0.05, -0.6] }),
  },
  curl: { L: 0.3, R: 0.3 },
};

/** Lying face down, arms by the head (the end of a knockdown forwards). */
export const LIE_DOWN: Pose = {
  turn: { Pelvis: [88, 0, 0], Head: [12, 20, 0] },
  height: 0.15,
  aim: { ...sym({ Thigh: [0.14, 0.05, -1], Calf: [0.06, 0.12, -1], Foot: [0.1, -1, -0.2], UpperArm: [0.8, -0.05, 0.55], Forearm: [-0.25, -0.05, 1] }) },
  curl: { L: 0.4, R: 0.4 },
};
