// Riding: a base loop per seat style, additive layers the game drives (lean, tuck, brace, stand), hop on and off,
// and the bail. Hands and feet are not keyed here: ride.ts puts the palms on the grips and the balls of the feet on
// the pegs every frame (each bike's anchors), so these clips shape the spine, head and tail and leave the limbs to IK.
// The bike is on the fox's right when it stands to hop on: the fox stands at the bike's left and swings its right leg
// over the seat, the way riders mount.
import type { KeyedClip, Pose } from '../keyed';
import type { V3 } from '../rig';
import { STAND, sym } from './poses';

export type RideStyle = 'cruiser' | 'sport' | 'offroad' | 'scooter' | 'bicycle';

/** Which seat style each bike class rides with (data/traits/manifest.json bikes[id].ride.class). */
export const STYLE_OF_CLASS: Record<string, RideStyle> = {
  bicycle: 'bicycle', chopper: 'cruiser', cruiser: 'cruiser', retro: 'cruiser',
  offroad: 'offroad', scrambler: 'offroad', sport: 'sport', lightcycle: 'sport', hover: 'sport', scooter: 'scooter',
};

/** Spine curve per style: pitch of Spine1, Spine2, Neck, Head (degrees, + leans forward). The lean to reach the bars is solved per bike. */
const CURVE: Record<RideStyle, [number, number, number, number]> = {
  cruiser: [3, -7, -3, 3],
  sport: [16, 14, -20, -14],
  offroad: [12, 8, -12, -6],
  scooter: [0, -4, 0, 1],
  bicycle: [10, 6, -10, -5],
};

const TAIL_FLOW: Record<string, V3> = { Tail: [0, -0.35, -1], Tail2: [0, -0.1, -1], Tail4: [0, 0.02, -1], Tail6: [0, 0.05, -1] };

function rideBase(style: RideStyle): KeyedClip {
  const [s1, s2, n, h] = CURVE[style];
  const at = (k: number): Pose => ({ turn: { Spine1: [s1, 0, 0], Spine2: [s2 + k * 1.6, 0, 0], Neck: [n - k * 0.8, 0, 0], Head: [h, k * 2.5, 0] } });
  return {
    name: `ride_${style}`,
    floor: false, // on the seat: the feet are on the pegs (RideController)
    about: `riding, ${style} seat: spine and head (breathing), tail flowing; limbs by IK`,
    duration: 3.2,
    loop: true,
    base: { aim: TAIL_FLOW, curl: { L: 0.9, R: 0.9 } },
    keys: [
      { t: 0, ...at(0) },
      { t: 1.1, ...at(1) },
      { t: 2.2, ...at(-0.4) },
      { t: 3.2, ...at(0) },
    ],
    lag: { Head: 0.12, Neck: 0.06 },
  };
}

/** An additive pose clip: frame 0 is neutral (rest), the last frame is the pose. The game plays it paused at its end with a weight. */
const additive = (name: string, about: string, pose: Pose): KeyedClip => ({
  name, about, duration: 1 / 30, additive: true, keys: [{ t: 0 }, { t: 1 / 30, ...pose }],
});

export const RIDE_CLIPS: KeyedClip[] = [
  ...(['cruiser', 'sport', 'offroad', 'scooter', 'bicycle'] as RideStyle[]).map(rideBase),

  // leaning into a left turn harder than the bike (the game mirrors the weight for right turns: ride_lean_R)
  additive('ride_lean_L', 'additive: rider leans into a left turn, head stays level and looks into it', {
    turn: { Pelvis: [0, 0, -6], Spine1: [2, 4, -9], Spine2: [0, 4, -7], Neck: [0, 6, 9], Head: [-2, 10, 8] },
  }),
  additive('ride_lean_R', 'additive: rider leans into a right turn', {
    turn: { Pelvis: [0, 0, 6], Spine1: [2, -4, 9], Spine2: [0, -4, 7], Neck: [0, -6, -9], Head: [-2, -10, -8] },
  }),
  // flat out: the chest down on the tank, the head up behind the screen (RideController shortens the reach at the same
  // weight, so the elbows bend and tuck in instead of the lean undoing this curve)
  additive('ride_tuck', 'additive: flat out, chest down on the tank, elbows in', {
    turn: { Spine1: [24, 0, 0], Spine2: [22, 0, 0], Neck: [-26, 0, 0], Head: [-18, 0, 0] }, root: [0, -0.04, 0.06],
  }),
  additive('ride_brace', 'additive: braced against hard braking, weight back', {
    turn: { Spine1: [-5, 0, 0], Spine2: [-3, 0, 0], Neck: [4, 0, 0], Head: [3, 0, 0] }, root: [0, -0.01, -0.025],
  }),
  // up on the pegs: RideController lifts the hips over the pegs at this weight (knees still bent: a straight leg can't
  // soak a bump); the layer leans the chest over the bars
  additive('ride_stand', 'additive: up on the pegs over rough ground (offroad), hips off the seat, knees bent', {
    turn: { Spine1: [20, 0, 0], Spine2: [10, 0, 0], Neck: [-16, 0, 0], Head: [-8, 0, 0] },
  }),
  // in the air off a jump (every style): RideController lifts the hips off the seat toward the pegs and back at this
  // weight, so the knees give; the layer crouches the chest over the bars, head up, ready for the landing
  additive('ride_air', 'additive: airborne off a jump, off the seat, knees giving, chest over the bars', {
    turn: { Spine1: [16, 0, 0], Spine2: [8, 0, 0], Neck: [-14, 0, 0], Head: [-8, 0, 0] },
  }),
  additive('ride_look_back_L', 'additive: glance back over the left shoulder', {
    turn: { Spine1: [0, 10, 0], Spine2: [0, 18, 0], Neck: [0, 25, 0], Head: [-4, 30, 0] },
  }),

  {
    name: 'hop_on',
    floor: false,
    about: 'hop on from the bike\'s left: grab the bars, swing the right leg over, sit, settle',
    duration: 1.25,
    base: STAND,
    keys: [
      { t: 0 },
      { t: 0.2, ease: 'in', root: [0, -0.045, 0], turn: { Spine1: [10, -8, 0], Head: [6, -18, 0] } },
      { t: 0.44, turn: { Pelvis: [0, -4, 10], Spine1: [28, -6, -4], Spine2: [10, 0, 0], Head: [-6, -8, 0] },
        aim: { 'R Thigh': [-0.55, 0.05, -0.8], 'R Calf': [-0.3, -0.5, -0.8], 'R Foot': [-0.2, -0.9, -0.3], 'L Thigh': [0.08, -1, 0.05] } },
      { t: 0.64, aim: { 'R Thigh': [-0.9, -0.1, 0.15], 'R Calf': [-0.3, -1, 0.05], 'L Thigh': [0.12, -1, -0.12], 'L Calf': [0.05, -1, -0.2] },
        turn: { Pelvis: [0, -2, 6], Spine1: [18, -2, -2] } },
      { t: 0.88, ease: 'out', turn: { Pelvis: [0, 0, 0], Spine1: [10, 0, 0], Spine2: [4, 0, 0], Head: [0, 0, 0] } },
      { t: 1.02, root: [0, -0.02, 0] },
      { t: 1.25, ease: 'back', root: [0, 0, 0] },
    ],
    lag: { Head: 0.07, 'R Calf': 0.05, 'R Foot': 0.08 },
    curves: {
      // 0 at the stand spot beside the bike, 1 on the seat; lift raises the pelvis over the seat on the way
      path: [[0, 0], [0.24, 0.04], [0.62, 0.62], [0.88, 1], [1.25, 1]],
      lift: [[0, 0], [0.3, 0.05], [0.56, 0.15], [0.86, 0], [1.0, -0.015], [1.25, 0]],
      ikHands: [[0, 0], [0.1, 0], [0.34, 1], [1.25, 1]],
      ikFootL: [[0, 0], [0.62, 0], [0.88, 1], [1.25, 1]],
      ikFootR: [[0, 0], [0.7, 0], [0.92, 1], [1.25, 1]],
      plantL: [[0, 1], [0.56, 1], [0.66, 0], [1.25, 0]],
      plantR: [[0, 1], [0.24, 1], [0.34, 0], [1.25, 0]],
    },
    events: [{ t: 0.3, name: 'grab' }, { t: 0.9, name: 'seated' }],
  },
  {
    name: 'hop_off',
    floor: false,
    about: 'hop off to the bike\'s left: left foot down, swing the right leg back over, let go, step away',
    duration: 1.3,
    // seated legs and relaxed arms under the keys (IK holds hands and feet on the bike until the curves let go)
    base: { aim: { ...STAND.aim, ...sym({ Thigh: [0.15, -0.3, 1], Calf: [0.05, -1, 0.1], Foot: [0.05, -0.5, 1] }) }, curl: { L: 0.9, R: 0.9 } },
    keys: [
      { t: 0, turn: { Spine1: [10, 0, 0], Spine2: [4, 0, 0] } },
      { t: 0.22, ease: 'in', turn: { Pelvis: [0, 4, -8], Spine1: [14, 6, 4], Head: [0, 14, 0] }, aim: { 'L Thigh': [0.45, -1, 0.1], 'L Calf': [0.12, -1, 0] } },
      { t: 0.5, turn: { Pelvis: [0, -4, 10], Spine1: [26, -6, -4], Spine2: [8, 0, 0], Head: [-4, -6, 0] },
        aim: { 'R Thigh': [-0.5, 0.1, -0.85], 'R Calf': [-0.3, -0.45, -0.85], 'R Foot': [-0.2, -0.9, -0.3], 'L Thigh': [0.12, -1, 0.02], 'L Calf': [0.05, -1, -0.05] } },
      { t: 0.82, aim: { ...sym({ Thigh: [0.06, -1, 0.02], Calf: [0.04, -1, -0.06], Foot: [0.05, -0.55, 1] }) }, turn: { Pelvis: [0, 0, 0], Spine1: [6, 0, 0], Spine2: [0, 0, 0], Head: [0, 0, 0] } },
      { t: 1.0, ease: 'out', ...STAND, root: [0, -0.03, 0] },
      { t: 1.3, ease: 'back', root: [0, 0, 0] },
    ],
    lag: { Head: 0.07, 'R Calf': 0.05, 'R Foot': 0.08 },
    curves: {
      path: [[0, 1], [0.3, 0.9], [0.78, 0.12], [1.0, 0], [1.3, 0]],
      lift: [[0, 0], [0.35, 0.06], [0.6, 0.09], [0.9, 0], [1.3, 0]],
      ikHands: [[0, 1], [0.72, 1], [0.98, 0], [1.3, 0]],
      ikFootL: [[0, 1], [0.12, 1], [0.34, 0], [1.3, 0]],
      ikFootR: [[0, 1], [0.3, 1], [0.45, 0], [1.3, 0]],
      plantL: [[0, 0], [0.4, 0], [0.48, 1], [1.3, 1]],
      plantR: [[0, 0], [0.86, 0], [0.96, 1], [1.3, 1]],
    },
    events: [{ t: 0.46, name: 'foot_down' }, { t: 0.95, name: 'release' }],
  },
  {
    name: 'bail',
    floor: false, // in the air: the game moves the body
    about: 'thrown off the bike: arms fly up, body pitches forward and curls (the game moves the body)',
    duration: 0.9,
    keys: [
      { t: 0, turn: { Spine1: [10, 0, 0] } },
      { t: 0.12, ease: 'snap', turn: { Pelvis: [25, 0, 0], Spine1: [-15, 0, 0], Spine2: [-10, 0, 0], Head: [-25, 0, 0] },
        aim: sym({ UpperArm: [0.6, 0.7, 0.35], Forearm: [0.4, 0.9, 0.3], Thigh: [0.15, -0.6, -0.8], Calf: [0.1, -0.8, -0.6] }), curl: { L: 0, R: 0 } },
      { t: 0.45, turn: { Pelvis: [55, 10, -8], Spine1: [15, 0, 0], Spine2: [18, 0, 0], Head: [10, 0, 0] },
        aim: sym({ UpperArm: [0.5, 0.2, 0.85], Forearm: [0.2, 0.5, 0.85], Thigh: [0.2, -0.2, 1], Calf: [0.1, -0.9, 0.3] }) },
      { t: 0.9, ease: 'out', turn: { Pelvis: [70, 15, -10], Spine1: [25, 0, 0], Spine2: [22, 0, 0], Head: [20, 0, 0] },
        aim: { ...sym({ UpperArm: [0.4, -0.1, 0.95], Forearm: [-0.2, 0.3, 0.95], Thigh: [0.2, 0.2, 1], Calf: [0.05, -0.95, 0.2] }) }, curl: { L: 0.6, R: 0.6 } },
    ],
    lag: { 'L Forearm': 0.05, 'R Forearm': 0.07, Head: 0.06, 'L Calf': 0.06, 'R Calf': 0.04 },
    events: [{ t: 0, name: 'thrown' }],
  },
  {
    name: 'airborne',
    floor: false,
    about: 'tumbling through the air after a bail (loop, arms and legs flail)',
    duration: 0.8,
    loop: true,
    keys: [
      { t: 0, aim: { ...sym({ Thigh: [0.25, -0.5, 0.8], Calf: [0.1, -0.9, -0.3] }), 'L UpperArm': [0.8, 0.5, 0.3], 'R UpperArm': [-0.6, 0.6, -0.4], 'L Forearm': [0.5, 0.8, 0.3], 'R Forearm': [-0.4, 0.9, 0] }, turn: { Spine1: [10, 0, 0], Head: [-10, 0, 0] } },
      { t: 0.4, aim: { ...sym({ Thigh: [0.2, -0.8, 0.5], Calf: [0.1, -0.9, -0.5] }), 'L UpperArm': [0.6, 0.6, -0.4], 'R UpperArm': [-0.8, 0.5, 0.3], 'L Forearm': [0.4, 0.9, 0], 'R Forearm': [-0.5, 0.8, 0.3] }, turn: { Spine1: [16, 0, 0], Head: [-4, 0, 0] } },
      { t: 0.8, aim: { ...sym({ Thigh: [0.25, -0.5, 0.8], Calf: [0.1, -0.9, -0.3] }), 'L UpperArm': [0.8, 0.5, 0.3], 'R UpperArm': [-0.6, 0.6, -0.4], 'L Forearm': [0.5, 0.8, 0.3], 'R Forearm': [-0.4, 0.9, 0] }, turn: { Spine1: [10, 0, 0], Head: [-10, 0, 0] } },
    ],
    lag: { 'L Forearm': 0.06, 'R Forearm': 0.06, 'L Calf': 0.05, 'R Calf': 0.05 },
  },
];
