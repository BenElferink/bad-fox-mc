// The light of a place: its sky, sun, fill and exposure, and the helpers that put them in a scene. The game's places
// and the lab's corners both carry a Light; each look (Sunlit, and the lab's other styles) lights it its own way.
import * as THREE from 'three/webgpu';

export type Vec3 = [number, number, number];

export interface Light {
  /** Poly Haven sky (src/engine/assets.json), and the turn (degrees about y) that puts its sun where `sun` says */
  sky: string;
  skyTurn: number;
  /** sun azimuth (degrees from +z toward +x), elevation, colour, intensity */
  sun: { az: number; el: number; color: string; i: number };
  /** hemisphere sky colour, ground colour, intensity */
  hemi: [string, string, number];
  env: number;
  fog: [string, number];
  exposure: number;
}

/** a point light a place needs (a lamp, a neon sign) */
export interface PointSpec { pos: Vec3; color: string; i: number; dist: number }

/** the area the sun's shadow map covers: half its width in metres, and its centre on the ground */
export interface ShadowArea { extent: number; center: [number, number] }

/** the lab corners' shadow area: 68 m across, a little off the corner's middle */
export const CORNER_SHADOW: ShadowArea = { extent: 34, center: [-6, -6] };

export const sunDir = (l: Light) => {
  const az = THREE.MathUtils.degToRad(l.sun.az), el = THREE.MathUtils.degToRad(l.sun.el);
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
};

/** how high Sunlit's sun stands over a place whose own sun is at `el` degrees: higher, for shorter shadows */
export const sunlitEl = (el: number) => Math.max(el + 14, 50);

/** distance from the shadow area's centre to the sun light, along the sun's direction */
export const SUN_DISTANCE = 80;
/** the shadow camera's depth, metres from the sun light along its direction */
export const SHADOW_DEPTH = { near: 1, far: 220 };

/** A shadow-casting sun over `area`. Move it with `followSun` when the area moves (the game's camera follows the rider). */
export function addSun(
  lights: THREE.Group, l: Light, { color, i, radius, size, area = CORNER_SHADOW }: { color: string; i: number; radius: number; size: number; area?: ShadowArea },
) {
  const s = new THREE.DirectionalLight(color, i);
  s.castShadow = true;
  s.shadow.mapSize.set(size, size);
  const c = s.shadow.camera;
  c.left = -area.extent; c.right = area.extent; c.top = area.extent; c.bottom = -area.extent; c.near = SHADOW_DEPTH.near; c.far = SHADOW_DEPTH.far;
  s.shadow.bias = -0.0004;
  s.shadow.normalBias = 0.03;
  s.shadow.radius = radius;
  // (a shadow keeps an eighth of the sun, as the bright sky and the sunlit ground around it light the shade: under a
  // bridge or a deck the shade reads as shade, not as a black hole)
  s.shadow.intensity = 0.875;
  s.userData.dir = sunDir(l);
  // a fixed place (a lab corner) keeps the light where it always was; the game moves it with followSun
  s.position.copy(sunDir(l).multiplyScalar(SUN_DISTANCE));
  s.target.position.set(area.center[0], 0, area.center[1]);
  lights.add(s, s.target);
  return s;
}

/**
 * Centres the sun's shadow area on (x, y, z), snapped to whole shadow-map texels along the light's own axes so the
 * shadow edges don't crawl as the area follows the camera.
 */
export function followSun(s: THREE.DirectionalLight, x: number, y: number, z: number) {
  const dir = s.userData.dir as THREE.Vector3;
  const c = s.shadow.camera, texel = (c.right - c.left) / s.shadow.mapSize.x;
  // the light's own frame: right and up across the shadow map
  const fwd = dir.clone().negate(), right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  const p = new THREE.Vector3(x, y, z);
  const r = Math.round(p.dot(right) / texel) * texel, u = Math.round(p.dot(up) / texel) * texel, f = p.dot(fwd);
  const snapped = right.multiplyScalar(r).add(up.multiplyScalar(u)).add(fwd.multiplyScalar(f));
  s.target.position.copy(snapped);
  s.position.copy(snapped).addScaledVector(dir, SUN_DISTANCE);
  s.target.updateMatrixWorld();
}

export function addPointLights(lights: THREE.Group, scale: number, points: PointSpec[]) {
  for (const l of points) {
    const p = new THREE.PointLight(l.color, l.i * scale, l.dist, 2);
    p.position.set(...l.pos);
    lights.add(p);
  }
}

/** the sky image and its lighting turned about y so its sun sits where the place's sun is */
export const turnSky = (scene: THREE.Scene, l: Light) => {
  const r = THREE.MathUtils.degToRad(l.skyTurn);
  scene.backgroundRotation.set(0, r, 0);
  scene.environmentRotation.set(0, r, 0);
};

/** a colour pushed toward richer saturation and a touch brighter (Sunlit's water; the lab's Toy paints with it) */
export const richer = (hex: string, sat = 1.3, light = 1.06) => {
  const c = new THREE.Color(hex), hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * sat + 0.04), Math.min(0.92, hsl.l * light));
};
