// The bikes in /play (#22): ?ride=<bike>, &fox=<n> for the rider, &at=<x>,<z>[,<heading°>] for where. Loads the bike and a fox from the trait library,
// stands them on the road nearest the view, and runs the ride and its camera. src/play/plugins/ride.ts registers it.
import * as THREE from 'three/webgpu';
import { bikeScene } from '../engine/assets';
import { fineGround } from '../engine/county/mesh';
import type { CountyWorld } from '../engine/county/world';
import type { Pose, Vec3 } from '../engine/physics/protocol';
import { DETAIL } from '../engine/stream/chunks';
import { disposeFox, type Fox } from '../fox/compose';
import { loadLibrary } from '../lab/library';
import { onRideControl, type PlayContext, type RideSession as PlayRide } from '../play/plug';
import { guestBikes, variantOf, type BikeEntry, type GuestBike, type VariantName } from './bikes';
import { FoxActor, type Animator, type Rider } from './fox';
import { listen, RideInput } from './input';
import { clamp01, leftOf, lerp, rad, wrap, yawOf, yawQuat } from './math';
import type { RiderMode } from './rider';
import { RideSession, type Actor } from './session';
import { StillFox } from './still';
import { Tuck } from './tuck';
import { BikeModel } from './view';

/** #19's runtime and its baked clips, when this build has them: nothing here changes on the day they merge */
interface AnimRuntime {
  createAnimLibrary(manifest: unknown): unknown;
  FoxAnimator: new (fox: Fox, lib: unknown) => Animator & { ready(sets: string[]): Promise<void> };
  RideController: new (anim: Animator, bike: THREE.Object3D, rig: GuestBike['rig'], rideClass: string) => Rider;
}
const [runtime] = Object.values(import.meta.glob<AnimRuntime>('../anim/index.ts'));
const [clips] = Object.values(import.meta.glob<{ default: unknown }>('../../data/anim/manifest.json'));

/** the physics says so when Rapier fails to start, but not when its worker's script never loads: no page waits for ever */
function started(ready: Promise<void>, seconds = 60) {
  let late = 0;
  const never = new Promise<never>((_, no) => { late = window.setTimeout(() => no(new Error(`the physics did not start in ${seconds} s`)), seconds * 1000); });
  return Promise.race([ready, never]).finally(() => clearTimeout(late));
}

async function actorFor(fox: Fox, model: BikeModel, bike: GuestBike, scene: THREE.Scene): Promise<Actor> {
  if (!runtime || !clips) return new StillFox(fox, model.chassis, bike.rig, scene);
  const [a, m] = await Promise.all([runtime(), clips()]);
  const anim = new a.FoxAnimator(fox, a.createAnimLibrary(m.default));
  await anim.ready(['core', 'ride']);
  scene.add(fox);
  return new FoxActor(anim, new a.RideController(anim, model.chassis, bike.rig, bike.ride.class), scene, new Tuck(fox, model.chassis));
}

/** where a bike waits: in the right lane of the nearest road that is on solid ground, facing along it (the way nearer `heading`) */
export function startPose(world: Pick<CountyWorld, 'roadsNear' | 'ground'>, x: number, z: number, heading?: number): Pose {
  for (const reach of [60, 200, 600]) {
    const near = world.roadsNear(x, z, reach).filter((r) => r.road.class !== 'rail' && !r.road.bridge[r.i]).sort((a, b) => a.d - b.d)[0];
    if (!near) continue;
    const { pts, width } = near.road, i = Math.min(near.i, pts.length - 2), [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const u = clamp01(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2 || 1));
    const along = Math.atan2(bx - ax, bz - az), back = heading !== undefined && Math.abs(wrap(heading - along)) > Math.PI / 2;
    const yaw = back ? wrap(along + Math.PI) : along, l = leftOf(yaw), px = lerp(ax, bx, u) - (l[0] * width) / 4, pz = lerp(az, bz, u) - (l[2] * width) / 4;
    return { p: [px, world.ground(px, pz).y + 0.05, pz], q: yawQuat(yaw) };
  }
  return { p: [x, world.ground(x, z).y + 0.05, z], q: yawQuat(heading ?? 0) };
}

function lit(o: THREE.Object3D) {
  o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = m.receiveShadow = true; });
  return o;
}

/** waits until the ground a bike starts on is solid: a road far from the view may lie past what has streamed in so far */
async function landAt({ streamer }: PlayContext, [x, , z]: Pose['p']) {
  if (!streamer.setFocus(x, z)) return;
  let here = false;
  void streamer.ready(DETAIL[0].within).then(() => { here = true; });
  for (const t0 = performance.now(); !here && performance.now() - t0 < 20_000;) {
    streamer.update(30);
    await new Promise((r) => setTimeout(r, 16));
  }
}

/** the ride as it is now, for checks in a headless browser (tools/play/src/ride.mjs) */
export interface RideNow { mode: RiderMode; variant: VariantName; speed: number; bike: Vec3; yaw: number; fox: Vec3; ground: number; surface: string; view: number }
declare global {
  interface Window { __ride?: () => RideNow }
}

export async function startRide(ctx: PlayContext, id: string): Promise<PlayRide> {
  const { scene, camera, world, hud } = ctx, physics = ctx.physics(), lod = ctx.tier === 'phone';
  const lib = await loadLibrary();
  const bike = guestBikes(lib.manifest as unknown as { bikes: Record<string, BikeEntry> }).find((b) => b.id === id);
  if (!bike) throw new Error(`no guest bike ${id}`);
  const model = new BikeModel(bike), names: VariantName[] = bike.variants ? ['base', 'traited'] : ['base'];
  const [fox] = await Promise.all([
    lib.composer.compose(Number(ctx.params.get('fox')) || 1, { lod }),
    started(physics.ready),
    ...names.map(async (n) => {
      const v = variantOf(bike, n);
      model.add(n, lit((await bikeScene(lod ? v.lod : v.full)).scene.clone(true)));
    }),
  ]);
  scene.add(model.chassis);
  const actor = await actorFor(lit(fox) as Fox, model, bike, scene);

  const [x, z, heading] = (ctx.params.get('at') ?? '').split(',').map(parseFloat), { target } = ctx.controls;
  const at = Number.isFinite(x) && Number.isFinite(z) ? startPose(world, x, z, Number.isFinite(heading) ? rad(heading) : undefined) : startPose(world, target.x, target.z);
  await landAt(ctx, at.p);
  const corners = new Map<number, number>(), solid = (x: number, z: number) => fineGround(world, corners, x, z);
  const ride = new RideSession({ bike, physics, world, solid, view: model, actor, at, calm: matchMedia('(prefers-reduced-motion: reduce)').matches });
  const input = new RideInput(), deaf = listen(input), untouched = onRideControl(hud, (c) => input.touch(c));
  const unseen = () => { if (document.hidden) ride.hide(); };
  document.addEventListener('visibilitychange', unseen);
  let before = 0;
  window.__ride = () => {
    const { p, q } = ride.vehicle.pose(), g = world.ground(p[0], p[2]), v = camera.getWorldDirection(new THREE.Vector3());
    return {
      mode: ride.rider.mode, variant: ride.variant, speed: ride.vehicle.state().speed, bike: p, yaw: yawOf(q), fox: ride.where(),
      ground: g.y, surface: g.surface, view: Math.atan2(v.x, v.z),
    };
  };

  return {
    focus() { const p = ride.where(); return [p[0], p[2]]; },
    update(dt) {
      const now = performance.now(), real = before ? (now - before) / 1000 : dt;
      before = now;
      const c = ride.update(input.read(dt, navigator.getGamepads()), dt, real);
      camera.position.set(...c.pos);
      camera.lookAt(...c.look);
      camera.rotateZ(-c.roll);
      if (Math.abs(camera.fov - c.fov) > 0.01) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
    },
    dispose() {
      delete window.__ride;
      document.removeEventListener('visibilitychange', unseen);
      deaf();
      untouched();
      ride.dispose();
      model.chassis.removeFromParent();
      disposeFox(fox);
    },
  };
}
