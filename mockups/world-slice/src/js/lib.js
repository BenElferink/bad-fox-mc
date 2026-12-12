// Shared helpers: seeded randomness, noise, asset loading with progress, PBR materials, instancing.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as BGU from 'three/addons/utils/BufferGeometryUtils.js';

export const V3 = THREE.Vector3;
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const merge = (gs) => BGU.mergeGeometries(gs, false);
export const isPhone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820;

// seeded random
export function rng(seed = 1) { let s = seed >>> 0 || 1; const f = () => ((s = Math.imul(s ^ (s >>> 15), 1 | s), s = (s + Math.imul(s ^ (s >>> 7), 61 | s)) ^ s, ((s ^ (s >>> 14)) >>> 0) / 4294967296)); f.range = (a, b) => a + f() * (b - a); f.pick = a => a[Math.floor(f() * a.length)]; f.seed = v => (s = v >>> 0 || 1); return f; }

// value noise + fbm (deterministic, no tables)
const hash2 = (x, y) => { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 5) { let s = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); n += a; a *= 0.5; f *= 2.03; } return s / n; }

// ---------- loading with progress ----------
export const net = { done: 0, total: 0, on: () => {} };
const track = p => { net.total++; net.on(); return p.finally(() => { net.done++; net.on(); }); };
const texLoader = new THREE.TextureLoader();
const gltfLoader = new GLTFLoader();
const cache = new Map();
const once = (k, f) => { if (!cache.has(k)) cache.set(k, track(f())); return cache.get(k); };
export const loadTex = (url, srgb = true, rep = true) => once('t:' + url + srgb, async () => {
  const t = await texLoader.loadAsync(url);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = isPhone ? 4 : 8;
  return t;
});
// In the published artifact, 3D models and HDRs are artifact assets: assets/manifest.json maps each path to its asset url.
export const MANIFEST = await fetch('assets/manifest.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
export const resolve = url => MANIFEST[url] || url;
export const loadGLB = url => once('g:' + url, () => gltfLoader.loadAsync(resolve(url)));
// lighting HDR packed by tools/build-assets.mjs as RGBE bytes in a PNG: RGB mantissas in the top half, exponents (R) in the bottom half
export const loadHDR = url => once('h:' + url, async () => {
  const bmp = await createImageBitmap(await (await fetch(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const w = bmp.width, h = bmp.height / 2, cv = new OffscreenCanvas(w, h * 2), g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(bmp, 0, 0); const px = g.getImageData(0, 0, w, h * 2).data, out = new Uint16Array(w * h * 4), half = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < w * h; i++) {
    const e = px[(w * h + i) * 4], f = e ? Math.pow(2, e - 136) : 0;
    for (let c = 0; c < 3; c++) out[i * 4 + c] = half((px[i * 4 + c] + 0.5) * f * (e ? 1 : 0));
    out[i * 4 + 3] = half(1);
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.flipY = false; t.needsUpdate = true;
  return t;
});
export const loadJSON = url => once('j:' + url, async () => (await fetch(url)).json());

// a PBR material from an ambientCG set built by tools/build-assets.mjs
export async function pbr(id, opts = {}) {
  const [map, normalMap, roughnessMap] = await Promise.all([loadTex(`assets/tex/${id}_c.jpg`), loadTex(`assets/tex/${id}_n.jpg`, false), loadTex(`assets/tex/${id}_r.jpg`, false)]);
  const m = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, roughness: opts.roughness ?? 1, metalness: opts.metalness ?? 0, color: opts.color ?? 0xffffff, vertexColors: !!opts.vertexColors, side: opts.side ?? THREE.FrontSide });
  if (opts.normalScale) m.normalScale.setScalar(opts.normalScale);
  return m;
}

// box with UVs in world units (tile = metres per texture repeat)
export function boxUV(w, h, d, tile = 2) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv; const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile); }
  return g;
}
export function tint(g, c) {
  const col = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
export const place = (g, x, y, z, ry = 0, rx = 0, rz = 0) => g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z));
export const strip = g => { const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) o.deleteAttribute(k); if (!o.attributes.uv) o.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(o.attributes.position.count * 2), 2)); return o; };

// instance a loaded glTF scene at many transforms: one InstancedMesh per sub-mesh
export function instanceModel(gltf, mats4, { shadow = true, scale = 1 } = {}) {
  const grp = new THREE.Group(); if (!mats4.length) return grp;
  const root = gltf.scene; root.updateMatrixWorld(true);
  const S = new THREE.Matrix4().makeScale(scale, scale, scale);
  root.traverse(o => {
    if (!o.isMesh) return;
    const im = new THREE.InstancedMesh(o.geometry, o.material, mats4.length);
    const local = new THREE.Matrix4().multiplyMatrices(S, o.matrixWorld);
    mats4.forEach((m, i) => im.setMatrixAt(i, new THREE.Matrix4().multiplyMatrices(m, local)));
    im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere();
    grp.add(im);
  });
  return grp;
}
export const mat4 = (x, y, z, ry = 0, s = 1, rx = 0, rz = 0) => new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new V3(s, s, s));

export function canvasTex(w, h, draw, { srgb = true, rep = null } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); }
  return t;
}

// add uniforms + time-based wind to a material through onBeforeCompile
export const shared = { time: { value: 0 } };
