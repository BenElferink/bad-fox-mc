// The bike you see: its model (or both of the Champ's), moved by the physics' pose and by the feel's lean, squat, wheelie
// and slide, with its bars turned and its wheels rolling and staying on the ground while the body moves over them.
import * as THREE from 'three';
import type { Pose } from '../engine/physics/protocol';
import type { BikeRig, GuestBike, VariantName } from './bikes';
import type { Body } from './feel';
import type { BikeView } from './session';
import { sink, UNDER, type Road, type Under } from './under';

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
  private under: Under;
  private models = new Map<VariantName, Model>();
  private bars: THREE.Object3D | null = null;
  private now: VariantName = 'base';
  private spin = 0;

  /** its id says what of it comes near the road (under.ts) */
  constructor({ id, rig }: Pick<GuestBike, 'id' | 'rig'>) {
    this.rig = rig;
    this.under = UNDER[id] ?? { front: [], rear: [], body: [] };
    this.chassis.name = id;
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

  show(pose: Pose, body: Body, bars: number, rolled: number, fallen: number, bump = 0): Road {
    const { wheels, wheelbase } = this.rig, half = (wheelbase ?? this.rig.length * 0.7) / 2;
    const front = new THREE.Vector3(0, 0, wheels.front?.center[2] ?? half), rear = new THREE.Vector3(0, 0, wheels.rear?.center[2] ?? -half);
    const base = front.z - rear.z;

    // it leans over onto the edge of its tyres, which lifts it, and more at the wider one, so it tips a little too. A
    // tyre that is up in the air (a wheelie, a stoppie) lifts nothing
    const up = Math.sin(body.lift) * base * Math.cos(body.lean);
    const stood = (tyre: Under['front'], up: number) => { const s = sink(tyre, body.lean); return Math.max(Math.min(0, s), s - Math.max(0, up)); };
    const f = stood(this.under.front, up), r = stood(this.under.rear, -up);
    const slope = Math.asin((f - r) / base), rise = r - rear.z * Math.sin(slope);

    // the slide turns it about the front tyre; a wheelie about the back hub, a stoppie about the front one; it leans
    // and falls about the line under its tyres
    const yaw = new THREE.Quaternion().setFromAxisAngle(Y, body.yaw);
    const tip = new THREE.Quaternion().setFromAxisAngle(X, -slope);
    const lift = new THREE.Quaternion().setFromAxisAngle(X, -body.lift);
    const pitch = new THREE.Quaternion().setFromAxisAngle(X, -body.pitch);
    const hub = (body.lift >= 0 ? rear : front).clone();
    hub.y = ((body.lift >= 0 ? wheels.rear : wheels.front)?.center[1] ?? 0) + this.rig.groundOffset;
    const raised = hub.clone().sub(hub.clone().applyQuaternion(lift));

    // the springs move it along its own upright, and give no further than its frame touching the road
    const over = tip.clone().multiply(new THREE.Quaternion().setFromAxisAngle(Z, -body.lean)), whole = over.clone().multiply(lift).multiply(pitch);
    const least = this.under.body.map(([x, y, z]) => new THREE.Vector3(body.lean < 0 ? -x : x, y, z).applyQuaternion(whole).y);
    const still = raised.clone().applyQuaternion(over).y + rise, along = Y.clone().applyQuaternion(over).y;
    const heave = Math.max(body.heave, (bump - still - Math.min(...least)) / along);

    const roll = new THREE.Quaternion().setFromAxisAngle(Z, -(body.lean + fallen));
    raised.y += heave;
    const at = raised.applyQuaternion(roll).applyQuaternion(tip).applyQuaternion(yaw).add(front.clone().sub(front.clone().applyQuaternion(yaw)));
    at.y += rise + Math.abs(Math.sin(fallen)) * this.rig.width * 0.3;
    if (fallen) {
      // on its side it lies on what sticks out, not in the road
      const total = body.lean + fallen, flat = tip.clone().multiply(roll).multiply(lift).multiply(pitch);
      const low = this.under.body.map(([x, y, z]) => new THREE.Vector3(total < 0 ? -x : x, y, z).applyQuaternion(flat).y);
      at.y = Math.max(at.y, sink(this.under.front, total), sink(this.under.rear, total), -Math.min(...low));
    }
    const off = at.y;

    const world = new THREE.Quaternion(...pose.q), turn = yaw.clone().multiply(tip).multiply(roll).multiply(lift).multiply(pitch);
    this.chassis.quaternion.copy(world).multiply(turn);
    this.chassis.position.copy(at.applyQuaternion(world)).add(new THREE.Vector3(...pose.p));

    this.spin += rolled;
    this.bars?.quaternion.setFromAxisAngle(Y, bars);
    const steer = new THREE.Quaternion().setFromAxisAngle(Y, bars);
    for (const m of this.models.values()) {
      if (m.steer) m.steer.node.quaternion.copy(m.steer.q).multiply(steer);
      for (const [w, r] of [[m.front, wheels.front], [m.rear, wheels.rear]] as const) {
        if (!w || !r) continue;
        // the wheel keeps its height while the body rises and dips over it
        const y = r.center[1] + this.rig.groundOffset, z = r.center[2], nose = body.lift + body.pitch;
        w.node.position.copy(w.p).y += (y * Math.cos(body.lift) + z * Math.sin(body.lift) - heave - z * Math.sin(nose)) / Math.cos(nose) - y;
        w.node.quaternion.copy(w.q);
        if (w === m.front && m.steer) w.node.quaternion.multiply(steer);
        w.node.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(X, (this.spin / r.radius) % (Math.PI * 2)));
      }
    }
    const { x, y, z } = Y.clone().applyQuaternion(turn.invert());
    return { up: [x, y, z], off };
  }
}
