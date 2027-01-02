// Every guest bike on the game's own simulation (Rapier): it stands, pulls away, turns, brakes and stops as its profile says.
import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import manifestJson from '../../data/traits/manifest.json';
import { guestBikes, variantOf, type BikeEntry } from './bikes';
import { feelOf } from './feels';
import type { RideIntent } from './input';
import { add, ahead, G, leftOf, length, rad, rotate, sub, yawOf, yawQuat } from './math';
import { RideSession, type Actor } from './session';
import { flatChunks, instead, plain, simulation, Trial, type Simulation } from './trial';
import { BikeModel } from './view';
import { redtail } from '../engine/county/redtail';
import type { Vec3 } from '../engine/physics/protocol';
import { chunkKey, TILE } from '../engine/stream/chunks';

/** seconds a test may take on a busy machine */
const SLOW = 60_000;

const bikes = guestBikes(manifestJson as unknown as { bikes: Record<string, BikeEntry> })
  .flatMap((b) => (b.variants ? (['base', 'traited'] as const) : (['base'] as const)).map((v) => ({ name: `${b.name} (${v})`, bike: b, ride: variantOf(b, v).ride })));

describe('on loose ground', () => {
  for (const surface of ['gravel', 'grass', 'sand']) it(`every bike keeps its line at full throttle on ${surface}, near enough to steer`, async () => {
    const back = plain(surface, false);
    try {
      for (const { bike, ride } of bikes) {
        const sim = await simulation();
        flatChunks(sim.physics, 4);
        const t = new Trial(sim, bike, ride);
        t.run(1);
        t.run(9, { throttle: 1 }, (r) => {
          expect(Math.abs(yawOf(r.pose.q))).toBeLessThan(rad(20));
          expect(Math.abs(r.side)).toBeLessThan(0.6);
        });
        expect(t.now.v).toBeGreaterThan(Math.min(ride.topSpeedKmh / 3.6, 12) * 0.6);
      }
    } finally { back(); }
  }, SLOW);
});

describe('on the real physics', () => {
  let back = () => {};
  beforeEach(() => { back = plain('asphalt'); });
  afterEach(() => back());

  for (const { name, bike, ride } of bikes) {
    const top = ride.topSpeedKmh / 3.6, feel = feelOf(bike.id, ride.class), cruise = Math.min(12, top * 0.85);
    const start = async () => {
      const sim = await simulation();
      flatChunks(sim.physics, 3);
      const t = new Trial(sim, bike, ride);
      t.run(1.5);
      return t;
    };
    it(`${name} stands still and upright`, async () => {
      const t = await start(), from = t.now.pose.p;
      t.run(3, {}, (r) => { expect(Math.abs(r.roll)).toBeLessThan(rad(1)); });
      expect(Math.abs(t.now.pose.p[1])).toBeLessThan(0.05);
      expect(Math.hypot(t.now.pose.p[0] - from[0], t.now.pose.p[2] - from[2])).toBeLessThan(0.05);
      expect(t.impacts.length).toBe(0);
    }, SLOW);
    it(`${name} pulls away straight, boost and all, then brakes to a stop`, async () => {
      const t = await start(), x = t.now.pose.p[0];
      const upright = (r: typeof t.now) => {
        expect(Math.abs(r.roll)).toBeLessThan(rad(3));
        expect(Math.abs(r.pitch)).toBeLessThan(rad(9));
        expect(Math.abs(r.pose.p[1])).toBeLessThan(0.25);
      };
      expect(t.run(12, { throttle: 1, boost: true }, (r) => { upright(r); return r.v >= cruise; })).toBeLessThan(12);
      const v = t.now.v, s = t.run(6, { brake: 1 }, (r) => { upright(r); return r.v < 0.1; });
      expect(v / s).toBeGreaterThan(feel.brake * 0.75);
      expect(v / s).toBeLessThan(feel.brake * 1.3);
      t.run(1, { brake: 1 });
      expect(Math.abs(t.now.v)).toBeLessThan(0.05);
      expect(Math.abs(t.now.pose.p[0] - x)).toBeLessThan(0.3);
    }, SLOW);
    it(`${name} holds its own lean limit at full lock, both ways`, async () => {
      for (const side of [1, -1]) {
        const t = await start();
        t.run(12, { throttle: 1 }, (r) => r.v >= cruise);
        let turn = 0, v = 0, n = 0;
        t.run(4, { steer: side, throttle: 0.4 }, (r, s) => {
          // it gives a little as it tips in, then the lean is all in the drawing
          expect(Math.abs(r.roll)).toBeLessThan(rad(s > 2 ? 2 : 8));
          if (s > 2) { turn += r.turn; v += r.v; n++; }
        });
        const g = Math.abs((v / n) * (turn / n)) / G;
        expect(Math.sign(turn)).toBe(side);
        // a hover bike has no tyres to hold: how hard it comes round is the physics' own
        if (ride.hover) expect(g).toBeGreaterThan(0.3);
        else {
          expect(g).toBeGreaterThan(Math.tan(Math.min(feel.maxLean, 0.8)) * 0.6);
          expect(g).toBeLessThan(Math.tan(feel.maxLean) * 1.15);
        }
      }
    }, SLOW);
  }
});

describe('a whole ride on the real physics', () => {
  let back = () => {};
  beforeEach(() => { back = plain('asphalt'); });
  afterEach(() => back());
  const IDLE: RideIntent = { throttle: 0, brake: 0, steer: 0, pull: 0, boost: false, hop: false, hopHeld: 0, variant: false, recover: false, look: [0, 0], lookBack: false, away: false };

  /** the session, the bike as it is drawn, and a fox whose animations end at once */
  async function outing(id: string, lay = ({ physics }: Simulation) => flatChunks(physics, 4)) {
    const sim = await simulation(), bike = bikes.find((b) => b.bike.id === id)!.bike, model = new BikeModel(bike), glb = new THREE.Group();
    lay(sim);
    for (const w of [bike.rig.wheels.front, bike.rig.wheels.rear]) {
      if (!w) continue;
      const hub = new THREE.Object3D();
      hub.name = w.node;
      hub.position.set(...w.center);
      glb.add(hub);
    }
    model.add('base', glb);
    const fox = { p: [0, 0, 0] as Vec3, yaw: 0 };
    const actor: Actor = {
      mount: async () => {}, dismount: async () => {}, getUp: async () => {}, bail() {}, fall() {}, walk() {}, knockdown() {}, update() {},
      place(p, q) { fox.p = p; fox.yaw = yawOf(q); }, where: () => fox,
      // it gets off on the left
      ride() { const { p, q } = s.vehicle.pose(); fox.yaw = yawOf(q); fox.p = add(p, leftOf(fox.yaw), 0.7); },
    };
    const { ground, land, surfaces } = redtail();
    const s: RideSession = new RideSession({ bike, physics: sim.physics, world: { height: () => 0, ground, land, surfaces }, view: model, actor, at: { p: [100.3, 0.05, 37.7], q: yawQuat(0) } });
    /** the same hands until `ok`, or for that long; whether it came to that */
    const run = async (seconds: number, i: Partial<RideIntent> = {}, ok?: () => boolean) => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        sim.tick();
        s.update({ ...IDLE, ...i }, 1 / 60);
        await null;
        if (ok?.()) return true;
      }
      return !ok;
    };
    const mount = async () => { await run(0.5); await run(1 / 60, { hop: true }); return run(8, {}, () => s.rider.mode === 'riding'); };
    /** how far each tyre is over what is under it: none is, but the one a wheelie or a stoppie holds up */
    const tyres = () => {
      model.chassis.updateMatrixWorld(true);
      return [bike.rig.wheels.front!, bike.rig.wheels.rear!].map((w) => {
        const { x, y, z } = glb.getObjectByName(w.node)!.getWorldPosition(new THREE.Vector3());
        return y - w.radius - s.ground.height(x, y - w.radius, z);
      });
    };
    return { sim, s, run, mount, tyres, model };
  }

  it.each(['dirt_bike', 'scrambler', 'hog'])('the tyres of the %s stay on the road, pulling away on the boost and braking hard', async (id) => {
    const g = await outing(id);
    expect(await g.mount()).toBe(true);
    let low = Infinity, high = -Infinity;
    const look = () => { const t = g.tyres(); low = Math.min(low, ...t); high = Math.max(high, Math.min(...t)); return false; };
    await g.run(3, { throttle: 1, boost: true }, look);
    expect(g.s.vehicle.state().speed).toBeGreaterThan(5);
    await g.run(3, { brake: 1 }, look);
    expect(low).toBeGreaterThan(-0.01);
    expect(high).toBeLessThan(0.03);
  }, SLOW);

  it.each(['dirt_bike', 'ninja', 'hog'])('the tyres of the %s stay out of the road as it lands from a metre up', async (id) => {
    const g = await outing(id);
    expect(await g.mount()).toBe(true);
    await g.run(2, { throttle: 1 });
    const { p, q } = g.s.vehicle.pose(), v = g.s.vehicle.state().speed;
    g.s.vehicle.teleport({ p: [p[0], p[1] + 1, p[2]], q }, [0, 0, v]);
    let low = Infinity, flew = false, pressed = 0;
    await g.run(2, {}, () => {
      const wheels = g.s.vehicle.wheels();
      low = Math.min(low, ...g.tyres());
      flew ||= wheels.every((w) => !w.contact);
      pressed = Math.max(pressed, ...wheels.map((w) => w.press));
      return false;
    });
    expect(flew).toBe(true);
    expect(pressed).toBeGreaterThan(g.s.spec.suspension.travel * 0.2);
    expect(low).toBeGreaterThan(-0.01);
    expect(g.s.rider.mode).toBe('riding');
  }, SLOW);

  it('a bike rides from the land onto a pier and along it, level, dry and on its planks, and its fox walks on along it', async () => {
    const road = redtail().roads[0], sea = { id: 'sea', level: 0 }, bed = (z: number) => (z > 60 ? -4 : 0);
    const undo = instead((_, z) => (z > 60 ? { y: bed(z), surface: 'water', road: null, water: sea } : { y: 0, surface: 'asphalt', road, water: null }));
    try {
      const pier = 0.1, lay = ({ physics }: Simulation) => {
        for (let ix = -2; ix < 2; ix++) for (let iz = -2; iz < 2; iz++) {
          const heights = new Float32Array(65 * 65);
          for (let j = 0; j < 65; j++) heights.fill(bed(iz * TILE + (j * TILE) / 64), j * 65, j * 65 + 65);
          physics.addChunk(chunkKey(ix, iz), ix * TILE, iz * TILE, TILE, 64, heights);
        }
        physics.addDeck('pier', new Float32Array([95, pier, 52, 106, pier, 52, 106, pier, 400, 95, pier, 400]), new Uint32Array([0, 2, 1, 0, 3, 2]), 'planks');
      };
      const g = await outing('scrambler', lay), z = () => g.s.where()[2];
      // on foot first
      expect(await g.run(12, { throttle: 1, boost: true }, () => z() > 75)).toBe(true);
      expect(g.s.feet!.p[1]).toBeCloseTo(pier, 1);
      await g.run(1 / 60, { recover: true });
      await g.run(0.6);
      expect(z()).toBeLessThan(40);
      expect(await g.mount()).toBe(true);
      expect(await g.run(15, { throttle: 0.6 }, () => z() > 70)).toBe(true);
      for (let n = 0; n < 3; n++) {
        await g.run(0.5, { throttle: 0.4 });
        const { p, q } = g.s.vehicle.pose();
        expect(Math.abs(p[1] - pier)).toBeLessThan(0.05);
        expect(Math.abs(rotate(q, [0, 0, 1])[1])).toBeLessThan(0.03);
        expect(g.s.vehicle.wheels().map((w) => w.surface)).toEqual(['planks', 'planks']);
        expect(Math.min(...g.tyres())).toBeGreaterThan(-0.01);
      }
      expect(g.s.rider.mode).toBe('riding');
      await g.run(1 / 60, { hop: true });
      expect(await g.run(8, {}, () => g.s.rider.mode === 'foot')).toBe(true);
      const from = z();
      await g.run(2, { throttle: 1 });
      expect(z() - from).toBeGreaterThan(2);
      expect(g.s.feet!.p[1]).toBeCloseTo(pier, 1);
    } finally { undo(); }
  }, SLOW);

  it('a wall throws the fox off; it gets up, and back on the road it stands by its bike', async () => {
    const g = await outing('scrambler');
    expect(await g.mount()).toBe(true);
    await g.run(2.5, { throttle: 1 });
    const { p, q } = g.s.vehicle.pose(), n = ahead(yawOf(q));
    g.sim.physics.addStatic({ kind: 'box', half: [6, 3, 0.5] }, { p: add(add(p, n, 12), [0, 3, 0]), q: yawQuat(yawOf(q)) });
    expect(await g.run(4, { throttle: 1 }, () => g.s.rider.mode === 'thrown')).toBe(true);
    expect(await g.run(20, {}, () => g.s.rider.mode === 'foot')).toBe(true);
    expect(Math.abs(g.s.where()[1])).toBeLessThan(0.3);
    await g.run(1 / 60, { recover: true });
    await g.run(1);
    expect(g.s.rider.mode).toBe('foot');
    expect(length(sub(g.s.where(), g.s.vehicle.pose().p))).toBeLessThan(3);
  }, SLOW);

  it('the Champ swaps its traits at speed and rides on', async () => {
    const g = await outing('champ');
    expect(await g.mount()).toBe(true);
    await g.run(4, { throttle: 1 });
    const v = g.s.vehicle.state().speed;
    await g.run(1 / 60, { throttle: 1, variant: true });
    await g.run(0.5, { throttle: 1 });
    expect(g.s.variant).toBe('traited');
    expect(g.s.rider.mode).toBe('riding');
    expect(g.s.vehicle.state().speed).toBeGreaterThan(v * 0.8);
  }, SLOW);
});
