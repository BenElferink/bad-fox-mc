import { describe, expect, it } from 'bun:test';
import * as THREE from 'three';
import { FoxAnimator } from './animator';
import { RideController, type BikeRig } from './ride';
import { createLiveLibrary } from './live';
import { foxFromRig } from './headless';
import { syntheticRig } from './fixtures/rig';

// A bike sized for the synthetic fox (pelvis 1 m up): the ride must seat it and pin hands and feet within 1 cm while
// the bars turn. tools/anim's check runs the same on the 11 real bikes and both real rigs.
const BIKE: BikeRig = { anchors: { seat: [0, 0.72, -0.25], grip: [0.26, 1.0, 0.22], peg: [0.17, 0.32, -0.02] }, steer: { node: 'steer', pivot: [0, 0.95, 0.3] }, groundOffset: 0, width: 0.55 };
const tick = () => new Promise((r) => setImmediate(r));

async function rider(cls: string) {
  const { fox } = foxFromRig(syntheticRig('M'));
  const lib = createLiveLibrary();
  lib.attach(fox);
  const anim = new FoxAnimator(fox, lib);
  const scene = new THREE.Scene(), bike = new THREE.Group(), steer = new THREE.Group();
  steer.name = 'steer';
  steer.position.set(0, 0.95, 0.3);
  bike.add(steer);
  scene.add(bike, fox);
  const ride = new RideController(anim, bike, BIKE, cls);
  const run = async (n: number, f?: (i: number) => void) => { for (let i = 0; i < n; i++) { f?.(i); anim.update(1 / 30); await tick(); } };
  return { anim, ride, steer, run };
}

describe('riding', () => {
  it('hops on, holds the grips and pegs while steering, hops off', async () => {
    const { ride, steer, run } = await rider('cruiser');
    void ride.mount();
    await run(90, () => {});
    expect(ride.state).toBe('riding');
    let hands = 0, feet = 0;
    for (const s of [0, 0.3, -0.3]) {
      await run(20, () => { steer.rotation.y = s; ride.set({ steer: s }); });
      hands = Math.max(hands, ride.miss.hands);
      feet = Math.max(feet, ride.miss.feet);
    }
    expect(hands).toBeLessThan(0.01);
    expect(feet).toBeLessThan(0.01);
    void ride.dismount();
    await run(80);
    expect(ride.state).toBe('off');
  });

  it('pedals a bicycle: feet stay on the moving pedals', async () => {
    const { ride, run } = await rider('bicycle');
    void ride.mount();
    await run(90);
    let feet = 0;
    await run(40, () => { ride.set({ speed: 6 }); feet = Math.max(feet, ride.miss.feet); });
    expect(feet).toBeLessThan(0.01);
  });

  it('a bail throws the fox off the bike', async () => {
    const { anim, ride, run } = await rider('sport');
    void ride.mount();
    await run(90);
    ride.bail();
    await run(5);
    expect(ride.state).toBe('bailed');
    expect(anim.fox.parent).not.toBeNull();
  });
});
