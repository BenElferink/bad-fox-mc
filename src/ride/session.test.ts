import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import manifestJson from '../../data/traits/manifest.json';
import surfacesJson from '../../data/surfaces.json';
import { Solids } from '../engine/physics/floor';
import type { BodySpec, Impact, Pose, Vec3, VehicleInput, VehicleSpec, WalkerSpec, WalkInput } from '../engine/physics/protocol';
import { guestBikes, type BikeEntry } from './bikes';
import type { Body } from './feel';
import type { RideIntent } from './input';
import { clamp, rad, rotate, yawQuat } from './math';
import { RideSession, type Actor, type BikeView, type RideOptions } from './session';
import type { Road } from './under';
import { BikeModel } from './view';

const bikes = guestBikes(manifestJson as unknown as { bikes: Record<string, BikeEntry> });
const DT = 1 / 60;
const IDLE: RideIntent = { throttle: 0, brake: 0, steer: 0, pull: 0, boost: false, hop: false, hopHeld: 0, variant: false, recover: false, look: [0, 0], lookBack: false, away: false };

/** a flat plain with a lake past x = 100, physics that only roll forward, and a fox whose animations end at once */
function setup(id = 'hog', lag = 2, solid?: (x: number, z: number) => number) {
  const listeners = new Set<(i: Impact) => void>();
  // like the worker's, everything about a vehicle is seen `lag` frames late, and a new one not at all until then
  const vehicles: { id: number; spec: VehicleSpec; p: Vec3; speed: number; input: VehicleInput; removed: boolean; past: { p: Vec3; speed: number }[] }[] = [];
  const bodies: { id: number; spec: BodySpec; p: Vec3; rest: boolean; removed: boolean }[] = [];
  const walkers: { id: number; spec: WalkerSpec; p: Vec3; input: WalkInput; removed: boolean; past: Vec3[] }[] = [];
  const log: string[] = [];
  let ids = 0;
  const solids = new Solids();
  if (solid) solids.land = solid;
  /** how far a wheel's spring is pressed by the solid ground, the bike being level */
  const press = ({ suspension: { travel } }: VehicleSpec, [x, y, z]: Vec3, hub: number) => (solid ? clamp(solid(x, z + hub) - y, -travel / 2, travel / 2) : 0);
  const physics = {
    solids,
    addVehicle(spec: VehicleSpec, at: Pose) {
      const v = { id: ++ids, spec, p: [...at.p] as Vec3, speed: 0, input: { throttle: 0, brake: 0, steer: 0 } as VehicleInput, removed: false, past: [] as { p: Vec3; speed: number }[] };
      const behind = lag, seen = () => v.past[v.past.length - 1 - behind];
      vehicles.push(v);
      return {
        id: v.id,
        input(i: VehicleInput) { v.input = i; },
        pose: (): Pose => ({ p: seen()?.p ?? at.p, q: yawQuat(0) }),
        state: () => ({ speed: seen()?.speed ?? 0, steer: 0, lean: 0, airborne: false, rough: 0 }),
        wheels: () => (seen() ? spec.wheels.map((w) => ({ contact: true, slip: 0, surface: 'asphalt', press: press(spec, seen().p, w.center[2]) })) : []),
        teleport(to: Pose, velocity?: Vec3) { v.p = [...to.p]; if (velocity) v.speed = velocity[2]; },
      };
    },
    addBody(spec: BodySpec) {
      const b = { id: ++ids, spec, p: [...spec.at.p] as Vec3, rest: false, removed: false };
      bodies.push(b);
      return { id: b.id, pose: (): Pose => ({ p: b.p, q: spec.at.q }), atRest: () => b.rest };
    },
    addWalker(spec: WalkerSpec) {
      const w = { id: ++ids, spec, p: [...spec.at] as Vec3, input: { vx: 0, vz: 0 } as WalkInput, removed: false, past: [] as Vec3[] };
      walkers.push(w);
      return {
        id: w.id, move(i: WalkInput) { w.input = i; }, pose: (): Pose => ({ p: w.past[w.past.length - 1 - lag] ?? spec.at, q: [0, 0, 0, 1] }),
        grounded: () => true, teleport(p: Vec3) { w.p = [...p]; },
      };
    },
    remove(n: number) { for (const x of [...vehicles, ...bodies, ...walkers]) if (x.id === n) x.removed = true; },
    probe: async () => ({ id: 0, hit: false, t: 1 }),
    on(_: 'impact', fn: (i: Impact) => void) { listeners.add(fn); return () => void listeners.delete(fn); },
  };
  const fox = { p: [0, 0, 0] as Vec3, q: yawQuat(0) };
  /** what the view said of the road each frame, and what the rider was given */
  const said: Road[] = [], roads: Road[] = [];
  const actor: Actor = {
    mount: async () => { log.push('mount'); }, dismount: async () => { log.push('dismount'); },
    ride(_, road) { roads.push(road); }, bail() { log.push('bail'); }, fall() { log.push('fall'); }, place(p, q) { fox.p = p; fox.q = q; }, where: () => ({ p: fox.p, yaw: 0 }), walk() {},
    knockdown(f) { log.push(`down ${f}`); }, getUp: async (f) => { log.push(`up ${f}`); }, update() {},
  };
  const shown: { p: Vec3; q: Pose['q']; fallen: number; body: Body }[] = [];
  const view: BikeView = { show: (pose, body, _b, _r, fallen) => { shown.push({ p: pose.p, q: pose.q, fallen, body }); said.push({ up: [0, 1, 0], off: said.length }); return said[said.length - 1]; }, use: (v) => { log.push(`use ${v}`); } };
  const ground = (x: number) => ({ y: 0, surface: 'asphalt', road: null, water: x > 100 ? { id: 'lake', level: 2 } : null });
  const world = { height: () => 0, ground, land: ground, surfaces: surfacesJson } as unknown as RideOptions['world'];
  const s = new RideSession({ bike: bikes.find((b) => b.id === id)!, physics, world, view, actor, at: { p: [0, 0, 0], q: yawQuat(0) } });
  const bike = () => vehicles[vehicles.length - 1];
  const step = async (i: Partial<RideIntent> = {}, seconds = DT) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      const v = bike();
      v.speed = Math.max(0, v.speed + (v.input.throttle * 8 - v.input.brake * 9) * DT);
      v.p[2] += v.speed * DT;
      v.past.push({ p: [...v.p], speed: v.speed });
      for (const b of bodies) if (!b.removed) b.p = [b.p[0], Math.max(0.3, b.p[1] - 4 * DT), b.p[2]];
      for (const w of walkers) { w.p = [w.p[0] + w.input.vx * DT, w.p[1], w.p[2] + w.input.vz * DT]; w.past.push([...w.p]); }
      s.update({ ...IDLE, ...i }, DT);
      await Promise.resolve(); await Promise.resolve();
    }
  };
  const mount = async () => { await step({ hop: true }); await step({}, 2); };
  const crash = () => listeners.forEach((fn) => fn({ id: bike().id, impulse: bike().spec.mass * 14, normal: [0, 0, -1], point: [0, 0, 0], hit: { kind: 'static', id: 3 } }));
  const report = (i: Omit<Impact, 'point'>) => listeners.forEach((fn) => fn({ ...i, point: [0, 0, 0] }));
  /** the walkers still in the physics */
  const afoot = () => walkers.filter((w) => !w.removed);
  return { s, solids, actor, step, mount, crash, report, log, vehicles, bodies, afoot, bike, shown, fox, listeners, walkers, said, roads, /** how late the next new vehicle answers */ late(n: number) { lag = n; } };
}

describe('a ride, start to finish', () => {
  it('hops on, rides off, brakes to a stop and hops off', async () => {
    const g = setup();
    await g.mount();
    expect(g.s.rider.mode).toBe('riding');
    await g.step({ throttle: 1 }, 3);
    expect(g.bike().speed).toBeGreaterThan(8);
    await g.step({ hop: true });
    await g.step({}, 4);
    expect(g.s.rider.mode).toBe('foot');
    expect(g.log).toEqual(['use base', 'mount', 'dismount']);
  });
  it('a parked bike holds its brake and gives no throttle, whatever you press', async () => {
    const g = setup();
    await g.step({ brake: 1, throttle: 1 }, 0.2);
    expect(g.bike().input).toEqual({ throttle: 0, brake: 1, steer: 0 });
  });
  it('a crash throws the fox with the speed from before the hit, drops the bike, and both get up again', async () => {
    const g = setup();
    await g.mount();
    await g.step({ throttle: 1 }, 3);
    const { speed } = g.bike();
    // the wall has already stopped it when the impact arrives, and it has been seen to stand still
    g.bike().speed = 0;
    await g.step({}, 0.1);
    g.crash();
    await g.step();
    expect(g.s.rider.mode).toBe('thrown');
    expect(g.bodies[0].spec.velocity[2]).toBeGreaterThan(Math.min(15, speed * 0.75) * 0.9);
    expect(g.bodies[0].spec.ignore).toEqual([g.bike().id]); // it starts inside its own bike
    await g.step({}, 1.5);
    expect(g.s.rider.mode).toBe('down');
    expect(Math.abs(g.shown[g.shown.length - 1].fallen)).toBeGreaterThan(1.2);
    g.bodies[0].rest = true;
    await g.step({}, 0.3);
    expect(g.s.rider.mode).toBe('foot');
    expect(g.bodies[0].removed).toBe(true);
    expect(g.log.slice(-3)).toEqual(['bail', 'down back', 'up back']);
  });
  it('lies the way its body does when it has no clip for lying down', async () => {
    const g = setup(), flat = [Math.SQRT1_2, 0, 0, Math.SQRT1_2] as Pose['q'];
    g.actor.limp = true;
    await g.mount();
    await g.step({ throttle: 1 }, 1);
    g.crash();
    await g.step();
    g.bodies[0].spec.at.q = flat;
    await g.step({}, 1.5);
    expect(g.s.rider.mode).toBe('down');
    expect(g.fox.q).toEqual(flat);
  });
  it('stands a dropped bike up again when the fox comes back to it', async () => {
    const g = setup();
    await g.mount();
    await g.step({ throttle: 1 }, 1);
    g.crash();
    await g.step({}, 1.2);
    g.bodies[0].rest = true;
    g.bodies[0].p = [1.2, 0.3, g.bike().p[2]];
    await g.step({}, 0.5);
    await g.step({ hop: true });
    await g.step({}, 2.5);
    expect(g.s.rider.mode).toBe('riding');
    expect(g.shown[g.shown.length - 1].fallen).toBe(0);
  });
  it('comes back to firm ground after riding into the lake, still on the bike', async () => {
    const g = setup();
    await g.mount();
    await g.step({ throttle: 1 }, 2);
    g.bike().p = [150, 0, 0];
    await g.step({}, 0.1);
    expect(g.s.rider.mode).toBe('riding');
    expect(g.bike().p[0]).toBe(0);
  });
  it('rides a pier over the lake, and only off it has to come back', async () => {
    const g = setup(), pier = (to: Solids) => to.addDeck('pier', new Float32Array([120, 3, -50, 180, 3, -50, 180, 3, 500, 120, 3, 500]), new Uint32Array([0, 2, 1, 0, 3, 2]), 'planks');
    pier(g.solids);
    await g.mount();
    g.bike().p = [150, 3, 0];
    await g.step({ throttle: 1 }, 2);
    expect(g.s.rider.mode).toBe('riding');
    expect(g.bike().p[0]).toBe(150);
    expect({ ...g.s.ground.at(...g.bike().p) }).toEqual({ y: 3, surface: 'planks', water: null });
    // what it remembers as firm is on the pier too
    await g.step({ recover: true });
    await g.step({}, 0.7);
    expect(g.bike().p.slice(0, 2)).toEqual([150, 3]);
    // in the water beside it, it comes back to the pier
    g.bike().p = [190, 0, 0];
    await g.step({}, 0.1);
    expect(g.bike().p.slice(0, 2)).toEqual([150, 3]);
    // walking, the fox stops at the lake's edge but not on the pier over it
    for (const deck of [true, false]) {
      const h = setup();
      h.actor.where = () => ({ p: [150, 3, 0], yaw: 0 });
      if (deck) pier(h.solids);
      await h.mount();
      await h.step({ hop: true });
      await h.step({}, 0.1);
      const from = h.afoot()[0].p[2];
      await h.step({ throttle: 1 }, 1);
      expect(Math.abs(h.afoot()[0].p[2] - from) > 0.8).toBe(deck);
    }
  });
  it('at the edge of a pier the fox gets off on the side that is there, and on again from where it can', async () => {
    const g = setup();
    // its left is over the water
    g.solids.addDeck('pier', new Float32Array([120, 3, -50, 150.3, 3, -50, 150.3, 3, 500, 120, 3, 500]), new Uint32Array([0, 2, 1, 0, 3, 2]), 'planks');
    await g.mount();
    g.bike().p = [150, 3, 0];
    await g.step({}, 0.2);
    g.fox.p = [150.7, 3, 0];
    await g.step({ hop: true });
    await g.step({}, 0.5);
    expect(g.s.rider.mode).toBe('foot');
    expect(g.afoot()[0].p[0]).toBeCloseTo(149.3, 1);
    await g.step({ hop: true });
    for (let t = 0; t < 8 && g.s.rider.mode !== 'riding'; t += DT) {
      await g.step();
      for (const w of g.afoot()) expect(w.p[0]).toBeLessThan(150.3);
    }
    expect(g.s.rider.mode).toBe('riding');
  });
  it('goes back to before it got stuck, not to where it stands against a wall', async () => {
    const g = setup();
    await g.mount();
    await g.step({ throttle: 1 }, 2);
    const wall = g.bike().p[2];
    g.bike().speed = 0;
    await g.step({ brake: 1 }, 3);
    expect(g.bike().p[2]).toBeCloseTo(wall, 1);
    // rocking it to and fro does not make the wall a good spot
    for (let n = 0; n < 4; n++) {
      g.bike().speed = 1.5;
      await g.step({}, 0.2);
      g.bike().speed = 0;
      await g.step({}, 0.5);
    }
    await g.step({ recover: true });
    await g.step({}, 0.3);
    expect(g.s.rider.mode).toBe('riding');
    expect(g.bike().p[2]).toBeLessThan(wall - 3);
  });
  it('rolls on behind a menu, without the brakes, even on its way to a stop', async () => {
    const g = setup();
    await g.mount();
    await g.step({ throttle: 1 }, 2);
    await g.step({ hop: true });
    await g.step({}, 0.2);
    expect(g.s.rider.mode).toBe('stopping');
    expect(g.bike().input.brake).toBeGreaterThan(0.8);
    for (let n = 0; n < 60; n++) {
      await g.step({ away: true });
      expect(g.bike().input.brake).toBeLessThan(0.55);
    }
    expect(g.s.rider.mode).toBe('riding');
    expect(g.bike().speed).toBeGreaterThan(3);
  });
  it('gets off on a deck built over the land, not on the land under it', async () => {
    const g = setup();
    await g.mount();
    g.fox.p = [1, 3, 0];
    await g.step({ hop: true });
    await g.step({}, 0.1);
    expect(g.afoot()[0].spec.at[1]).toBeGreaterThanOrEqual(3);
  });
  it('gets off on the solid ground, not on the land under it', async () => {
    const g = setup('hog', 2, () => 1.3);
    await g.mount();
    await g.step({ hop: true });
    await g.step({}, 0.1);
    expect(g.afoot()[0].spec.at[1]).toBeGreaterThan(1.3);
    expect(g.s.where()[1]).toBeGreaterThanOrEqual(1.3);
    // on a crest the solid ground is under the land's own height
    const crest = setup('hog', 2, () => -0.5);
    await crest.mount();
    crest.fox.p = [1, -0.5, 0];
    await crest.step({ hop: true });
    await crest.step({}, 0.1);
    expect(crest.afoot()[0].spec.at[1]).toBeLessThan(-0.3);
  });
  it('finds its bike where it left it, though the ground under it was gone for a while', async () => {
    const g = setup();
    await g.step({}, 0.2);
    for (let y = 0; y > -5; y -= 0.15) { g.bike().p[1] = y; await g.step(); } // it drops through
    await g.step({}, 1.5); // the drop above undid the first time it was put back: that counts as no answer
    expect(g.bike().p[1]).toBeCloseTo(0, 1);
    await g.mount();
    expect(g.s.rider.mode).toBe('riding');
  });
  it('keeps a bike left on a bridge up there while the fox is far away', async () => {
    const g = setup();
    g.bike().p[1] = 6; // a deck over the land at 0
    await g.step({}, 0.5);
    g.afoot()[0].p = [0, 0, -300];
    await g.step({}, 0.2);
    for (let n = 0; n < 5; n++) {
      for (let y = 6; y > 5.2; y -= 0.05) { g.bike().p[1] = y; await g.step(); }
      await g.step({}, 0.6);
      expect(g.bike().p[1]).toBeCloseTo(6, 2);
    }
  });
  it('has its own body on foot, none on the bike, and one again when it gets off', async () => {
    const g = setup();
    expect(g.afoot().length).toBe(1);
    await g.step({ throttle: 1 }, 1);
    expect(Math.hypot(g.fox.p[0], g.fox.p[2])).toBeGreaterThan(1);
    const h = setup();
    await h.mount();
    expect(h.afoot().length).toBe(0);
    await h.step({ hop: true });
    await h.step({}, 0.5);
    expect(h.s.rider.mode).toBe('foot');
    expect(h.afoot().length).toBe(1);
  });
  it('rides on over a fox on foot, a little slower', async () => {
    const g = setup();
    await g.mount();
    await g.step({ throttle: 1 }, 3);
    const { speed } = g.bike();
    g.bike().speed = 0; // the physics stops it dead, as a post would
    g.report({ id: g.bike().id, impulse: g.bike().spec.mass * speed, normal: [0, 0, -1], hit: { kind: 'walker', id: 99 } });
    await g.step({ throttle: 1 });
    expect(g.s.rider.mode).toBe('riding');
    expect(g.bike().speed).toBeGreaterThan(speed * 0.7);
    expect(g.bike().speed).toBeLessThan(speed);
  });
  it('is knocked down by a bike that hits it on foot, and its own bike stays up', async () => {
    const g = setup();
    await g.step({}, 0.2);
    g.report({ id: 77, impulse: 3000, normal: [-1, 0, 0], hit: { kind: 'walker', id: g.afoot()[0].id } });
    await g.step();
    expect(g.s.rider.mode).toBe('thrown');
    expect(g.log).toContain('fall');
    expect(g.bodies[0].spec.velocity[0]).toBeGreaterThan(3);
    expect(g.bodies[0].spec.ignore).toEqual([77]);
    expect(g.afoot().length).toBe(0);
    await g.step({}, 1.5);
    g.bodies[0].rest = true;
    await g.step({}, 0.3);
    expect(g.s.rider.mode).toBe('foot');
    expect(g.afoot().length).toBe(1);
    expect(g.shown.every((x) => x.fallen === 0)).toBe(true);
  });
  it('can lean on its own parked bike', async () => {
    const g = setup();
    g.report({ id: g.bike().id, impulse: 3000, normal: [-1, 0, 0], hit: { kind: 'walker', id: g.afoot()[0].id } });
    await g.step();
    expect(g.s.rider.mode).toBe('foot');
  });
  it('stops listening and clears up when it ends', () => {
    const g = setup();
    g.s.dispose();
    expect(g.afoot().length).toBe(0);
    expect(g.listeners.size).toBe(0);
    expect(g.vehicles[0].removed).toBe(true);
  });
  it('clears up in the air and in the middle of a hop too, and a hop that ends later changes nothing', async () => {
    const g = setup();
    await g.mount();
    await g.step({ throttle: 1 }, 2);
    g.crash();
    await g.step();
    expect(g.s.rider.mode).toBe('thrown');
    g.s.dispose();
    expect(g.bodies.every((b) => b.removed) && g.vehicles.every((v) => v.removed)).toBe(true);
    const h = setup();
    let end = () => {};
    h.actor.mount = () => new Promise((done) => { end = done; });
    await h.mount();
    expect(h.s.rider.mode).toBe('mounting');
    h.s.dispose();
    end();
    await Promise.resolve();
    expect(h.s.rider.mode).toBe('mounting');
    expect(h.afoot().length + h.listeners.size).toBe(0);
  });
  it('gives the rider the road the bike is shown on, every frame it rides', async () => {
    const g = setup();
    await g.mount();
    const from = g.said.length, had = g.roads.length;
    await g.step({ throttle: 1 }, 0.5);
    expect(g.said.length - from).toBeGreaterThan(20);
    expect(g.roads.slice(had)).toEqual(g.said.slice(from));
  });
  it('a hidden page lets go of the throttle and brakes, and what hit the bike meanwhile throws nobody', async () => {
    const g = setup();
    await g.mount();
    await g.step({ throttle: 1 }, 2);
    g.s.hide();
    expect(g.bike().input).toEqual({ throttle: 0, brake: 1, steer: 0 });
    g.crash();
    g.bike().p[2] += 40;
    g.bike().speed = 0;
    for (let n = 0; n < 4; n++) g.bike().past.push({ p: [...g.bike().p], speed: 0 });
    g.s.update({ ...IDLE, throttle: 1 }, 0.1, 30);
    await g.step({ throttle: 1 }, 0.2);
    expect(g.s.rider.mode).toBe('riding');
    expect(g.bike().input.throttle).toBeGreaterThan(0);
    const h = setup();
    await h.step({ throttle: 1 }, 0.5);
    expect(Math.hypot(h.walkers[0].input.vx, h.walkers[0].input.vz)).toBeGreaterThan(0.5);
    h.s.hide();
    expect(h.walkers[0].input).toMatchObject({ vx: 0, vz: 0 });
  });
  it('a hitch does not make the bike faster than it is', async () => {
    const g = setup('champ');
    await g.mount();
    await g.step({ throttle: 1 }, 2);
    const v = g.bike();
    // a quarter of a second in one frame, which the page caps at a tenth
    for (let n = 0; n < 15; n++) { v.p[2] += v.speed * DT; v.past.push({ p: [...v.p], speed: v.speed }); }
    g.s.update(IDLE, 0.1, 0.25);
    const { speed } = v;
    await g.step({ variant: true });
    expect(g.bike().speed).toBeLessThan(speed * 1.15);
  });
  it('shows the bike on the slope under its wheels, upright against the world, whatever its springs do', async () => {
    const side = rad(10), up = rad(2);
    // it faces +Z, its left is +X: the left side is up, and so is the road ahead
    const g = setup('ninja', 0, (x, z) => x * Math.tan(side) + z * Math.tan(up));
    await g.step({}, 0.5);
    const { q, body, p } = g.shown[g.shown.length - 1], l = rotate(q, [1, 0, 0]), f = rotate(q, [0, 0, 1]);
    expect(l[1] / Math.hypot(l[0], l[2])).toBeGreaterThan(0.1);
    // both lie in the slope
    for (const d of [l, f]) expect(d[1]).toBeCloseTo(d[0] * Math.tan(side) + d[2] * Math.tan(up), 4);
    expect(Math.abs(p[1])).toBeLessThan(0.05);
    // its body stays level, where the physics has it
    expect(body.pitch).toBeCloseTo(-up, 3);
    expect(Math.abs(body.heave)).toBeLessThan(0.005);
    // leaning back by as much, it stands upright across the slope
    const c = Math.cos(body.lean), s = Math.sin(body.lean), left = rotate(q, [c, -s, 0]);
    expect(left[1]).toBeCloseTo(0, 3);
  });
});

describe('the Champ toggle', () => {
  it('swaps mid-ride, keeping its place and its speed', async () => {
    const g = setup('champ');
    await g.mount();
    await g.step({ throttle: 1 }, 2);
    const { speed } = g.bike(), z = g.bike().p[2];
    await g.step({ variant: true });
    expect(g.s.variant).toBe('traited');
    expect(g.vehicles.length).toBe(2);
    expect(g.vehicles[0].removed).toBe(true);
    expect(g.bike().spec.engine.topSpeed).toBeCloseTo(65 / 3.6, 5);
    expect(Math.abs(g.bike().speed - speed)).toBeLessThan(0.5);
    expect(Math.abs(g.bike().p[2] - z)).toBeLessThan(0.5);
    expect(g.s.rider.mode).toBe('riding');
    await g.step({ variant: true });
    expect(g.s.variant).toBe('base');
  });
  // the ride plans for an answer two frames away; a faster or slower one must not show either
  it.each([0, 1, 2, 3, 5, 12])('does not stall or jump on screen when the physics answers %i frames late', async (lag) => {
    const g = setup('champ', Math.min(lag, 5));
    await g.mount();
    g.late(lag);
    await g.step({ throttle: 1 }, 2);
    const from = g.shown.length - 1, each = g.bike().speed * DT;
    await g.step({ variant: true, throttle: 1 });
    await g.step({ throttle: 1 }, 0.4);
    const z = g.shown.slice(from).map((x) => x.p[2]), moves = z.slice(1).map((v, n) => v - z[n]);
    for (const m of moves) {
      expect(m).toBeGreaterThan(0);
      expect(m).toBeLessThan(each * 2);
    }
    expect(Math.abs(g.shown[g.shown.length - 1].body.pitch)).toBeLessThan(0.1);
  });
  it('on foot, the fox may walk out through the new bike as it could through the old one', async () => {
    const g = setup('champ');
    g.fox.p = [0, 0, 0];
    await g.mount();
    g.fox.p = [0.1, 0, 0]; // gets off where the bike itself stands
    await g.step({ hop: true });
    await g.step({}, 0.2);
    expect(g.afoot()[0].spec.ignore).toEqual([g.vehicles[0].id]);
    await g.step({ variant: true });
    expect(g.afoot().length).toBe(1);
    expect(g.afoot()[0].spec.ignore).toEqual([g.vehicles[1].id]);
  });
  it('waits while the fox is in the air: it passes through this very bike', async () => {
    const g = setup('champ');
    await g.mount();
    await g.step({ throttle: 1 }, 2);
    g.crash();
    await g.step();
    expect(g.s.rider.mode).toBe('thrown');
    await g.step({ variant: true });
    expect(g.s.variant).toBe('base');
    expect(g.vehicles.length).toBe(1);
  });
  it('does nothing on a bike with nothing to toggle', async () => {
    const g = setup('ninja');
    await g.step({ variant: true });
    expect(g.vehicles.length).toBe(1);
  });
});

describe('the bike you see', () => {
  const rig = bikes.find((b) => b.id === 'dirt_bike')!.rig;
  const at: Pose = { p: [5, 2, -3], q: yawQuat(0.8) };
  const make = () => {
    const m = new BikeModel({ id: 'plain', rig }), scene = new THREE.Group();
    for (const [name, p] of [['steer', rig.steer!.pivot], ['wheel_front', rig.wheels.front!.center], ['wheel_rear', rig.wheels.rear!.center]] as const) {
      const o = new THREE.Object3D();
      o.name = name;
      o.position.set(...p);
      scene.add(o);
    }
    m.add('base', scene);
    return { m, scene };
  };
  const still: Body = { pitch: 0, lean: 0, yaw: 0, lift: 0, heave: 0 };
  const world = (o: THREE.Object3D) => { o.updateWorldMatrix(true, false); return o.getWorldPosition(new THREE.Vector3()); };
  /** a point in the bike's own space, in the physics pose's space */
  const seen = (m: BikeModel, p: Vec3) => {
    m.chassis.updateMatrixWorld(true);
    return m.chassis.localToWorld(new THREE.Vector3(...p)).sub(new THREE.Vector3(...at.p)).applyQuaternion(new THREE.Quaternion(...at.q).invert());
  };

  it('stands where the physics put it', () => {
    const { m } = make();
    m.show(at, still, 0, 0, 0);
    expect(m.chassis.position.toArray()).toEqual(at.p);
    expect(seen(m, [0, 1, 0]).y).toBeCloseTo(1, 6);
  });
  it('leans left for +, and falls to that side', () => {
    const { m } = make();
    m.show(at, { ...still, lean: 0.5 }, 0, 0, 0);
    expect(seen(m, [0, 1, 0]).x).toBeGreaterThan(0.4);
    m.show(at, still, 0, 0, 1.3);
    expect(seen(m, [0, 1, 0]).x).toBeGreaterThan(0.9);
  });
  it('a wheelie keeps the back tyre down and a stoppie the front one', () => {
    const { m } = make(), front = rig.wheels.front!.center, rear = rig.wheels.rear!.center;
    // the hub stays at its height, so the tyre round it stays on the road
    m.show(at, { ...still, lift: 0.5 }, 0, 0, 0);
    expect(seen(m, rear).y).toBeCloseTo(rear[1], 6);
    expect(seen(m, front).y).toBeGreaterThan(front[1] + 0.3);
    m.show(at, { ...still, lift: -0.2 }, 0, 0, 0);
    expect(seen(m, front).y).toBeCloseTo(front[1], 6);
    expect(seen(m, rear).y).toBeGreaterThan(rear[1] + 0.1);
  });
  it('in a left slide the back hangs out to the right', () => {
    const { m } = make();
    m.show(at, { ...still, yaw: 0.4 }, 0, 0, 0);
    expect(seen(m, [0, 0, rig.wheels.front!.center[2]]).x).toBeCloseTo(0, 6);
    expect(seen(m, [0, 0, rig.wheels.rear!.center[2]]).x).toBeLessThan(-0.2);
  });
  it('the wheels stay on the road while the body dives and drops', () => {
    const { m, scene } = make();
    m.show(at, { ...still, heave: -0.05, pitch: -0.08 }, 0, 0, 0);
    for (const w of ['wheel_front', 'wheel_rear'] as const) {
      const r = w === 'wheel_front' ? rig.wheels.front! : rig.wheels.rear!;
      expect(world(scene.getObjectByName(w)!).y - at.p[1]).toBeCloseTo(r.center[1], 1);
    }
  });
  it('the bars it gives the fox turn with the model, and survive a change of model', () => {
    const { m, scene } = make();
    m.show(at, still, 0.3, 0, 0);
    const bars = m.chassis.getObjectByName('steer')!;
    expect(bars).not.toBe(scene.getObjectByName('steer')!);
    expect(world(bars).distanceTo(world(scene.getObjectByName('steer')!))).toBeLessThan(1e-6);
    expect(bars.quaternion.angleTo(scene.getObjectByName('steer')!.quaternion)).toBeLessThan(1e-6);
  });
});
