import { describe, expect, it, setDefaultTimeout } from 'bun:test';
import * as THREE from 'three';
import type { KeyedClip } from './keyed';
import { at, foxOn, RIGS } from './fixtures/foxes';

setDefaultTimeout(30_000); // every fox samples its clips anew

// The left arm says what is playing: each clip points it its own way, far from the rest pose.
const pose = (name: string, arm: [number, number, number], o: Partial<KeyedClip> = {}): KeyedClip =>
  ({ name, about: name, duration: 1, floor: false, keys: [{ t: 0, aim: { 'L UpperArm': arm } }, { t: 1, aim: { 'L UpperArm': arm } }], ...o });
const UP: [number, number, number] = [0.1, 1, 0], AHEAD: [number, number, number] = [0, 0.1, 1];
const CLIPS = [
  pose('idle', UP, { loop: true }), pose('walk', UP, { loop: true }), pose('run', UP, { loop: true }),
  pose('wave', UP, { events: [{ t: 0, name: 'start' }, { t: 0.5, name: 'middle' }, { t: 1, name: 'end' }] }),
  pose('salute', UP), pose('sway', UP, { loop: true }), pose('point', AHEAD),
  pose('hold_up', AHEAD, { mask: 'upper', loop: true }), pose('jab', AHEAD, { mask: 'upper', duration: 0.5 }),
  // from up to ahead
  { name: 'arc', about: 'arc', duration: 1, floor: false, keys: [{ t: 0, aim: { 'L UpperArm': UP } }, { t: 1, ease: 'linear', aim: { 'L UpperArm': AHEAD } }] } satisfies KeyedClip,
  // travel: 2 m/s back, then 1 m/s, and a little to the left; and a loop that goes 1.2 m a lap
  pose('thrown', UP, { curves: { rootX: [[0, 0], [1, 0.3]], rootZ: [[0, 0], [0.5, -1], [1, -1.5]] } }),
  pose('glide', UP, { loop: true, curves: { rootZ: [[0, 0], [1, 1.2]] } }),
  // sinks the hips: most clips have no track for the pelvis' place
  { name: 'crouch', about: 'crouch', duration: 1, floor: false, keys: [{ t: 0, height: -0.3, aim: { 'L UpperArm': UP } }, { t: 1, height: -0.3, aim: { 'L UpperArm': UP } }] } satisfies KeyedClip,
];
const fox = () => foxOn(RIGS.synthetic, { clips: CLIPS });
type Fox = Awaited<ReturnType<typeof fox>>;
const arm = ({ anim }: Fox) => at(anim.bones['L Forearm']).sub(at(anim.bones['L UpperArm'])).normalize();
const up = new THREE.Vector3(...UP).normalize(), ahead = new THREE.Vector3(...AHEAD).normalize();
const finite = ({ anim }: Fox) => Object.values(anim.bones).every((b) => [...b.quaternion.toArray(), ...b.position.toArray()].every(Number.isFinite));
/** did it settle yet: undefined, or what it settled to */
function watch<T>(p: Promise<T>) { const w: { got?: T | 'rejected' } = {}; p.then((v) => { w.got = v; }, () => { w.got = 'rejected'; }); return w; }

describe('the base layer never shows the rest pose', () => {
  // every clip here holds the arm up, so it must stay there whatever fades into what
  const stays = async (f: Fox, n: number, each?: (i: number) => void) => {
    let worst = 0;
    for (let i = 0; i < n; i++) { await f.run(1, () => each?.(i)); worst = Math.max(worst, THREE.MathUtils.radToDeg(arm(f).angleTo(up))); }
    return worst;
  };
  it('on the first frame of the first clip', async () => {
    const f = await fox();
    f.anim.locomote(0);
    expect(await stays(f, 1)).toBeLessThan(1);
  });
  it('when a one-shot is played again before it ends, twice', async () => {
    const f = await fox();
    f.anim.locomote(0);
    await f.run(10);
    expect(await stays(f, 30, (i) => { if (i === 0 || i === 2 || i === 4) void f.anim.play('wave'); })).toBeLessThan(1);
  });
  it('when a third clip cuts into a cross-fade', async () => {
    const f = await fox();
    f.anim.locomote(0);
    await f.run(10);
    expect(await stays(f, 30, (i) => { if (i === 0) void f.anim.play('wave'); if (i === 2) void f.anim.play('salute'); if (i === 3) void f.anim.play('sway'); })).toBeLessThan(1);
  });
  it('and a clip played again fades into itself instead of jumping back to its start', async () => {
    const f = await fox();
    void f.anim.play('arc');
    await f.run(24);
    const was = arm(f);
    expect(THREE.MathUtils.radToDeg(was.angleTo(up))).toBeGreaterThan(50);
    void f.anim.play('arc');
    await f.run(1);
    expect(THREE.MathUtils.radToDeg(arm(f).angleTo(was))).toBeLessThan(25);
  });
  it('when idle is played on its own over locomotion, and back', async () => {
    const f = await fox();
    f.anim.locomote(1);
    await f.run(10);
    expect(await stays(f, 40, (i) => { if (i === 0) void f.anim.play('idle'); if (i === 15) f.anim.locomote(1); })).toBeLessThan(1);
    expect(f.anim.current).toBe('locomotion');
  });
});

describe('the pose stays a pose', () => {
  it('with a frame of no time right after a clip starts, and at odd frame times', async () => {
    const f = await fox();
    for (const dt of [0, 0, 1 / 60, NaN, -1, 2, 0]) { void f.anim.play('crouch'); await f.run(1, undefined, dt); expect(finite(f)).toBe(true); }
  });
  it('the hips come back to rest after a clip that moved them', async () => {
    const f = await fox();
    const rest = at(f.anim.bones.Pelvis).y;
    void f.anim.play('crouch');
    await f.run(20);
    expect(rest - at(f.anim.bones.Pelvis).y).toBeGreaterThan(0.25);
    f.anim.toLocomotion();
    await f.run(20);
    expect(Math.abs(at(f.anim.bones.Pelvis).y - rest)).toBeLessThan(1e-3);
  });
  it('an upper clip plays on a fox with nothing under it', async () => {
    const f = await fox();
    void f.anim.play('hold_up');
    await f.run(20);
    expect(THREE.MathUtils.radToDeg(arm(f).angleTo(ahead))).toBeLessThan(1);
  });
});

describe('locomotion and one-shots', () => {
  it('locomote() every frame lets a one-shot finish, then takes over', async () => {
    const f = await fox();
    f.anim.locomote(1);
    await f.run(5);
    const shot = watch(f.anim.run('point'));
    await f.run(20, () => f.anim.locomote(1));
    expect(f.anim.current).toBe('point');
    expect(THREE.MathUtils.radToDeg(arm(f).angleTo(ahead))).toBeLessThan(1);
    await f.run(40, () => f.anim.locomote(1));
    expect(shot.got).toBe(true);
    expect(f.anim.current).toBe('locomotion');
    expect(THREE.MathUtils.radToDeg(arm(f).angleTo(up))).toBeLessThan(1);
  });
  it('a loop and a held last frame give way to it', async () => {
    const f = await fox();
    void f.anim.play('sway');
    await f.run(5);
    f.anim.locomote(0);
    expect(f.anim.current).toBe('locomotion');
    void f.anim.play('point', { hold: true });
    await f.run(40);
    expect(f.anim.current).toBe('point');
    f.anim.locomote(0);
    expect(f.anim.current).toBe('locomotion');
  });
  it('toLocomotion() cuts a one-shot off', async () => {
    const f = await fox();
    const shot = watch(f.anim.run('point'));
    await f.run(5);
    f.anim.toLocomotion();
    await f.run(1);
    expect(f.anim.current).toBe('locomotion');
    expect(shot.got).toBe(false);
  });
  it('toLocomotion(0) is there on the next frame, a slower fade under way or not', async () => {
    const f = await fox();
    void f.anim.play('point', { hold: true });
    await f.run(40);
    f.anim.locomote(0);
    f.anim.toLocomotion(0);
    await f.run(1);
    expect(THREE.MathUtils.radToDeg(arm(f).angleTo(up))).toBeLessThan(1);
  });
  it('a speed that is not a number stands still', async () => {
    const f = await fox();
    f.anim.locomote(NaN);
    await f.run(5);
    expect(finite(f)).toBe(true);
    expect(THREE.MathUtils.radToDeg(arm(f).angleTo(up))).toBeLessThan(1);
  });
});

describe('promises', () => {
  it('play() resolves when a one-shot ends, not before', async () => {
    const f = await fox();
    const w = watch(f.anim.play('wave').then(() => 'done'));
    await f.run(25);
    expect(w.got).toBeUndefined();
    await f.run(10);
    expect(w.got).toBe('done');
  });
  it('an interrupted one-shot resolves at once, on either layer', async () => {
    const f = await fox();
    const base = watch(f.anim.run('wave')), upper = watch(f.anim.run('jab'));
    await f.run(3);
    expect(base.got).toBeUndefined();
    void f.anim.play('salute'); // takes the base, and the arms with it
    await f.run(1);
    expect(base.got).toBe(false);
    expect(upper.got).toBe(false);
  });
  it('dispose() settles what is still playing, and nothing plays after it', async () => {
    const f = await fox();
    const w = watch(f.anim.run('wave'));
    await f.run(3);
    f.anim.dispose();
    await f.run(1);
    expect(w.got).toBe(false);
    expect(await f.anim.run('wave')).toBe(false);
  });
  it('a clip that does not exist, or is not loaded, rejects', async () => {
    const f = await fox();
    expect(watch(f.anim.play('nothing'))).toEqual({});
    await expect(f.anim.play('nothing')).rejects.toThrow(/nothing/);
  });
  it('next follows a one-shot, hold keeps it, on both layers', async () => {
    const f = await fox();
    void f.anim.play('wave', { next: 'sway' });
    await f.run(35);
    expect(f.anim.current).toBe('sway');
    void f.anim.play('jab', { next: 'hold_up' });
    await f.run(20);
    expect(f.anim.upper).toBe('hold_up');
    void f.anim.play('jab', { hold: true });
    await f.run(40);
    expect(f.anim.upper).toBe('jab');
    expect(THREE.MathUtils.radToDeg(arm(f).angleTo(ahead))).toBeLessThan(1);
  });
});

describe('events', () => {
  it('each fires once, the one on the first frame and the one on the last too', async () => {
    const f = await fox();
    void f.anim.play('wave');
    await f.run(40);
    expect(f.heard.map((e) => e.name)).toEqual(['start', 'middle', 'end']);
  });
  it('a frame longer than the clip misses none', async () => {
    const f = await fox();
    void f.anim.play('wave');
    await f.run(1, undefined, 3);
    expect(f.heard.map((e) => e.name)).toEqual(['start', 'middle', 'end']);
  });
  it('a clip that was cut off says nothing more', async () => {
    const f = await fox();
    void f.anim.play('wave', { from: 0.45 });
    await f.run(1, undefined, 0.01);
    void f.anim.play('sway', { fade: 1 });
    await f.run(20);
    expect(f.heard).toEqual([]);
  });
  it('are told when the frame is posed, after the post steps', async () => {
    const f = await fox();
    const order: string[] = [];
    f.anim.addPost(() => order.push('post'));
    f.anim.on((e) => order.push(e.name));
    void f.anim.play('wave');
    await f.run(1);
    expect(order).toEqual(['post', 'start']);
  });
});

for (const [name, rig] of Object.entries(RIGS))
  describe(`looking at something (${name} rig)`, () => {
    it('turns the head toward it and leaves the hands where they are', async () => {
      const f = await foxOn(rig);
      f.fox.rotation.y = 2;
      f.fox.position.set(3, 0, -5);
      f.anim.locomote(0);
      await f.run(20);
      const hands = (['L', 'R'] as const).map((s) => at(f.anim.bones[`${s} Hand`]));
      const facing = () => f.anim.bones.Head.getWorldQuaternion(new THREE.Quaternion());
      const before = facing(), left = new THREE.Vector3(1, 0, 0).applyQuaternion(f.fox.quaternion);
      const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(f.fox.quaternion);
      f.anim.lookAt(at(f.anim.bones.Head).addScaledVector(fwd, 5).addScaledVector(left, 5));
      await f.run(60);
      const gaze = fwd.clone().applyQuaternion(facing().multiply(before.invert()));
      expect(THREE.MathUtils.radToDeg(gaze.angleTo(fwd))).toBeGreaterThan(35);
      expect(gaze.dot(left)).toBeGreaterThan(0.5);
      (['L', 'R'] as const).forEach((s, i) => expect(at(f.anim.bones[`${s} Hand`]).distanceTo(hands[i])).toBeLessThan(1e-3));
    });
  });

describe('travel', () => {
  /** n frames, and the travel of each */
  const go = async (f: Fox, n: number, dt = 1 / 30) => {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) { await f.run(1, undefined, dt); out.push(f.anim.travel.clone()); }
    return out;
  };
  const sum = (v: THREE.Vector3[]) => v.reduce((a, b) => a.add(b), new THREE.Vector3());
  const near = (v: THREE.Vector3, x: number, z: number) => expect(v.distanceTo(new THREE.Vector3(x, 0, z))).toBeLessThan(1e-6);

  it('adds up to the clip\'s own distance, whatever it fades from and however long the frames are', async () => {
    for (const [fade, dt, n] of [[0, 1 / 30, 40], [0.18, 1 / 30, 40], [0.5, 1 / 30, 40], [0.18, 0.13, 10], [0.18, 3, 1]]) {
      const f = await fox();
      f.anim.locomote(1);
      await f.run(5);
      void f.anim.play('thrown', { fade });
      near(sum(await go(f, n, dt)), 0.3, -1.5);
    }
  });
  it('is in the fox\'s own space, frame by frame, and moves nothing itself', async () => {
    const f = await fox();
    f.fox.position.set(4, 1, -2);
    f.fox.rotation.y = 2;
    void f.anim.play('thrown', { fade: 0.2 });
    near((await go(f, 1))[0], 0.01, -2 / 30);
    await go(f, 40);
    expect(f.fox.position.toArray()).toEqual([4, 1, -2]);
  });
  it('is nothing on a held last frame, in a frame of no time, on foot, or for a clip on the upper layer', async () => {
    const f = await fox();
    f.anim.locomote(3);
    for (const v of await go(f, 5)) near(v, 0, 0);
    void f.anim.play('thrown', { layer: 'upper' });
    for (const v of await go(f, 5)) near(v, 0, 0);
    void f.anim.play('thrown', { hold: true });
    await go(f, 5);
    near((await go(f, 1, 0))[0], 0, 0);
    await go(f, 35);
    for (const v of await go(f, 10)) near(v, 0, 0);
  });
  it('dies down with a clip that is cut off halfway, and stops at once when there is no fade', async () => {
    const f = await fox();
    void f.anim.play('thrown');
    await go(f, 8);
    f.anim.toLocomotion(0.2);
    const moved = await go(f, 10), z = moved.map((v) => Math.abs(v.z));
    for (const v of moved) expect(v.z).toBeLessThanOrEqual(0);
    expect(z[0]).toBeGreaterThan(0.03);
    expect(z[0]).toBeLessThan(2 / 30);
    for (let i = 1; i < 6; i++) expect(z[i]).toBeLessThan(z[i - 1]);
    expect(z.slice(7)).toEqual([0, 0, 0]);
    void f.anim.play('thrown');
    await go(f, 8);
    f.anim.toLocomotion(0);
    expect((await go(f, 1))[0].length()).toBeLessThan(0.002);
  });
  it('a clip cut off goes as far at any frame rate', async () => {
    for (const fps of [20, 30, 120]) {
      const f = await fox();
      void f.anim.play('thrown');
      await go(f, fps * 0.2, 1 / fps);
      f.anim.toLocomotion(0.18);
      expect(Math.abs(sum(await go(f, fps * 0.3, 1 / fps)).z + 0.18)).toBeLessThan(0.005); // 2 m/s down to 0 in 0.18 s
    }
  });
  it('goes at the speed the clip plays at, and is nothing on a bike', async () => {
    const f = await fox();
    void f.anim.play('thrown', { speed: 2 });
    near((await go(f, 1))[0], 0.02, -4 / 30);
    f.anim.aboard = {};
    near((await go(f, 1))[0], 0, 0);
  });
  it('a clip played again goes its whole way again, and never jumps back', async () => {
    const f = await fox();
    void f.anim.play('thrown');
    await go(f, 20);
    void f.anim.play('thrown', { fade: 0.2 });
    const all = await go(f, 40);
    for (const v of all) expect(v.z).toBeLessThanOrEqual(0);
    expect(Math.abs(sum(all).z + 1.6)).toBeLessThan(0.02); // and the first's 1 m/s down to 0 in 0.2 s
  });
  it('a clip started partway goes only the rest of its way', async () => {
    const f = await fox();
    void f.anim.play('thrown', { from: 0.5 });
    near(sum(await go(f, 20)), 0.15, -0.5);
  });
  it('a loop keeps going over its seam, and over several laps in one frame', async () => {
    const f = await fox();
    void f.anim.play('glide');
    for (const v of await go(f, 40)) near(v, 0, 0.04);
    near((await go(f, 1, 2.5))[0], 0, 3);
  });
});
