// Physically based materials from Surfaces: scanned CC0 texture sets (Poly Haven, streamed from Vercel Blob), shader
// weathering, rippling water, painted terrain with rock strata, and banks of mist. Sunlit builds on these; the lab's
// Grit style uses them as they are.
import * as THREE from 'three/webgpu';
import { attribute, color as tslColor, float, fract, materialColor, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, texture, vec2, vec3, vertexColor } from 'three/tsl';
import { textureSet, type TexSet } from '../assets';
import { fbm } from '../noise';
import type { Surface } from './surface';

/** terrain colour: its vertex colours, with rock strata in bands up the steep faces */
export function terrainColor(s: Surface) {
  if (!s.strata) return vertexColor();
  const p = positionWorld;
  const warp = mx_noise_float(vec3(p.x.mul(0.006), 0.5, p.z.mul(0.006))).mul(2.2).add(mx_noise_float(p.mul(0.05)).mul(0.25));
  const y = p.y.mul(0.075).add(warp);
  // two incommensurate layerings, so bands vary in width and never repeat evenly
  const t = fract(y).mul(0.6).add(fract(y.mul(0.37).add(0.2)).mul(0.4));
  const [a, b, c] = s.strata.map((h) => tslColor(new THREE.Color(h)));
  const band = mix(mix(a, b, smoothstep(0.25, 0.4, t)), c, smoothstep(0.62, 0.8, t));
  const steep = smoothstep(0.32, 0.55, float(1).sub(normalWorld.y.abs()));
  return mix(vertexColor(), mix(vertexColor(), band, 0.75).mul(float(0.9).add(mx_noise_float(p.mul(0.15)).mul(0.12))), steep);
}

/** banks of mist, the same in every look: unlit, blended, no depth writes */
export function mistMaterial(s: Surface): THREE.Material | null {
  if (s.mist) return new THREE.MeshBasicMaterial({ color: s.color, map: s.map, transparent: true, opacity: s.opacity ?? 0.6, depthWrite: false, fog: true });
  return null;
}

/** a tiling ripple normal map for water (built once) */
let ripples: THREE.Texture | null = null;
export function rippleMap() {
  if (ripples) return ripples;
  const N = 256, h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x / N) * Math.PI * 2, v = (y / N) * Math.PI * 2; // periodic: sample noise on a torus
    h[y * N + x] = fbm(Math.cos(u) * 3 + 10, Math.sin(u) * 3 + Math.cos(v) * 3, 4) + 0.5 * fbm(Math.sin(v) * 3 + 4, Math.cos(u + v) * 2, 3);
  }
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h[y * N + ((x + 1) % N)] - h[y * N + ((x + N - 1) % N)];
    const dy = h[((y + 1) % N) * N + x] - h[((y + N - 1) % N) * N + x];
    const n = new THREE.Vector3(-dx * 6, -dy * 6, 1).normalize();
    data.set([(n.x * 0.5 + 0.5) * 255, (n.y * 0.5 + 0.5) * 255, (n.z * 0.5 + 0.5) * 255, 255], (y * N + x) * 4);
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / 7, 1 / 7);
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return (ripples = t);
}

const texCache = new Map<string, TexSet>();

/**
 * The grain of up to four scanned textures, blended by the vertex attribute `splat`: each texture's colour over its
 * own average (its smallest mip), so it adds pattern and keeps the vertex colour's hue. Where the weights sum to less
 * than one the rest is plain (1).
 */
function splatDetail(splat: { tex: string; tile: number }[]) {
  const w = attribute<'vec4'>('splat', 'vec4');
  const ws = [w.x, w.y, w.z, w.w];
  let out: THREE.Node<'vec3'> = vec3(float(1).sub(ws.slice(0, splat.length).reduce((a, b) => a.add(b), float(0)) as THREE.Node<'float'>));
  splat.forEach((t, i) => {
    const set = texCache.get(t.tex);
    if (!set) return;
    // two samples, the second 3.7× larger and turned, so the repeat never lines up into a grid across a field
    const p = positionWorld.xz, uv = p.div(t.tile), uv2 = vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8))).div(t.tile * 3.7);
    const mean = texture(set.diff, vec2(0.5, 0.5)).level(float(16)).rgb.max(vec3(0.03));
    const detail = texture(set.diff, uv).rgb.add(texture(set.diff, uv2).rgb).mul(0.5); // the set repeats already (assets.ts)
    out = out.add(detail.div(mean).mul(ws[i]));
  });
  return out;
}
const tiled = (t: THREE.Texture, tile: number) => {
  const c = t.clone();
  c.repeat.set(1 / tile, 1 / tile);
  c.needsUpdate = true;
  return c;
};

/** loads the texture sets `surfaces` name, so `pbrMaterial` can build their materials */
export async function loadSurfaceTextures(surfaces: Surface[]) {
  const ids = [...new Set(surfaces.flatMap((s) => [s.tex, ...(s.splat ?? []).map((t) => t.tex)]).filter(Boolean) as string[])];
  await Promise.all(ids.map(async (id) => texCache.set(id, await textureSet(id))));
}

/** the physically based material of a surface (its texture set must be loaded first: `loadSurfaceTextures`) */
export function pbrMaterial(s: Surface): THREE.Material {
  const c = mistMaterial(s);
  if (c) return c;
  if (s.cut) return new THREE.MeshStandardMaterial({ map: s.map, roughness: s.rough ?? 0.75, alphaTest: 0.5, side: THREE.DoubleSide });
  if (s.map) {
    const m = new THREE.MeshStandardMaterial({ map: s.map, roughness: s.rough ?? 0.6, transparent: true, alphaTest: 0.02 });
    if (s.glow) { m.emissiveMap = s.map; m.emissive = new THREE.Color(s.glow); m.emissiveIntensity = s.glowI ?? 1; }
    return m;
  }
  if (s.glass) return new THREE.MeshStandardMaterial({ color: s.color, roughness: s.rough ?? 0.06, metalness: 0.65, envMapIntensity: 1.4 });
  if (s.water) return new THREE.MeshPhysicalMaterial({ color: s.color, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.3, normalMap: rippleMap(), normalScale: new THREE.Vector2(0.55, 0.55) });
  const t = s.tex ? texCache.get(s.tex) : undefined;
  const m = new THREE.MeshStandardNodeMaterial({ color: t ? (s.tint ?? '#ffffff') : s.color, roughness: s.rough ?? (t ? 1 : 0.8), metalness: s.metal ?? 0 });
  if (s.vcol) m.colorNode = s.splat?.length ? terrainColor(s).mul(splatDetail(s.splat)) : terrainColor(s);
  if (s.detail && !t) m.map = s.detail;
  if (s.grime) {
    // weathering: rising damp at the foot of the wall, rain streaks, a patchy tone
    const p = positionWorld;
    const foot = float(1).sub(smoothstep(0, 1.4, p.y)).mul(0.3);
    const streak = smoothstep(0.15, 0.75, mx_noise_float(vec3(p.x.add(p.z).mul(2.2), p.y.mul(0.09), p.z.sub(p.x).mul(0.4)))).mul(0.32);
    const patch = mx_noise_float(p.mul(0.35)).mul(0.12);
    m.colorNode = materialColor.mul(float(1).sub(foot.add(streak).add(patch).mul(s.grime)).clamp(0.4, 1.1));
  }
  if (t) {
    const tile = s.tile ?? 2;
    m.map = tiled(t.diff, tile);
    m.normalMap = tiled(t.nor, tile);
    const arm = tiled(t.arm, tile);
    m.roughnessMap = arm;
    m.metalnessMap = arm;
    m.aoMap = arm;
    m.aoMapIntensity = 0.8;
  }
  if (s.glow) { m.emissive = new THREE.Color(s.glow); m.emissiveIntensity = s.glowI ?? 1; }
  return m;
}
