// A fox's bones worked on in its bike's own space (docs/traits.md: +Y up, +Z ahead, +X the rider's left).
import * as THREE from 'three';

export class RiderBones {
  protected bones: Record<string, THREE.Bone>;
  protected bike: THREE.Object3D;

  constructor(bones: Record<string, THREE.Bone>, bike: THREE.Object3D) {
    this.bones = bones;
    this.bike = bike;
  }

  protected at(b: string | THREE.Object3D) {
    return this.bike.worldToLocal((typeof b === 'string' ? this.bones[b] : b).getWorldPosition(new THREE.Vector3()));
  }
  protected turnOf(b: string | THREE.Object3D) {
    const q = (typeof b === 'string' ? this.bones[b] : b).getWorldQuaternion(new THREE.Quaternion());
    return this.bike.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q);
  }
  protected set(b: string | THREE.Object3D, turn: THREE.Quaternion) {
    const o = typeof b === 'string' ? this.bones[b] : b;
    o.quaternion.copy(this.turnOf(o.parent!).invert().multiply(turn));
  }
  /** turns a bone so its child lies toward a point */
  protected point(b: THREE.Object3D, child: THREE.Object3D, to: THREE.Vector3) {
    const at = this.at(b), from = this.at(child).sub(at).normalize();
    this.set(b, new THREE.Quaternion().setFromUnitVectors(from, to.clone().sub(at).normalize()).multiply(this.turnOf(b)));
  }
  /** two-bone IK: the end of a limb onto a point, its elbow or knee bent toward `out` */
  protected reach(upper: THREE.Object3D, fore: THREE.Object3D, end: THREE.Object3D, to: THREE.Vector3, out: THREE.Vector3) {
    const a = this.at(upper), b = this.at(fore), l1 = a.distanceTo(b), l2 = b.distanceTo(this.at(end));
    const way = to.clone().sub(a), far = Math.min(way.length(), (l1 + l2) * 0.999);
    way.normalize();
    const bend = Math.acos(Math.min(1, Math.max(-1, (l1 * l1 + far * far - l2 * l2) / (2 * l1 * far))));
    const side = out.clone().addScaledVector(way, -out.dot(way)).normalize();
    const joint = a.clone().addScaledVector(way, Math.cos(bend) * l1).addScaledVector(side, Math.sin(bend) * l1);
    this.point(upper, fore, joint);
    this.point(fore, end, a.addScaledVector(way, far));
  }
}
