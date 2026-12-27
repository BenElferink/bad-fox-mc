// The bike you see: its model (or both of the Champ's), moved by the physics' pose and by the feel's lean, squat, wheelie
// and slide, with its bars turned and its wheels rolling and staying on the ground while the body moves over them.
import * as THREE from 'three';
import type { Pose } from '../engine/physics/protocol';
import type { BikeRig, VariantName } from './bikes';
import type { Body } from './feel';
import type { BikeView } from './session';

const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

interface Part { node: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion }
interface Model { holder: THREE.Group; front?: Part; rear?: Part; steer?: Part }
const part = (node: THREE.Object3D | undefined): Part | undefined => node && { node, p: node.position.clone(), q: node.quaternion.clone() };

export class BikeModel implements BikeView {
  /**
   * Add this to the scene itself, and give it to #19's RideController as its bike. Its first child stands in for the
   * bars, so the fox's hands keep hold through a change of model.
   */
  readonly chassis = new THREE.Group();
  private rig: BikeRig;
  private models = new Map<VariantName, Model>();
  private bars: THREE.Object3D | null = null;
  private now: VariantName = 'base';
  private spin = 0;

  constructor(rig: BikeRig, name = 'bike') {
    this.rig = rig;
    this.chassis.name = name;
    if (rig.steer) {
      this.bars = new THREE.Object3D();
      this.bars.name = rig.steer.node;
      this.bars.position.set(...rig.steer.pivot).y += rig.groundOffset;
      this.chassis.add(this.bars);
    }
  }

  /** a loaded GLB's scene (docs/traits.md: body, steer, wheel_front, wheel_rear) */
  add(variant: VariantName, scene: THREE.Object3D) {
    const { wheels, steer } = this.rig, holder = new THREE.Group();
    holder.position.y = this.rig.groundOffset;
    holder.add(scene);
    holder.visible = variant === this.now;
    const find = (n?: string) => (n ? part(scene.getObjectByName(n)) : undefined);
    this.models.set(variant, { holder, front: find(wheels.front?.node), rear: find(wheels.rear?.node), steer: find(steer?.node) });
    this.chassis.add(holder);
  }

  use(variant: VariantName) {
    this.now = variant;
    for (const [name, m] of this.models) m.holder.visible = name === variant;
  }

  show(pose: Pose, body: Body, bars: number, rolled: number, fallen: number) {
    const { wheels, wheelbase } = this.rig, half = (wheelbase ?? this.rig.length * 0.7) / 2;
    const front = new THREE.Vector3(0, 0, wheels.front?.center[2] ?? half), rear = new THREE.Vector3(0, 0, wheels.rear?.center[2] ?? -half);

    // the slide turns it about the front tyre; a wheelie about the back one, a stoppie about the front one; it leans
    // and falls about the line under its tyres
    const yaw = new THREE.Quaternion().setFromAxisAngle(Y, body.yaw);
    const roll = new THREE.Quaternion().setFromAxisAngle(Z, -(body.lean + fallen));
    const lift = new THREE.Quaternion().setFromAxisAngle(X, -body.lift);
    const pitch = new THREE.Quaternion().setFromAxisAngle(X, -body.pitch);
    const tyre = body.lift >= 0 ? rear : front;
    const raised = tyre.clone().sub(tyre.clone().applyQuaternion(lift));
    const at = raised.applyQuaternion(roll).applyQuaternion(yaw).add(front.clone().sub(front.clone().applyQuaternion(yaw)));
    at.y += body.heave + Math.abs(Math.sin(fallen)) * this.rig.width * 0.3;

    const world = new THREE.Quaternion(...pose.q);
    this.chassis.quaternion.copy(world).multiply(yaw).multiply(roll).multiply(lift).multiply(pitch);
    this.chassis.position.copy(at.applyQuaternion(world)).add(new THREE.Vector3(...pose.p));

    this.spin += rolled;
    this.bars?.quaternion.setFromAxisAngle(Y, bars);
    const turn = new THREE.Quaternion().setFromAxisAngle(Y, bars);
    for (const m of this.models.values()) {
      if (m.steer) m.steer.node.quaternion.copy(m.steer.q).multiply(turn);
      for (const [w, r] of [[m.front, wheels.front], [m.rear, wheels.rear]] as const) {
        if (!w || !r) continue;
        // the wheel stays on the road while the body rises and dips over it
        w.node.position.copy(w.p).y -= body.heave + r.center[2] * Math.sin(body.pitch);
        w.node.quaternion.copy(w.q);
        if (w === m.front && m.steer) w.node.quaternion.multiply(turn);
        w.node.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(X, (this.spin / r.radius) % (Math.PI * 2)));
      }
    }
  }
}
