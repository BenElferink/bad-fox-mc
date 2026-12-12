// One direction's world: sky, light, terrain, water, the road from the clubhouse lot to the water, and its foliage.
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { rng, fbm, smooth, clamp, lerp, loadTex, loadHDR, loadJSON, canvasTex, pbr, shared, isPhone, V3 } from './lib.js';
import { makeFoliage } from './foliage.js';
import { buildTown } from './town.js';

export const ROAD_W = 8;

// ---------- the road path ----------
export function makePath(ctrl, prof) {
  const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => new V3(x, 0, z)), false, 'centripetal');
  const L = curve.getLength(), N = Math.ceil(L), pts = curve.getSpacedPoints(N);
  const X = new Float32Array(N + 1), Z = new Float32Array(N + 1), TX = new Float32Array(N + 1), TZ = new Float32Array(N + 1);
  pts.forEach((p, i) => { X[i] = p.x; Z[i] = p.z; });
  for (let i = 0; i <= N; i++) { const a = Math.max(0, i - 1), b = Math.min(N, i + 1), dx = X[b] - X[a], dz = Z[b] - Z[a], l = Math.hypot(dx, dz); TX[i] = dx / l; TZ[i] = dz / l; }
  const ds = L / N;
  const rh = s => { if (s <= prof[0][0]) return prof[0][1]; for (let i = 0; i < prof.length - 1; i++) if (s <= prof[i + 1][0]) { const t = (s - prof[i][0]) / (prof[i + 1][0] - prof[i][0]); return lerp(prof[i][1], prof[i + 1][1], t * t * (3 - 2 * t)); } return prof[prof.length - 1][1]; };
  // spatial grid for nearest queries
  const C = 32, grid = new Map(), key = (i, j) => i * 100003 + j;
  for (let i = 0; i <= N; i++) { const k = key(Math.floor(X[i] / C), Math.floor(Z[i] / C)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
  function nearest(x, z, R = 3) {
    const ci = Math.floor(x / C), cj = Math.floor(z / C); let best = 1e9, bi = -1;
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { const l = grid.get(key(ci + a, cj + b)); if (l) for (const i of l) { const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; if (d < best) { best = d; bi = i; } } }
    if (bi < 0) return { d: 1e4, i: -1, s: 0, side: 0 };
    const side = Math.sign((x - X[bi]) * -TZ[bi] + (z - Z[bi]) * TX[bi]);
    return { d: Math.sqrt(best), i: bi, s: bi * ds, side };
  }
  const at = s => { const i = clamp(Math.round(s / ds), 0, N); return { x: X[i], z: Z[i], tx: TX[i], tz: TZ[i], y: rh(s), i }; };
  return { L, N, ds, X, Z, TX, TZ, rh, nearest, at };
}

// ---------- terrain ----------
const LOT = { x0: -34, x1: 34, z0: -22, z1: 46 };
function heightFn(cfg, path) {
  const [amp, big] = cfg.hills, wm = cfg.water.mask.bind(cfg.water);
  const terr = v => { if (!cfg.terrace) return v; const st = cfg.terrace, k = v / st, f = k - Math.floor(k); return (Math.floor(k) + smooth(0.55, 0.95, f)) * st; };
  // keep the ground under the waterfront slab (town.js) below its top, or grass pokes through it
  const e = path.at(path.L), pad = { marina: [76, e.z - 22, e.z + 2], quay: [181, e.z - 15, e.z + 3] }[cfg.front];
  return (x, z) => {
    const h = height(x, z);
    if (!pad) return h;
    const out = Math.hypot(Math.max(Math.abs(x - e.x) - pad[0], 0), Math.max(pad[1] - z, 0, z - pad[2]));
    return lerp(Math.min(h, e.y - 0.4), h, smooth(0, 4, out));
  };
  function height(x, z) {
    const n = path.nearest(x, z);
    const lotD = Math.hypot(Math.max(LOT.x0 - x, 0, x - LOT.x1), Math.max(LOT.z0 - z, 0, z - LOT.z1));
    let d = n.d, s = n.s; if (lotD < d) { d = lotD; s = 0; }
    const flatR = s < cfg.zones.hood ? cfg.hoodW : s > cfg.zones.woods ? cfg.frontW : 8.5;
    const base = lerp(path.rh(s), 2, smooth(50, 95, d));
    const r = Math.hypot(x, z + 300);
    const hills = fbm(x * 0.0065 + 3, z * 0.0065, 5) * amp + terr(Math.max(0, fbm(x * 0.0019 + 11, z * 0.0019 - 4, 4) - 0.38) * big * 1.6) * smooth(80, 260, d) + smooth(500, 900, r) * big * 0.5;
    const t = smooth(flatR, flatR + 55, d);
    let h = base + t * (hills - amp * 0.35);
    // sink the road corridor a little: the terrain grid is ~7 m, so on climbs its triangles bulge above the 4 cm road lift
    if (n.d <= lotD) h -= 0.3 * (1 - smooth(ROAD_W / 2 + 3, ROAD_W / 2 + 7, n.d));
    const w = wm(x, z);
    if (w > 0) h = lerp(h, -6 - fbm(x * 0.02, z * 0.02, 2) * 3, smooth(0, 1, w));
    return h;
  }
}

function noiseTex() {
  return canvasTex(256, 256, (g, w, h) => { const im = g.createImageData(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = fbm(x / 32, y / 32, 4) * 255; const i = (y * w + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } g.putImageData(im, 0, 0); }, { srgb: false, rep: [1, 1] });
}

async function buildTerrain(cfg, path, H) {
  const SIZE = 2200, SEG = isPhone ? 240 : 320;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG); geo.rotateX(-Math.PI / 2); geo.translate(0, 0, -320);
  const p = geo.attributes.position, n = p.count, hs = new Float32Array(n);
  for (let i = 0; i < n; i++) { const h = H(p.getX(i), p.getZ(i)); p.setY(i, h); hs[i] = h; }
  geo.computeVertexNormals();
  const nm = geo.attributes.normal, W = new Float32Array(n * 4), wm = cfg.water.mask.bind(cfg.water);
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), z = p.getZ(i), h = hs[i], ny = nm.getY(i);
    const nr = path.nearest(x, z, 1);
    let rock = smooth(0.9, 0.74, ny); if (cfg.terrace) rock = Math.max(rock, smooth(0.95, 0.85, ny));
    let shore = wm(x, z); for (const [ox, oz] of [[24, 0], [-24, 0], [0, 24], [0, -24], [17, 17], [-17, -17], [17, -17], [-17, 17]]) shore = Math.max(shore, wm(x + ox, z + oz) * 0.9);
    const sand = cfg.key === 'mill' ? smooth(1.2, -0.5, h) * 0.9 : clamp(smooth(0.05, 0.6, shore) * smooth(3.5, 1.2, h) + smooth(0.2, -0.6, h), 0, 1) * (1 - rock);
    const dirt = clamp(smooth(9, 5, nr.d) * 0.9 + smooth(0.58, 0.72, fbm(x * 0.02, z * 0.02, 3)) * 0.8, 0, 1) * (1 - rock);
    const grass = Math.max(0.02, 1 - rock - sand - dirt);
    W.set([grass, dirt, rock, sand], i * 4);
  }
  geo.setAttribute('aW', new THREE.BufferAttribute(W, 4));
  const ids = cfg.ground;
  const cols = await Promise.all(ids.map(id => loadTex(`assets/tex/${id}_c.jpg`)));
  const [nA, nR] = await Promise.all([loadTex(`assets/tex/${ids[0]}_n.jpg`, false), loadTex(`assets/tex/${ids[2]}_n.jpg`, false)]);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0 });
  const noise = noiseTex();
  const tints = cfg.groundTint.map(t => new THREE.Vector3(...t));
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { t0: { value: cols[0] }, t1: { value: cols[1] }, t2: { value: cols[2] }, t3: { value: cols[3] }, nA: { value: nA }, nR: { value: nR }, tNoise: { value: noise }, tint: { value: tints } });
    sh.vertexShader = 'attribute vec4 aW; varying vec4 vW; varying vec3 vWp; varying vec3 vWn;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vW = aW; vWp = (modelMatrix * vec4(transformed, 1.0)).xyz; vWn = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = `uniform sampler2D t0, t1, t2, t3, nA, nR, tNoise; uniform vec3 tint[4]; varying vec4 vW; varying vec3 vWp; varying vec3 vWn;
      vec3 tri(sampler2D t, vec2 p) { return mix(texture2D(t, p * 0.22).rgb, texture2D(t, p * 0.037 + 0.31).rgb, 0.42); }
      vec4 wts;\n` + sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec2 p = vWp.xz;
        float nz = texture2D(tNoise, p * 0.006).r, nz2 = texture2D(tNoise, p * 0.031).r;
        wts = vW; wts.y *= 0.5 + nz * 1.2; wts.w *= 0.7 + nz2 * 0.7; wts.x *= 1.25 - nz * 0.5;
        // per-vertex weights are ~7 m apart: jitter the sand and dirt edges per pixel so they don't follow the triangle grid
        float j = texture2D(tNoise, p * 0.083 + 0.17).r * 0.6 + texture2D(tNoise, p * 0.019 + 0.53).r * 0.4 - 0.5;
        wts.w = smoothstep(0.2, 0.8, wts.w + j * 0.6); wts.y = smoothstep(0.15, 0.85, wts.y - j * 0.5);
        wts = max(wts, 0.0); wts = pow(wts, vec4(1.6)); wts /= dot(wts, vec4(1.0)) + 1e-4;
        vec3 col = tri(t0, p) * tint[0] * wts.x + tri(t1, p) * tint[1] * wts.y + tri(t2, p * 0.5) * tint[2] * wts.z + tri(t3, p) * tint[3] * wts.w;
        col *= 0.82 + nz2 * 0.36;
        diffuseColor.rgb *= col;`)
      .replace('#include <normal_fragment_maps>', `
        {
          vec3 g = normalize(vWn);
          vec3 na = texture2D(nA, vWp.xz * 0.22).xyz * 2.0 - 1.0, nr = texture2D(nR, vWp.xz * 0.11).xyz * 2.0 - 1.0;
          vec3 nn = normalize(mix(na, nr, wts.z) * vec3(0.9, 0.9, 1.0));
          vec3 T = normalize(vec3(1.0, 0.0, 0.0) - g * g.x), B = cross(T, g);
          vec3 wn = normalize(T * nn.x + B * nn.y + g * nn.z);
          normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
        }`);
  };
  const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true;
  // bilinear height lookup that matches the mesh
  const step = SIZE / SEG, ox = -SIZE / 2, oz = -SIZE / 2 - 320;
  const heightAt = (x, z) => {
    const fx = clamp((x - ox) / step, 0, SEG - 1e-3), fz = clamp((z - oz) / step, 0, SEG - 1e-3), i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = hs[j * (SEG + 1) + i], b = hs[j * (SEG + 1) + i + 1], c = hs[(j + 1) * (SEG + 1) + i], d = hs[(j + 1) * (SEG + 1) + i + 1];
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  const weightAt = (x, z) => { const fx = Math.round((x - ox) / step), fz = Math.round((z - oz) / step); const i = (clamp(fz, 0, SEG) * (SEG + 1) + clamp(fx, 0, SEG)) * 4; return [W[i], W[i + 1], W[i + 2], W[i + 3]]; };
  return { mesh, heightAt, weightAt };
}

// ---------- road ribbons ----------
// profile: list of [offset, dy] across the road; uv.x across, uv.y along (metres / tile)
function sweep(path, s0, s1, profile, tile = 8, yOff = 0.04) {
  const i0 = Math.max(0, Math.floor(s0 / path.ds)), i1 = Math.min(path.N, Math.ceil(s1 / path.ds));
  const cols = profile.length, rows = i1 - i0 + 1, pos = new Float32Array(rows * cols * 3), uv = new Float32Array(rows * cols * 2), idx = [];
  let across = [0]; for (let k = 1; k < cols; k++) across.push(across[k - 1] + Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]));
  for (let r = 0; r < rows; r++) {
    const i = i0 + r, x = path.X[i], z = path.Z[i], nx = -path.TZ[i], nz = path.TX[i], y = path.rh(i * path.ds) + yOff;
    for (let k = 0; k < cols; k++) { const [o, dy] = profile[k], v = (r * cols + k); pos.set([x + nx * o, y + dy, z + nz * o], v * 3); uv.set([across[k] / (profile.uvW || across[cols - 1]), i * path.ds / tile], v * 2); }
    if (r) for (let k = 0; k < cols - 1; k++) { const a = (r - 1) * cols + k, b = a + 1, c = a + cols, d = c + 1; idx.push(a, b, c, b, d, c); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function roadMaterial(m, cfg) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      {
        vec2 ru = vMapUv; float u = ru.x / ${(1 / 1).toFixed(1)};
        float edge = smoothstep(0.035, 0.03, abs(u - 0.06)) + smoothstep(0.035, 0.03, abs(u - 0.94));
        float dash = step(0.5, fract(ru.y * 0.5));
        float mid = smoothstep(0.022, 0.016, abs(u - 0.488)) + smoothstep(0.022, 0.016, abs(u - 0.512));
        vec3 paint = ${cfg.key === 'mill' ? 'vec3(0.85, 0.83, 0.76)' : 'vec3(0.86, 0.66, 0.2)'};
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.8, 0.76), clamp(edge, 0.0, 1.0) * 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, paint, clamp(mid * ${cfg.key === 'mill' ? 'dash' : '1.0'}, 0.0, 1.0) * 0.85);
        diffuseColor.rgb *= 0.9 + 0.2 * smoothstep(0.3, 0.0, abs(u - 0.27)) * 0.0;
      }`);
  };
  return m;
}

// ---------- water ----------
function waterNormals() {
  const S = 256, hgt = new Float32Array(S * S), R = rng(4), waves = [];
  for (let k = 0; k < 48; k++) { const f = R.range(3, 26), a = R() * 6.2832; waves.push([Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f), R() * 6.28, 1 / f]); }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let h = 0; for (const [a, b, ph, w] of waves) h += Math.sin((a * x + b * y) / S * 6.2832 + ph) * w; hgt[y * S + x] = h; }
  return canvasTex(S, S, (g) => {
    const im = g.createImageData(S, S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const dx = hgt[y * S + (x + 1) % S] - hgt[y * S + (x + S - 1) % S], dy = hgt[((y + 1) % S) * S + x] - hgt[((y + S - 1) % S) * S + x];
      const n = new V3(-dx * 2.2, -dy * 2.2, 1).normalize(), i = (y * S + x) * 4;
      im.data[i] = (n.x * 0.5 + 0.5) * 255; im.data[i + 1] = (n.y * 0.5 + 0.5) * 255; im.data[i + 2] = (n.z * 0.5 + 0.5) * 255; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, { srgb: false, rep: [1, 1] });
}

// ---------- sky ----------
function skyDome(tex, meta, rot, intensity, fogColor, skyTint) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, k: { value: meta.k }, crop: { value: meta.crop }, rot: { value: rot }, inten: { value: intensity }, fogc: { value: new THREE.Color(fogColor) }, tintc: { value: new THREE.Color(...(skyTint || [1, 1, 1])) } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p; }',
    fragmentShader: `uniform sampler2D map; uniform float k, crop, rot, inten; uniform vec3 fogc, tintc; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float c = cos(rot), s = sin(rot); d = vec3(d.x * c + d.z * s, d.y, -d.x * s + d.z * c);
        float u = atan(d.z, d.x) / 6.2831853 + 0.5; float el = asin(clamp(d.y, -1.0, 1.0)); float vt = 0.5 - el / 3.14159265;
        float tv = clamp(vt / crop, 0.0, 0.999);
        vec3 l = texture2D(map, vec2(u, 1.0 - tv)).rgb; l = min(l, vec3(0.995));
        vec3 L = l / (1.0 - l) / k * inten * tintc;
        L = mix(L, fogc, smoothstep(0.06, -0.02, d.y) * 0.85);
        gl_FragColor = vec4(L, 1.0);
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24), mat); m.frustumCulled = false; m.renderOrder = -10;
  return m;
}

export async function buildWorld(cfg, ctx) {
  const { renderer, camera } = ctx;
  const scene = new THREE.Scene();
  const R = rng(cfg.key.length * 977 + 13);
  const path = makePath(cfg.path, cfg.prof);
  const H = heightFn(cfg, path);

  // sky + light
  const meta = (await loadJSON('assets/sky/sky.json'))[cfg.sky];
  const skyTex = await loadTex(`assets/sky/${cfg.sky}.jpg`, true, false); skyTex.wrapS = THREE.RepeatWrapping;
  const srcAz = Math.atan2(meta.sun[2], meta.sun[0]), rot = srcAz - cfg.sunAz * Math.PI / 180;
  const fogColor = new THREE.Color(cfg.fog.color);
  scene.add(skyDome(skyTex, meta, rot, cfg.skyI, fogColor, cfg.skyTint));
  scene.fog = new THREE.FogExp2(fogColor, cfg.fog.density);
  const hdr = await loadHDR(`assets/sky/${cfg.sky}_1k.png`); hdr.mapping = THREE.EquirectangularReflectionMapping;
  const pm = new THREE.PMREMGenerator(renderer); const env = pm.fromEquirectangular(hdr).texture; pm.dispose();
  scene.environment = env; scene.environmentIntensity = cfg.envI; scene.environmentRotation.y = -rot;
  const el = Math.asin(meta.sun[1]), az = cfg.sunAz * Math.PI / 180;
  const sunDir = new V3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
  // keep the key light a little higher than the real sun so faces and streets are lit
  const keyDir = sunDir.clone(); keyDir.y = Math.max(keyDir.y, 0.32); keyDir.normalize();
  const sun = new THREE.DirectionalLight(cfg.sunTint, cfg.sunI); sun.castShadow = true;
  const SM = isPhone ? 1024 : 2048; sun.shadow.mapSize.set(SM, SM);
  Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 400 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04; scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(cfg.hemi[0], cfg.hemi[1], cfg.hemi[2]));
  const followSun = (focus) => {
    const tx = Math.round(focus.x / 2) * 2, tz = Math.round(focus.z / 2) * 2;
    sun.target.position.set(tx, focus.y, tz); sun.position.set(tx + keyDir.x * 200, focus.y + keyDir.y * 200, tz + keyDir.z * 200);
  };

  // terrain
  const terrain = await buildTerrain(cfg, path, H); scene.add(terrain.mesh);
  const hAt = terrain.heightAt;

  // water
  let water = null;
  {
    const geo = new THREE.PlaneGeometry(6000, 6000);
    water = new Water(geo, { textureWidth: isPhone ? 512 : 1024, textureHeight: isPhone ? 512 : 1024, waterNormals: waterNormals(), sunDirection: sunDir.clone(), sunColor: new THREE.Color(cfg.sunTint).multiplyScalar(cfg.key === 'mill' ? 0.6 : 1.2), waterColor: cfg.water.color, distortionScale: cfg.key === 'mill' ? 1.6 : 2.6, fog: true });
    water.rotation.x = -Math.PI / 2; water.position.y = cfg.water.level; water.material.uniforms.size.value = 2.2;
    water.material.uniforms.normalSampler.value.wrapS = water.material.uniforms.normalSampler.value.wrapT = THREE.RepeatWrapping;
    scene.add(water);
  }

  // road, sidewalks, lot
  const [roadM, walkM, lotM] = await Promise.all([pbr(cfg.road), pbr(cfg.walk, { color: cfg.walkTint ?? 0xc4beb2 }), pbr(cfg.lot)]);
  for (const m of [roadM, walkM, lotM]) { m.roughnessMap = null; m.roughness = 0.93; }
  roadM.color.set(cfg.roadTint ?? 0xcfcfcf);
  roadMaterial(roadM, cfg);
  const half = ROAD_W / 2;
  const road = new THREE.Mesh(sweep(path, 0, path.L, [[-half, 0], [half, 0]], 5), roadM); road.receiveShadow = true; scene.add(road);
  const walkProf = side => { const a = side * (half), b = side * (half + 0.02), c = side * (half + 2.6), d = side * (half + 2.9); const p = side > 0 ? [[a, 0], [b, 0.16], [c, 0.16], [d, -0.25]] : [[d, -0.25], [c, 0.16], [b, 0.16], [a, 0]]; p.uvW = 3; return p; };
  const walks = [];
  for (const side of [-1, 1]) {
    walks.push(sweep(path, 8, cfg.zones.hood, walkProf(side), 3, 0.04));
    walks.push(sweep(path, cfg.zones.woods - 10, path.L, walkProf(side), 3, 0.04));
  }
  const walk = new THREE.Mesh((await import('three/addons/utils/BufferGeometryUtils.js')).mergeGeometries(walks), walkM); walk.receiveShadow = true; walk.castShadow = false; scene.add(walk);
  // shoulders through the woods: a gravel verge
  const y0 = path.rh(0);
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(LOT.x1 - LOT.x0 - 8, 46, 1, 1), lotM);
  lot.material = lotM.clone(); lot.material.map = lotM.map.clone(); lot.material.map.repeat.set(7, 5); lot.material.normalMap = lotM.normalMap.clone(); lot.material.normalMap.repeat.set(7, 5);
  lot.rotation.x = -Math.PI / 2; lot.position.set(0, y0 + 0.045, 9); lot.receiveShadow = true; scene.add(lot);

  // town, clubhouse, waterfront and street furniture
  const colliders = [];
  const town = await buildTown(cfg, { scene, path, hAt, R, colliders, y0, ROAD_W, renderer, camera, LOT });

  // foliage
  const fol = await makeFoliage({ ...cfg, camRef: camera });
  const trees = [], wm = cfg.water.mask.bind(cfg.water);
  const free = (x, z, r) => !town.blocked(x, z, r);
  const add = (k, x, z, s = 1, sink = 0.1) => { const y = hAt(x, z); if (y < 0.3 || wm(x, z) > 0.02) return false; trees.push([k, x, y - sink, z, R() * 6.28, s]); return true; };
  // street trees through the hood
  for (let s = 30; s < cfg.zones.hood - 5; s += R.range(16, 26)) for (const side of [-1, 1]) {
    if (R() < 0.25) continue;
    const a = path.at(s), o = side * (half + 2.6), x = a.x - a.tz * o, z = a.z + a.tx * o;
    if (free(x, z, 1.2)) add(cfg.street, x, z, R.range(0.8, 1.05), -0.12);
  }
  // the woods along the middle of the ride and over the hills
  const woodsN = isPhone ? 950 : 2600;
  for (let k = 0, tries = 0; k < woodsN && tries < woodsN * 6; tries++) {
    const s = R.range(cfg.zones.hood - 30, cfg.zones.woods + 30), a = path.at(s), side = R() < 0.5 ? -1 : 1;
    const o = side * (half + 5 + Math.pow(R(), 1.6) * 150), x = a.x - a.tz * o + R.range(-8, 8), z = a.z + a.tx * o + R.range(-8, 8);
    if (path.nearest(x, z, 1).d < half + 4.5 || !free(x, z, 3)) continue;
    const w = terrain.weightAt(x, z); if (w[2] > 0.55 && cfg.key !== 'desert') continue;
    if (add(R.pick(cfg.woods), x, z, R.range(0.75, 1.25))) k++;
  }
  // scattered over the rest of the land, to fill the hills
  const farN = isPhone ? 380 : 1600;
  for (let k = 0, tries = 0; k < farN && tries < farN * 5; tries++) {
    const x = R.range(-900, 900), z = R.range(-1300, 600);
    const n = path.nearest(x, z, 1); if (n.d < 30 && n.i >= 0) continue; if (!free(x, z, 3)) continue;
    const w = terrain.weightAt(x, z); if (w[2] > 0.5 && cfg.key !== 'desert') continue;
    if (add(R.pick(cfg.woods), x, z, R.range(0.8, 1.3))) k++;
  }
  // shrubs near the road
  for (let k = 0; k < (isPhone ? 250 : 600); k++) {
    const s = R.range(20, path.L), a = path.at(s), side = R() < 0.5 ? -1 : 1, o = side * (half + R.range(4, 40)), x = a.x - a.tz * o, z = a.z + a.tx * o;
    if (path.nearest(x, z, 1).d > half + 3.5 && free(x, z, 1)) add('shrub', x, z, R.range(0.6, 1.3), 0.2);
  }
  scene.add(fol.build(trees));
  // trunks near the road are solid
  for (const t of trees) if (t[0] !== 'shrub' && path.nearest(t[1], t[3], 1).d < 40) colliders.push({ x: t[1], z: t[3], r: 0.45 });

  // grass clumps along the ride
  const gp = [], GN = (isPhone ? 6500 : 26000) * (cfg.grassSparse ? 0.35 : 1);
  for (let k = 0, tries = 0; k < GN && tries < GN * 4; tries++) {
    const s = R.range(-10, path.L), a = path.at(Math.max(0, s)), side = R() < 0.5 ? -1 : 1, o = side * (half + 1 + Math.pow(R(), 1.3) * 55);
    let x = a.x - a.tz * o + R.range(-3, 3), z = a.z + a.tx * o + R.range(-3, 3);
    if (s < 0) { x = R.range(-60, 60); z = R.range(-30, 70); }
    if (path.nearest(x, z, 1).d < half + (s < cfg.zones.hood || s > cfg.zones.woods ? 4 : 0.8) || !free(x, z, 0.5)) continue;
    const w = terrain.weightAt(x, z); if (w[0] < 0.35 && !(cfg.grassSparse && w[1] + w[0] > 0.4)) continue;
    const y = hAt(x, z); if (y < 0.4) continue;
    gp.push([x, y - 0.03, z, R() * 6.28, R.range(0.7, 1.4)]); k++;
  }
  scene.add(fol.grass(gp));

  const tick = (dt, t, focus) => {
    if (water) water.material.uniforms.time.value = t * 0.35;
    followSun(focus);
    town.update?.(dt, t);
  };
  followSun(new V3());
  return { scene, path, hAt, colliders, sunDir, keyDir, tick, town, cfg, water, sun, y0 };
}
