import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import * as THREE from 'three';
import { gripFrame } from './ik';
import type { WeaponMeta } from './library';
import { RideController } from './ride';
import { placeSupport, splitGeometry, WeaponRig } from './weapons';
import { at, foxOn, RIGS } from './fixtures/foxes';

setDefaultTimeout(30_000); // every fox samples its clips anew

// A bat on the synthetic fox's back: one box skinned to Spine2, as the real back traits are.
const BAT: WeaponMeta = { class: 'bat', mesh: 'M_Bat', support: 0.12, blades: [{ hand: 'R', handle: [-0.1, 0.25, -0.15], tip: [0.15, -0.45, -0.15], edge: [0, 0, -1] }] };

async function armed(opts: { turned?: number } = {}) {
  const f = await foxOn();
  f.fox.rotation.y = opts.turned ?? 0;
  const geo = new THREE.BoxGeometry(0.05, 0.7, 0.05), n = geo.getAttribute('position').count;
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(4 * n), 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [1, 0, 0, 0]).flat(), 4));
  const back = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  back.name = 'M_Bat';
  f.fox.add(back);
  f.fox.updateMatrixWorld(true);
  back.bind(new THREE.Skeleton([f.anim.bones.Spine2]));
  const weapon = new WeaponRig(f.anim, BAT);
  f.anim.locomote(0);
  const inHand = () => f.anim.bones['R Hand'].children.some((o) => (o as THREE.Mesh).isMesh);
  const guarded = async () => { void weapon.draw(); await f.run(45); };
  return { ...f, back, weapon, inHand, guarded };
}
const settled = (p: Promise<unknown>) => { const w = { got: '' }; p.then(() => { w.got = 'resolved'; }, () => { w.got = 'rejected'; }); return w; };

describe('a weapon', () => {
  it('goes from the back to the hands and back', async () => {
    const r = await armed();
    const d = settled(r.weapon.draw());
    await r.run(45);
    expect(d.got).toBe('resolved');
    expect([r.weapon.drawn, r.inHand(), r.back.visible, r.anim.upper]).toEqual([true, true, false, 'bat_idle']);
    // the left palm on the shaft, `support` up from the right one
    const [{ handle, tip }] = r.weapon.tips();
    const spot = handle.clone().addScaledVector(tip.clone().sub(handle).normalize(), BAT.support!);
    expect(r.anim.bones['L Hand'].localToWorld(gripFrame(r.anim.bones, 'L', r.anim.rest).palm.clone()).distanceTo(spot)).toBeLessThan(0.02);
    const h = settled(r.weapon.holster());
    await r.run(45);
    expect(h.got).toBe('resolved');
    expect([r.weapon.drawn, r.inHand(), r.back.visible, r.anim.upper]).toEqual([false, false, true, null]);
  });
  it('reaches for it the same way whichever way the fox faces', async () => {
    const elbow = async (turned: number) => {
      const r = await armed({ turned });
      const grab = r.lib.meta('bat_draw').events!.find((e) => e.name === 'grab')!.t;
      void r.weapon.draw();
      for (let i = 0; i < 40 && (r.anim.upperTime('bat_draw') ?? 0) < grab - 1 / 30; i++) await r.run(1);
      return r.fox.worldToLocal(at(r.anim.bones['R Forearm']));
    };
    expect((await elbow(0)).distanceTo(await elbow(2.5))).toBeLessThan(1e-3);
  });
  it('a hit before the grab leaves it on the back', async () => {
    const r = await armed();
    const d = settled(r.weapon.draw());
    await r.run(3);
    void r.anim.play('hit_back');
    await r.run(40);
    expect(d.got).toBe('resolved');
    expect([r.weapon.drawn, r.inHand(), r.back.visible, r.anim.upper]).toEqual([false, false, true, null]);
  });
  it('after a hit the guard comes back', async () => {
    const r = await armed();
    await r.guarded();
    void r.anim.play('hit_back');
    await r.run(5);
    expect(r.anim.upper).toBeNull();
    await r.run(40);
    expect([r.weapon.drawn, r.inHand(), r.anim.upper]).toEqual([true, true, 'bat_idle']);
  });
  it('a holster cut off before the release keeps it in hand', async () => {
    const r = await armed();
    await r.guarded();
    const h = settled(r.weapon.holster());
    await r.run(2);
    void r.anim.play('hit_back');
    await r.run(40);
    expect(h.got).toBe('resolved');
    expect([r.weapon.drawn, r.inHand(), r.back.visible, r.anim.upper]).toEqual([true, true, false, 'bat_idle']);
  });
  it('an attack during the draw waits for it, and ends on guard', async () => {
    const r = await armed();
    void r.weapon.draw();
    await r.run(3);
    const a = settled(r.weapon.attack('light'));
    await r.run(90);
    expect(a.got).toBe('resolved');
    expect(r.heard.filter((e) => e.name === 'impact').length).toBe(1);
    expect(r.anim.upper).toBe('bat_idle');
  });
  for (const moving of [false, true]) it(`at the impact its points are where the frame shows them (${moving ? 'moving' : 'standing'})`, async () => {
    const r = await armed();
    await r.guarded();
    const told: THREE.Vector3[] = [];
    let shown = new THREE.Vector3();
    r.anim.on((e) => { if (e.name === 'impact') told.push(r.weapon.tips()[0].tip); });
    void r.weapon.attack('light', { moving });
    for (let i = 0; i < 60 && !told.length; i++) { await r.run(1); shown = r.weapon.tips()[0].tip; }
    expect(told.length).toBe(1);
    expect(told[0].distanceTo(shown)).toBeLessThan(1e-6);
  });
  it('goes onto the back when the fox gets on a bike, and stays there', async () => {
    const r = await armed();
    await r.guarded();
    const bike = new THREE.Group();
    r.scene.add(bike);
    const ride = new RideController(r.anim, bike, { anchors: { seat: [0, 0.72, -0.25], grip: [0.26, 1.0, 0.22], peg: [0.17, 0.32, -0.02] }, steer: null, groundOffset: 0, width: 0.55 }, 'cruiser');
    r.fox.position.copy(ride.standSpot());
    void ride.mount();
    await r.run(60);
    expect(ride.state).toBe('riding');
    expect([r.weapon.drawn, r.inHand(), r.back.visible]).toEqual([false, false, true]);
    void r.weapon.draw();
    await r.run(40);
    expect([r.weapon.drawn, r.anim.upper]).toEqual([false, null]);
    const palm = r.anim.bones['L Hand'].localToWorld(gripFrame(r.anim.bones, 'L', r.anim.rest).palm.clone());
    expect(palm.distanceTo(new THREE.Vector3(0.26, 1.0, 0.22))).toBeLessThan(0.01);
    // nor while a hit has the body
    void r.anim.play('hit_back');
    await r.run(2);
    void r.weapon.draw();
    await r.run(40);
    expect([r.weapon.drawn, r.inHand(), r.anim.upper]).toEqual([false, false, null]);
    // off the bike it comes out again
    void ride.dismount();
    await r.run(60);
    expect(ride.state).toBe('off');
    void r.weapon.draw();
    await r.run(45);
    expect([r.weapon.drawn, r.inHand(), r.anim.upper]).toEqual([true, true, 'bat_idle']);
  });
  it('draw() during a moving swing lets it land', async () => {
    const r = await armed();
    await r.guarded();
    void r.weapon.attack('light', { moving: true });
    await r.run(2);
    void r.weapon.draw();
    await r.run(60);
    expect(r.heard.filter((e) => e.name === 'impact').length).toBe(1);
    expect(r.anim.upper).toBe('bat_idle');
  });
  it('draw() during a standing swing leaves the swing its arms', async () => {
    const r = await armed();
    await r.guarded();
    void r.weapon.attack('light');
    await r.run(3);
    void r.weapon.draw();
    await r.run(3);
    expect(r.anim.upper).toBeNull();
    await r.run(60);
    expect(r.anim.upper).toBe('bat_idle');
  });
  it('disposed, it is on the back and the guard is down', async () => {
    const r = await armed();
    await r.guarded();
    r.weapon.dispose();
    await r.run(15);
    expect([r.inHand(), r.back.visible, r.anim.upper]).toEqual([false, true, null]);
  });
});

describe('the support hand on a rifle', () => {
  for (const rig of ['real F', 'real M'])
    it(`comes from under the barrel, whatever the chest bone's own axes are (${rig})`, async () => {
      const { anim, fox } = await foxOn(RIGS[rig]);
      const frame = gripFrame(anim.bones, 'L', anim.rest);
      const chest = at(anim.bones.Spine2), handle = chest.clone().add(new THREE.Vector3(-0.05, -0.05, 0.2)), tip = handle.clone().add(new THREE.Vector3(0, 0, 0.6));
      placeSupport(anim.bones, frame, anim.restChest, handle, tip, new THREE.Vector3(0, 1, 0), 0.12, 'rifle', fox);
      const knuckle = frame.knuckle.clone().applyQuaternion(anim.bones['L Hand'].getWorldQuaternion(new THREE.Quaternion()));
      expect(knuckle.y).toBeLessThan(-0.3); // (the wrist's cap may keep it from pointing straight down)
    });
});

describe('splitting a pair', () => {
  it('each hand gets its own weapon, though they hang crossed', () => {
    // two thin boxes crossed in an X, in one mesh
    const box = (roll: number, z: number) => new THREE.BoxGeometry(0.04, 1, 0.02).toNonIndexed().rotateZ(roll).translate(0, 0, z);
    const a = box(0.6, 0.05), b = box(-0.6, -0.05), n = a.getAttribute('position').count;
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([...a.getAttribute('position').array, ...b.getAttribute('position').array], 3));
    const blade = (hand: 'L' | 'R', roll: number, z: number) => {
      const d = new THREE.Vector3(0, 0.5, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), roll);
      return { hand, handle: [d.x, d.y, z] as [number, number, number], tip: [-d.x, -d.y, z] as [number, number, number], edge: [0, 0, 1] as [number, number, number] };
    };
    const A = blade('R', 0.6, 0.05), B = blade('L', -0.6, -0.05), all = Array.from({ length: 2 * n }, (_, i) => i);
    const idx = (g: THREE.BufferGeometry) => Array.from(g.getIndex()!.array);
    expect(idx(splitGeometry(geo, A, B, new THREE.Matrix4()))).toEqual(all.slice(0, n));
    expect(idx(splitGeometry(geo, B, A, new THREE.Matrix4()))).toEqual(all.slice(n));
  });
});
