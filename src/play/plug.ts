// The registration points of /play: a district (#23-#25), a HUD (#30) and a ride session (#22) each plug in with one
// small file of their own in src/play/plugins/, which main.ts loads by itself, so no issue edits main.ts and none
// conflicts with another. Such a file only registers, and loads its real code when /play asks for it:
//
//   // src/play/plugins/saltmarsh.ts
//   import { registerDistrict } from '../plug';
//   registerDistrict({ id: 'saltmarsh', views: (w) => saltmarshViews(w), attach: async (ctx) => (await import('../../districts/saltmarsh')).attachSaltmarsh(ctx) });
//
// URL: ?district=<id>[,<id>…] or all  ·  ?ride=<id>  ·  &hud=0 leaves the HUDs out (ui=0 only hides the preview's own bar)
import type * as THREE from 'three/webgpu';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { CountyWorld } from '../engine/county/world';
import type { Instances } from '../engine/instance/instances';
import type { Physics } from '../engine/physics/client';
import type { Streamer } from '../engine/stream/streamer';

export type Tier = 'desktop' | 'phone';
export type Vec3 = [number, number, number];

/** a camera view /play lists and can capture: where the camera is, what it looks at */
export interface View { name: string; pos: Vec3; look: Vec3; fov: number }

/** what /play hands every plugin */
export interface PlayContext {
  world: CountyWorld;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGPURenderer;
  /** the preview's orbit camera; off while a ride session runs */
  controls: OrbitControls;
  tier: Tier;
  params: URLSearchParams;
  /** the ground's streamer: districts attach per chunk with streamer.on('load' | 'unload'), and mask the grass */
  streamer: Streamer;
  /** where districts place their instanced props */
  instances: Instances;
  /** the physics worker, started on the first call (finest chunks' ground goes in by itself) */
  physics(): Physics;
  /** a layer over the canvas for game UI; its pointer events are off, and a HUD turns them on for its own controls */
  hud: HTMLElement;
}

export interface DistrictHandle {
  /** once a frame */
  update(camera: THREE.Camera): void;
  /** resolves once everything it shows from here is in the scene (captures wait for it) */
  ready(): Promise<void>;
  /** shown in __play.info() */
  stats?(): Record<string, unknown>;
  dispose?(): void;
}
export interface DistrictPlugin {
  id: string;
  /** its own camera views, added to /play's when it is attached */
  views?(world: CountyWorld): Record<string, View>;
  attach(ctx: PlayContext): Promise<DistrictHandle>;
}

export interface HudHandle { update?(dt: number): void; dispose?(): void }
export interface HudPlugin {
  id: string;
  mount(layer: HTMLElement, ctx: PlayContext): HudHandle;
}

export interface RideSession {
  /** where the streamer keeps the ground built: the bike, or the fox on foot */
  focus(): [number, number];
  /** once a frame: input, the bike and the chase camera (it owns the camera while it runs) */
  update(dt: number): void;
  ready?(): Promise<void>;
  dispose?(): void;
}
export interface RidePlugin {
  id: string;
  start(ctx: PlayContext): Promise<RideSession>;
}

/** touch controls from a HUD (#30) to the ride session (#22): the HUD's own control object, sent as a 'ride-control'
 *  CustomEvent on ctx.hud (or anything inside it: it bubbles). `tap: 'recover'` puts the player back on the road.
 *  `menu: true` says a HUD screen has the controls, so the ride reads every control as let go; `menu: false` gives them
 *  back. The HUD sends `menu` whenever it moves between a road screen and any other screen. */
export const RIDE_CONTROL = 'ride-control';
/** sent on the HUD layer by `onRideControl`, right after a ride session starts listening (does not bubble) */
export const RIDE_LISTENING = 'ride-listening';
export type RideControl = { control: 'l' | 'r' | 'gas' | 'brake' | 'boost'; down: boolean } | { tap: 'swing' | 'hop' | 'recover' } | { menu: boolean };
export function sendRideControl(from: HTMLElement, c: RideControl) {
  from.dispatchEvent(new CustomEvent<RideControl>(RIDE_CONTROL, { detail: c, bubbles: true }));
}
/** listens on the HUD layer; returns the call that stops listening */
export function onRideControl(layer: HTMLElement, fn: (c: RideControl) => void) {
  const h = (e: Event) => fn((e as CustomEvent<RideControl>).detail);
  layer.addEventListener(RIDE_CONTROL, h);
  // the HUD may have mounted, and spoken, long before the ride finished loading: tell it someone listens now, so it says
  // again what it sends today (whether a menu is open, a latched boost, the controls held). No ride-side code is needed.
  layer.dispatchEvent(new CustomEvent(RIDE_LISTENING));
  return () => layer.removeEventListener(RIDE_CONTROL, h);
}

const districts = new Map<string, DistrictPlugin>(), huds = new Map<string, HudPlugin>(), rides = new Map<string, RidePlugin>();
const add = <T extends { id: string }>(m: Map<string, T>, what: string, p: T) => {
  if (m.has(p.id)) throw new Error(`/play: two ${what}s named ${p.id}`);
  m.set(p.id, p);
};
export const registerDistrict = (p: DistrictPlugin) => add(districts, 'district', p);
export const registerHud = (p: HudPlugin) => add(huds, 'HUD', p);
export const registerRide = (p: RidePlugin) => add(rides, 'ride', p);

/** what the URL asks for, from what is registered */
export function chosen(params: URLSearchParams) {
  const d = params.get('district'), ids = d === 'all' ? [...districts.keys()] : (d ?? '').split(',').filter(Boolean);
  for (const id of ids) if (!districts.has(id)) throw new Error(`/play: no district ${id} (have ${[...districts.keys()].join(', ') || 'none'})`);
  const r = params.get('ride');
  if (r && !rides.has(r)) throw new Error(`/play: no ride ${r} (have ${[...rides.keys()].join(', ') || 'none'})`);
  return {
    districts: ids.map((id) => districts.get(id)!),
    huds: params.get('hud') === '0' ? [] : [...huds.values()],
    ride: r ? rides.get(r)! : null,
  };
}
