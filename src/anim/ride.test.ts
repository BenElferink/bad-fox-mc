import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import * as THREE from 'three';
import { gripFrame } from './ik';
import { RideController, RIDE_IDLE, type BikeRig, type RideInput } from './ride';
import { at, foxOn, RIGS } from './fixtures/foxes';

setDefaultTimeout(30_000); // every fox samples its clips anew

// A bike sized for the synthetic fox (pelvis 1 m up) and the Dirt Bike (data/traits/manifest.json) for the real rigs: the
// ride must seat the fox and pin hands and feet within 1 cm. tools/anim's check runs the same on all 11 bikes.
const BIKE: BikeRig = { anchors: { seat: [0, 0.72, -0.25], grip: [0.26, 1.0, 0.22], peg: [0.17, 0.32, -0.02] }, steer: { node: 'steer', pivot: [0, 0.95, 0.3] }, groundOffset: 0, width: 0.55 };
const DIRT: BikeRig = { anchors: { seat: [0, 0.68, -0.1], grip: [0.2, 0.84, 0.21], peg: [0.13, 0.28, 0] }, steer: { node: 'steer', pivot: [0, 0.529, 0.433] }, groundOffset: 0, width: 0.472, wheels: { rear: { radius: 0.254 } } };

async function rider(cls: string, rig = 'synthetic') {
  const f = await foxOn(RIGS[rig]), spec = rig === 'synthetic' ? BIKE : DIRT;
  const bike = new THREE.Group(), steer = new THREE.Group();
  steer.name = 'steer';
  steer.position.fromArray(spec.steer!.pivot);
  bike.add(steer);
  bike.rotation.order = 'YXZ';
  f.scene.add(bike);
  const ride = new RideController(f.anim, bike, spec, cls);
  const beside = () => bike.localToWorld(ride.standSpot());
  /** puts the fox where it gets on from */
  const walkUp = () => { f.fox.position.copy(beside()); f.fox.quaternion.copy(bike.quaternion); };
  const mounted = async () => { walkUp(); void ride.mount(); await f.run(60); };
  const palm = { L: gripFrame(f.anim.bones, 'L', f.anim.rest).palm, R: gripFrame(f.anim.bones, 'R', f.anim.rest).palm };
  const side = (a: [number, number, number], s: 'L' | 'R') => new THREE.Vector3(s === 'L' ? a[0] : -a[0], a[1], a[2]);
  /** how far the palms are from the grips and the balls of the feet from the pegs, by the bike alone (not ride.miss) */
  const off = () => {
    let hands = 0, feet = 0;
    for (const s of ['L', 'R'] as const) {
      const grip = side(spec.anchors.grip, s).sub(steer.position).applyQuaternion(steer.quaternion).add(steer.position);
      hands = Math.max(hands, bike.localToWorld(grip).distanceTo(f.anim.bones[`${s} Hand`].localToWorld(palm[s].clone())));
      feet = Math.max(feet, bike.localToWorld(side(spec.anchors.peg, s)).distanceTo(at(f.anim.bones[`${s} Toe0`])));
    }
    return { hands, feet };
  };
  const hips = () => bike.worldToLocal(at(f.anim.bones.Pelvis));
  return { ...f, bike, steer, ride, beside, walkUp, mounted, off, hips };
}
type Rider = Awaited<ReturnType<typeof rider>>;
const settled = (p: Promise<unknown>) => { const w = { got: '' }; p.then(() => { w.got = 'resolved'; }, () => { w.got = 'rejected'; }); return w; };

for (const rig of Object.keys(RIGS))
  describe(`riding (${rig} rig)`, () => {
    it('holds the grips and pegs on a turned bike, its bars turned as the fox gets on, in every lean, and hops off beside it', async () => {
      const r = await rider(rig === 'synthetic' ? 'cruiser' : 'offroad', rig);
      r.bike.position.set(8, 0, -3);
      r.bike.rotation.y = 2;
      r.steer.rotation.y = 0.4;
      await r.mounted();
      expect(r.ride.state).toBe('riding');
      const scenes: [string, Partial<RideInput>][] = [
        ['straight', {}], ['bars left', { steer: 0.3 }], ['bars right', { steer: -0.3 }], ['lean left', { lean: 0.6, steer: 0.1 }], ['lean right', { lean: -0.6, steer: -0.1 }],
        ['brake', { brake: 1, speed: 10 }], ['flat out', { speed: 30, throttle: 1 }], ['in the air', { airborne: true, speed: 10 }],
      ];
      for (const [name, input] of scenes) {
        await r.run(30, () => {
          r.steer.rotation.y = input.steer ?? 0;
          r.bike.rotation.z = -(input.lean ?? 0);
          r.ride.set({ ...RIDE_IDLE, ...input });
          r.anim.lookAt(name === 'straight' ? r.bike.localToWorld(new THREE.Vector3(5, 2, 2)) : null);
        });
        const o = r.off();
        expect({ name, hands: o.hands < 0.01, feet: o.feet < 0.01 }).toEqual({ name, hands: true, feet: true });
      }
      r.bike.rotation.z = 0;
      const gone = settled(r.ride.dismount());
      await r.run(60);
      expect(gone.got).toBe('resolved');
      expect(r.ride.state).toBe('off');
      expect(r.fox.parent).toBe(r.scene);
      expect(r.fox.position.distanceTo(r.beside())).toBeLessThan(0.02);
      expect(r.anim.current).toBe('locomotion');
    });
  });

describe('hopping on', () => {
  it('starts from where the fox stands, without a jump', async () => {
    const r = await rider('cruiser');
    r.walkUp();
    r.fox.position.add(new THREE.Vector3(0.15, 0, 0.2));
    r.fox.rotateY(0.3);
    await r.run(1);
    const was = r.fox.getWorldPosition(new THREE.Vector3()), q = r.fox.getWorldQuaternion(new THREE.Quaternion());
    void r.ride.mount();
    await r.run(1);
    for (let i = 0; i < 4 && r.ride.state !== 'mounting'; i++) await r.run(1);
    expect(r.ride.state).toBe('mounting');
    await r.run(1); // the first frame the hop on poses
    expect(at(r.fox).distanceTo(was)).toBeLessThan(0.06);
    expect(r.fox.getWorldQuaternion(new THREE.Quaternion()).angleTo(q)).toBeLessThan(0.1);
    await r.run(60);
    expect(r.off().hands).toBeLessThan(0.01);
  });
  it('the feet turn with the body when it stood facing another way', async () => {
    const r = await rider('cruiser');
    r.walkUp();
    r.fox.rotateY(Math.PI / 2);
    void r.ride.mount();
    await r.run(10); // the step-in is over, the left foot still planted
    expect(r.ride.state).toBe('mounting');
    const hip = r.bike.worldToLocal(at(r.anim.bones['L Thigh'])), ball = r.bike.worldToLocal(at(r.anim.bones['L Toe0']));
    const toe = ball.clone().sub(r.bike.worldToLocal(at(r.anim.bones['L Foot'])));
    expect(Math.abs(Math.atan2(toe.x, toe.z))).toBeLessThan(0.4); // it points the way the bike does
    expect(Math.abs(ball.x - hip.x)).toBeLessThan(0.25);
  });
  it('bail() before the clips have loaded calls it off: the fox stays where it is', async () => {
    const r = await rider('cruiser');
    r.walkUp();
    const p = settled(r.ride.mount());
    r.ride.bail();
    await r.run(10);
    expect(p.got).toBe('resolved');
    expect(r.ride.state).toBe('off');
    expect(r.fox.parent).toBe(r.scene);
    expect(r.anim.current).not.toBe('bail');
    await r.mounted();
    expect(r.ride.state).toBe('riding');
  });
  it('a second mount() joins the first', async () => {
    const r = await rider('cruiser');
    r.walkUp();
    const a = settled(r.ride.mount()), b = settled(r.ride.mount());
    await r.run(60);
    expect([a.got, b.got, r.ride.state]).toEqual(['resolved', 'resolved', 'riding']);
  });
  it('another clip halfway ends it off the bike, and mount() says so', async () => {
    const r = await rider('cruiser');
    r.walkUp();
    const p = settled(r.ride.mount());
    await r.run(15);
    expect(r.ride.state).toBe('mounting');
    void r.anim.play('hit_back');
    await r.run(3);
    expect(p.got).toBe('rejected');
    expect(r.ride.state).toBe('off');
    expect(r.fox.parent).toBe(r.scene);
  });
});

describe('on the bike', () => {
  const riding = async (cls: string) => { const r = await rider(cls); await r.mounted(); return r; };
  it('a hit that does not throw the rider goes back to riding', async () => {
    const r = await riding('cruiser');
    void r.anim.play('hit_back');
    await r.run(40);
    expect(r.ride.state).toBe('riding');
    expect(r.anim.current).toBe('ride_cruiser');
  });
  it('pedals a bicycle forward: at the top of its turn a foot moves ahead', async () => {
    const r = await riding('bicycle');
    const ball = () => r.bike.worldToLocal(at(r.anim.bones['L Toe0']));
    let feet = 0, tops = 0, was = ball();
    for (let i = 0; i < 60; i++) {
      await r.run(1, () => r.ride.set({ speed: 6 }));
      feet = Math.max(feet, r.ride.miss.feet);
      const now = ball();
      if (i > 2 && Math.min(was.y, now.y) > BIKE.anchors.peg[1] + 0.06) { tops++; expect(now.z).toBeGreaterThan(was.z); }
      was = now;
    }
    expect(tops).toBeGreaterThan(2);
    expect(feet).toBeLessThan(0.01);
  });
  it('an offroad rider stands up over rough ground, but not parked on it', async () => {
    const r = await riding('offroad');
    const seat = r.hips().y;
    await r.run(20, () => r.ride.set({ rough: 1, speed: 0 }));
    expect(Math.abs(r.hips().y - seat)).toBeLessThan(0.01);
    await r.run(20, () => r.ride.set({ rough: 1, speed: 10 }));
    expect(r.anim.additiveWeight('ride_stand')).toBeCloseTo(1, 5);
    expect(r.hips().y - seat).toBeGreaterThan(0.02);
  });
  it('the rider leans to the side of the turn', async () => {
    const r = await riding('sport');
    const head = () => r.bike.worldToLocal(at(r.anim.bones.Head)).x;
    await r.run(20, () => r.ride.set({ lean: 0.6 }));
    expect(head()).toBeGreaterThan(0.02); // + is the left
    await r.run(20, () => r.ride.set({ lean: -0.6 }));
    expect(head()).toBeLessThan(-0.02);
  });
  it('hopping off out of the air brings the hips down over a few frames', async () => {
    const r = await riding('sport');
    const seat = r.hips().y;
    await r.run(20, () => r.ride.set({ airborne: true }));
    const up = r.hips().y - seat;
    expect(up).toBeGreaterThan(0.02);
    void r.ride.dismount();
    await r.run(1);
    expect(r.hips().y - seat).toBeGreaterThan(up * 0.4);
  });
  it('numbers that are not numbers change nothing', async () => {
    const r = await riding('cruiser');
    await r.run(5, () => r.ride.set({ speed: NaN, lean: NaN, brake: Infinity }));
    expect(r.ride.input).toEqual(RIDE_IDLE);
    expect(r.off().hands).toBeLessThan(0.01);
  });
});

describe('leaving the bike', () => {
  const where = (r: Rider) => ({ p: at(r.fox), q: r.fox.getWorldQuaternion(new THREE.Quaternion()) });
  it('a bail throws the fox off, from where it sat', async () => {
    const r = await rider('sport');
    r.bike.position.set(5, 0, 2);
    await r.mounted();
    await r.run(10, () => { r.bike.rotation.z = -0.4; });
    const was = where(r);
    r.ride.bail();
    expect(r.ride.state).toBe('bailed');
    expect(r.fox.parent).toBe(r.scene);
    expect(at(r.fox).distanceTo(was.p)).toBeLessThan(1e-4);
    expect(where(r).q.angleTo(was.q)).toBeLessThan(1e-3);
    // the bike goes its own way
    await r.run(5, () => { r.bike.position.x += 0.3; });
    expect(r.anim.current).toBe('bail');
    expect(at(r.fox).distanceTo(was.p)).toBeLessThan(1e-4);
  });
  it('a crash on the frame the brakes went on leaves no layer on the fox', async () => {
    const r = await rider('sport');
    await r.mounted();
    r.ride.set({ brake: 1, airborne: true, lean: 0.6 });
    r.ride.bail();
    await r.run(20);
    for (const n of ['ride_brace', 'ride_air', 'ride_lean_L']) expect(r.anim.additiveWeight(n)).toBe(0);
  });
  it('disposed while riding, the fox is off the bike and back on its feet', async () => {
    const r = await rider('cruiser');
    await r.mounted();
    await r.run(5, () => r.ride.set({ brake: 1 }));
    r.ride.dispose();
    await r.run(20);
    expect(r.ride.state).toBe('off');
    expect(r.fox.parent).toBe(r.scene);
    expect(r.anim.additiveWeight('ride_brace')).toBe(0);
    expect(r.anim.current).toBe('locomotion');
  });
  it('the fox on another bike by now is that one\'s: the first lets go of nothing', async () => {
    const r = await rider('cruiser');
    await r.mounted();
    const other = new THREE.Group();
    other.position.set(0, 0, 6);
    r.scene.add(other);
    const next = new RideController(r.anim, other, { ...BIKE, steer: null }, 'cruiser');
    void next.mount();
    await r.run(60, () => next.set({ brake: 1 }));
    expect([r.ride.state, next.state]).toEqual(['off', 'riding']);
    expect(r.anim.aboard).toBe(next);
    await r.run(10, () => next.set({ brake: 1 }));
    expect(r.anim.additiveWeight('ride_brace')).toBe(1);
    r.ride.dispose();
    expect(next.state).toBe('riding');
    expect(r.fox.parent).toBe(other);
  });
  it('a fox the game took off the bike is left alone', async () => {
    const r = await rider('cruiser');
    await r.mounted();
    r.scene.attach(r.fox);
    r.fox.position.set(20, 0, 0);
    await r.run(3);
    expect(r.ride.state).toBe('off');
    expect(r.fox.position.toArray()).toEqual([20, 0, 0]);
  });
});
