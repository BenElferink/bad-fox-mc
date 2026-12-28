// The foot on the inside of a lean comes up off its peg when it would go into the road. It works on the fox's bones where
// its rider left them, so it serves the stand-in (still.ts) and #19's rider (fox.ts), whatever each does with its feet.
import * as THREE from 'three';
import type { Fox } from '../fox/compose';
import { RiderBones } from './bones';
import type { Road } from './under';

/**
 * The left foot's own low points, metres from its ankle joint with the fox at rest: of the female and the male skin
 * together, within 5 mm of the lowest of either however the foot is tilted, up to 75°.
 */
export const SOLE = [
  [0.034, -0.157, 0.189], [0.002, -0.031, -0.035], [-0.044, -0.15, 0.163], [0.039, -0.159, 0.057], [0.082, -0.154, 0.148],
  [-0.02, -0.16, 0.072], [-0.025, -0.156, 0.189], [-0.023, -0.049, -0.014], [0.046, -0.167, 0.152], [-0.037, -0.164, 0.152],
  [0.075, -0.164, 0.125], [-0.021, -0.164, 0.184], [0.058, -0.161, 0.079], [0.075, -0.164, 0.145],
];
/** how far a tucked foot stays off the road, metres */
const CLEAR = 0.01;

export class Tuck extends RiderBones {
  private feet: { foot: THREE.Bone; calf: THREE.Bone; thigh: THREE.Object3D; sole: THREE.Vector3[] }[];

  /** `fox`: as compose() made it, in any pose. `bike`: BikeModel.chassis */
  constructor(fox: Fox, bike: THREE.Object3D) {
    super(fox.userData.bones, bike);
    const { rest } = fox.userData, name = new Map<THREE.Object3D, string>(Object.entries(this.bones).map(([k, b]) => [b, k]));
    this.feet = (['L', 'R'] as const).map((side) => {
      const foot = this.bones[`${side} Foot`], calf = this.bones[`${side} Calf`], turn = new THREE.Quaternion();
      for (let o: THREE.Object3D | null = foot; o && o !== fox; o = o.parent) turn.premultiply(rest[name.get(o) ?? ''] ?? o.quaternion);
      turn.invert();
      const sole = SOLE.map(([x, y, z]) => new THREE.Vector3(side === 'L' ? x : -x, y, z).applyQuaternion(turn));
      // male rigs name the left thigh "Bone"
      return { foot, calf, thigh: calf.parent!, sole };
    });
  }

  /** Once a frame, after everything else has posed the legs of a seated fox. */
  update({ up: [x, y, z], off }: Road) {
    const up = new THREE.Vector3(x, y, z);
    for (const { foot, calf, thigh, sole } of this.feet) {
      const ankle = this.at(foot), turn = this.turnOf(foot);
      const short = CLEAR - off - up.dot(ankle) - Math.min(...sole.map((p) => up.dot(p.clone().applyQuaternion(turn))));
      if (short <= 0) continue;
      // up along the bike, the knee bending on the way it is bent
      ankle.y += short / Math.max(up.y, 0.3);
      this.reach(thigh, calf, foot, ankle, this.at(calf).sub(this.at(thigh)));
      this.set(foot, turn);
    }
  }
}
