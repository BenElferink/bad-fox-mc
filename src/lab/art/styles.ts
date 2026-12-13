// The four art styles. Each turns the corners' surfaces into its own materials, re-skins the foxes, bikes and props,
// lights the scene and sets up its own post-processing (three.js TSL RenderPipeline: runs on WebGPU and on the
// WebGL2 fallback alike).
//   Grit: grounded PBR. Scanned CC0 materials, an HDR sky, ambient occlusion, bloom, AgX, a filmic grade.
//   Ink:  graphic novel. Three-tone cel shading, ink outlines from depth and normals, halftone shadows, flat skies.
//   Toy:  soft stylised. Bevelled shapes, saturated painted colours, soft light and deep AO, tilt-shift focus.
//   Sunlit: Grit's world on a clear, warm day. The same materials and detail under a high sun and a blue sky, with
//         Toy's greens and turquoise water and a brighter, saturated grade.
import * as THREE from 'three/webgpu';
type V2 = THREE.Node<'vec2'>;
import {
  abs, color as tslColor, dot, fog, materialColor, normalWorld, vertexColor, float, fract, hash, luminance, max, mix, mrt, mx_noise_float, normalView, output, pass, perspectiveDepthToViewZ,
  positionView, positionWorld, positionWorldDirection, renderOutput, texture, screenCoordinate, screenSize, screenUV, smoothstep, time, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { sky, textureSet, type TexSet } from './assets';
import { fbm } from './nature';
import type { District } from './corners';
import type { Surface } from './kit';

export type StyleId = 'grit' | 'sunlit' | 'toy' | 'ink';
export type Tier = 'desktop' | 'phone';

export interface Style {
  id: StyleId;
  name: string;
  blurb: string;
  /** the light the style puts on every district, in place of the district's own (info panel) */
  light?: string;
  /** bevel radius for the kit's boxes */
  round: number;
  /** load what materials need (textures) before the corner is built */
  prepare: (surfaces: Surface[], d: District) => Promise<void>;
  /** the material of a kit surface */
  material: (s: Surface, d: District) => THREE.Material;
  /** re-skin a fox, bike or prop mesh (its original material is in userData.orig) */
  skin: (m: THREE.Mesh) => void;
  /** lights, sky, fog and the post-processing chain */
  stage: (ctx: StageCtx) => Promise<THREE.RenderPipeline>;
}

export interface StageCtx {
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  d: District;
  tier: Tier;
  lights: THREE.Group;
}

const sunDir = (d: District) => {
  const az = THREE.MathUtils.degToRad(d.sun.az), el = THREE.MathUtils.degToRad(d.sun.el);
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
};

function sun(ctx: StageCtx, { color, i, radius, size }: { color: string; i: number; radius: number; size: number }) {
  const s = new THREE.DirectionalLight(color, i);
  s.position.copy(sunDir(ctx.d).multiplyScalar(80));
  s.castShadow = true;
  s.shadow.mapSize.set(size, size);
  const c = s.shadow.camera;
  c.left = -34; c.right = 34; c.top = 34; c.bottom = -34; c.near = 1; c.far = 220;
  s.shadow.bias = -0.0004;
  s.shadow.normalBias = 0.03;
  s.shadow.radius = radius;
  s.target.position.set(-6, 0, -6);
  ctx.lights.add(s, s.target);
  return s;
}

function pointLights(ctx: StageCtx, scale: number, lights: { pos: [number, number, number]; color: string; i: number; dist: number }[]) {
  for (const l of lights) {
    const p = new THREE.PointLight(l.color, l.i * scale, l.dist, 2);
    p.position.set(...l.pos);
    ctx.lights.add(p);
  }
}
export const CORNER_LIGHTS: { current: { pos: [number, number, number]; color: string; i: number; dist: number }[] } = { current: [] };

const cache = <K extends object, V>() => new WeakMap<K, V>();
const original = (m: THREE.Mesh) => (m.userData.orig ??= m.material) as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[];
const each = (mat: THREE.Material | THREE.Material[], f: (m: THREE.MeshStandardMaterial) => THREE.Material) =>
  Array.isArray(mat) ? mat.map((m) => f(m as THREE.MeshStandardMaterial)) : f(mat as THREE.MeshStandardMaterial);

/** a colour pushed toward richer saturation and a touch brighter (Toy) */
const toyColour = (hex: string, sat = 1.3, light = 1.06) => {
  const c = new THREE.Color(hex), hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  return new THREE.Color().setHSL(hsl.h, Math.min(1, hsl.s * sat + 0.04), Math.min(0.92, hsl.l * light));
};

/** the sky image and its lighting turned about y so its sun sits where the district's sun is */
const turnSky = (scene: THREE.Scene, d: District) => {
  const r = THREE.MathUtils.degToRad(d.skyTurn);
  scene.backgroundRotation.set(0, r, 0);
  scene.environmentRotation.set(0, r, 0);
};

/** terrain colour: its vertex colours, with rock strata in bands up the steep faces */
function terrainColor(s: Surface) {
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

/** materials every style shares: banks of mist */
function common(s: Surface): THREE.Material | null {
  if (s.mist) return new THREE.MeshBasicMaterial({ color: s.color, map: s.map, transparent: true, opacity: s.opacity ?? 0.6, depthWrite: false, fog: true });
  return null;
}

/** a tiling ripple normal map for water (built once) */
let ripples: THREE.Texture | null = null;
function rippleMap() {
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

// ---------------------------------------------------------------- Grit

const texCache = new Map<string, TexSet>();
const tiled = (t: THREE.Texture, tile: number) => {
  const c = t.clone();
  c.repeat.set(1 / tile, 1 / tile);
  c.needsUpdate = true;
  return c;
};

const grit: Style = {
  id: 'grit', name: 'Grit', round: 0,
  blurb: 'Grounded and cinematic: scanned CC0 materials, real skies, soft contact shadows, wet streets, a filmic grade.',
  async prepare(surfaces) {
    const ids = [...new Set(surfaces.map((s) => s.tex).filter(Boolean) as string[])];
    await Promise.all(ids.map(async (id) => texCache.set(id, await textureSet(id))));
  },
  material(s) {
    const c = common(s);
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
    if (s.vcol) m.colorNode = terrainColor(s);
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
  },
  skin() { /* PBR as authored */ },
  async stage(ctx) {
    const { renderer, scene, camera, d, tier } = ctx;
    const { light, back } = await sky(d.sky);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(light).texture;
    pmrem.dispose();
    scene.environmentIntensity = d.env * 0.55;
    scene.background = back;
    scene.backgroundIntensity = 1.35;
    turnSky(scene, d);
    scene.fog = new THREE.FogExp2(d.fog[0], d.fog[1] * 0.4);
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = d.exposure;
    sun(ctx, { color: d.sun.color, i: d.sun.i * 1.3, radius: 3, size: tier === 'phone' ? 1024 : 2048 });
    ctx.lights.add(new THREE.HemisphereLight(d.hemi[0], d.hemi[1], d.hemi[2] * 0.3));
    pointLights(ctx, 1, CORNER_LIGHTS.current);

    const scenePass = pass(scene, camera);
    scenePass.setMRT(mrt({ output, normal: normalView }));
    const color = scenePass.getTextureNode('output');
    const aoPass = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), camera);
    aoPass.resolutionScale = tier === 'phone' ? 0.5 : 0.75;
    aoPass.radius.value = 0.6;
    aoPass.distanceExponent.value = 1.4;
    aoPass.thickness.value = 1.2;
    const occ = aoPass.getTextureNode().sample(screenUV).r;
    const lit = color.rgb.mul(mix(float(1), occ, 0.85));
    const glow = bloom(color, 0.12, 0.3, 1.1);
    const hdr = vec4(lit.add(glow.rgb), 1);
    const toned = renderOutput(hdr);
    // filmic grade: cool shadows, warm highlights, a soft vignette and a little grain
    const punch = toned.rgb.sub(0.5).mul(1.14).add(0.5).max(0);
    const l = luminance(punch);
    const sat = mix(vec3(l), punch, 1.12);
    const graded = mix(sat.mul(vec3(0.94, 1.0, 1.06)), sat.mul(vec3(1.05, 1.0, 0.93)), smoothstep(0.25, 0.75, l));
    const v = float(1).sub(smoothstep(0.45, 1.05, screenUV.sub(0.5).length().mul(1.35)).mul(0.32));
    const px0 = screenCoordinate.xy.floor();
    const grain = hash(px0.x.add(px0.y.mul(1973)).add(fract(time).mul(7919))).sub(0.5).mul(0.03);
    const pipe = new THREE.RenderPipeline(renderer);
    pipe.outputColorTransform = false;
    pipe.outputNode = fxaa(vec4(graded.mul(v).add(grain), 1));
    return pipe;
  },
};

// ---------------------------------------------------------------- Ink

function rampTex(steps: number[]) {
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((v, i) => data.set([v, v, v, 255], i * 4));
  const t = new THREE.DataTexture(data, steps.length, 1);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}
const RAMP = rampTex([150, 208, 255]);
const inkSkin = cache<THREE.Material, THREE.Material>();

const ink: Style = {
  id: 'ink', name: 'Ink', round: 0,
  blurb: 'Graphic novel: three-tone cel shading, hand-inked outlines, halftone shadows and flat poster skies.',
  async prepare() {},
  material(s, d) {
    const c = common(s);
    if (c) return c;
    if (s.cut) return new THREE.MeshToonMaterial({ map: s.map, gradientMap: RAMP, alphaTest: 0.5, side: THREE.DoubleSide });
    if (s.vcol) {
      const m = new THREE.MeshToonNodeMaterial({ gradientMap: RAMP });
      m.colorNode = terrainColor(s).mul(tslColor(new THREE.Color('#ffffff').lerp(new THREE.Color(d.paint.glow), 0.1)));
      return m;
    }
    if (s.map) return new THREE.MeshBasicMaterial({ map: s.map, transparent: true, alphaTest: 0.02 });
    if (s.glow && !s.glass) return new THREE.MeshBasicMaterial({ color: s.glow });
    if (s.glass) return new THREE.MeshToonMaterial({ color: new THREE.Color(d.paint.ink).lerp(new THREE.Color(d.paint.top), 0.35), gradientMap: RAMP });
    if (s.water) return new THREE.MeshToonMaterial({ color: new THREE.Color(d.paint.top).lerp(new THREE.Color('#1c4a5a'), 0.5), gradientMap: RAMP });
    // comic palette: every flat a little lifted toward the district's light
    return new THREE.MeshToonMaterial({ color: new THREE.Color(s.color).lerp(new THREE.Color(d.paint.glow), 0.14), gradientMap: RAMP });
  },
  skin(m) {
    m.material = each(original(m), (o) => {
      let t = inkSkin.get(o);
      if (!t) {
        const toon = new THREE.MeshToonMaterial({
          color: o.color, map: o.map ?? null, gradientMap: RAMP, transparent: o.transparent, opacity: o.opacity, alphaTest: o.alphaTest,
          alphaMap: o.alphaMap ?? null, side: o.side, emissive: o.emissive, emissiveMap: o.emissiveMap ?? null, emissiveIntensity: o.emissiveIntensity,
        });
        toon.userData.shared = true; // cached across rebuilds: never disposed
        inkSkin.set(o, (t = toon));
      }
      return t;
    });
  },
  async stage(ctx) {
    const { renderer, scene, camera, d, tier } = ctx;
    scene.environment = null;
    const fogFar = Math.min(1100, 2.4 / d.fog[1]);
    scene.fog = new THREE.Fog(d.paint.horizon, fogFar * 0.15, fogFar);
    // a poster sky: horizon glow into the zenith, with flat-shaded drifting clouds
    const y = screenUV.y.oneMinus(); // screenUV.y runs down the screen; 1 is the top
    const base = mix(mix(tslColor(new THREE.Color(d.paint.glow)), tslColor(new THREE.Color(d.paint.horizon)), smoothstep(0.3, 0.52, y)), tslColor(new THREE.Color(d.paint.top)), smoothstep(0.5, 0.92, y));
    const cl = mx_noise_float(vec3(screenUV.x.mul(3.2), y.mul(7.5), 1.7)).add(mx_noise_float(vec3(screenUV.x.mul(7), y.mul(15), 4.1)).mul(0.4));
    const skyNode = mix(base, tslColor(new THREE.Color('#ffffff').lerp(new THREE.Color(d.paint.glow), 0.25)), smoothstep(0.3, 0.36, cl).mul(smoothstep(0.55, 0.75, y)).mul(0.85));
    scene.backgroundNode = skyNode;
    scene.backgroundIntensity = 1;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    sun(ctx, { color: d.sun.color, i: Math.max(2.4, d.sun.i), radius: 1, size: tier === 'phone' ? 1024 : 2048 });
    ctx.lights.add(new THREE.HemisphereLight(d.hemi[0], d.hemi[1], 1.4));
    // a comic-book fill from opposite the sun, so faces in shade still read
    const fill = new THREE.DirectionalLight(d.paint.glow, 0.9);
    fill.position.copy(sunDir(d).multiply(new THREE.Vector3(-1, 0, -1)).setY(0.6).multiplyScalar(60));
    ctx.lights.add(fill);
    pointLights(ctx, 0.6, CORNER_LIGHTS.current);

    const scenePass = pass(scene, camera);
    scenePass.setMRT(mrt({ output, normal: normalView }));
    const color = scenePass.getTextureNode('output');
    const nrm = scenePass.getTextureNode('normal');
    const dep = scenePass.getTextureNode('depth');
    const near = uniform(camera.near), far = uniform(camera.far);
    const width = float(tier === 'phone' ? 1.6 : Math.max(1.2, renderer.getPixelRatio() * 0.9));
    const px = vec2(width.div(screenSize.x), width.div(screenSize.y));
    const zAt = (o: V2) => perspectiveDepthToViewZ(dep.sample(screenUV.add(o)).r, near, far).negate();
    const nAt = (o: V2) => nrm.sample(screenUV.add(o)).xyz;
    const ox = vec2(px.x, 0), oy = vec2(0, px.y);
    const z0 = zAt(vec2(0, 0));
    const dz = abs(zAt(ox).add(zAt(ox.negate())).sub(z0.mul(2))).add(abs(zAt(oy).add(zAt(oy.negate())).sub(z0.mul(2))));
    const depthEdge = smoothstep(0.025, 0.07, dz.div(z0));
    const n0 = nAt(vec2(0, 0));
    const nd = n0.sub(nAt(ox)).length().add(n0.sub(nAt(oy)).length()).add(n0.sub(nAt(ox.negate())).length());
    const normalEdge = smoothstep(0.45, 0.9, nd);
    // silhouettes are inked out to the horizon (mesas, headlands, hills); creases only near the camera
    const edge = max(depthEdge.mul(float(1).sub(smoothstep(600, 1300, z0))), normalEdge.mul(float(1).sub(smoothstep(60, 220, z0))));
    const toned = renderOutput(color);
    // halftone: dots grow in the shade, on a 45° screen
    const lum = luminance(toned.rgb);
    const cell = float(tier === 'phone' ? 7 : 5.5).mul(renderer.getPixelRatio());
    const sc = screenCoordinate.xy;
    const rot = vec2(sc.x.add(sc.y), sc.y.sub(sc.x)).mul(0.7071);
    const gcell = fract(rot.div(cell)).sub(0.5);
    const radius = float(1).sub(smoothstep(0.1, 0.62, lum)).mul(0.56);
    const dots = float(1).sub(smoothstep(radius.sub(0.08), radius, gcell.length()));
    const shaded = toned.rgb.mul(float(1).sub(dots.mul(0.4)));
    const scf = sc.floor();
    const paper = hash(scf.x.add(scf.y.mul(1973))).sub(0.5).mul(0.035);
    const inked = mix(shaded.add(paper), tslColor(new THREE.Color(d.paint.ink)), edge.mul(0.95));
    const pipe = new THREE.RenderPipeline(renderer);
    pipe.outputColorTransform = false;
    pipe.outputNode = fxaa(vec4(inked, 1));
    return pipe;
  },
};

// ---------------------------------------------------------------- Toy

const toySkin = cache<THREE.Material, THREE.Material>();

const toy: Style = {
  id: 'toy', name: 'Toy', round: 0.09,
  blurb: 'Soft stylised: bevelled toy-box shapes, saturated painted colour, warm soft light, deep AO and tilt-shift focus.',
  async prepare() {},
  material(s, d) {
    const c = common(s);
    if (c) return c;
    if (s.cut) return new THREE.MeshStandardNodeMaterial({ map: s.map, roughness: 0.7, alphaTest: 0.5, side: THREE.DoubleSide });
    if (s.vcol) {
      const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 });
      const c = terrainColor(s);
      m.colorNode = mix(vec3(luminance(c)), c, 1.1);
      return m;
    }
    if (s.map) {
      const m = new THREE.MeshStandardNodeMaterial({ map: s.map, roughness: 0.55, transparent: true, alphaTest: 0.02 });
      if (s.glow) { m.emissiveMap = s.map; m.emissive = new THREE.Color(s.glow); m.emissiveIntensity = (s.glowI ?? 1) * 0.8; }
      return m;
    }
    if (s.glow && !s.glass) return new THREE.MeshStandardNodeMaterial({ color: s.glow, emissive: s.glow, emissiveIntensity: (s.glowI ?? 1) * 0.7 });
    if (s.glass) return new THREE.MeshStandardNodeMaterial({ color: toyColour(d.paint.top, 1.2, 1.35), roughness: 0.12, metalness: 0.2 });
    if (s.water) return new THREE.MeshStandardNodeMaterial({ color: toyColour('#2f9fb0', 1.1, 1), roughness: 0.1, normalMap: rippleMap(), normalScale: new THREE.Vector2(0.35, 0.35) });
    const m = new THREE.MeshStandardNodeMaterial({ color: toyColour(s.color), roughness: 0.62, metalness: 0 });
    // painted: a gentle gradient up each building, darker at the foot
    m.colorNode = materialColor.mul(mix(float(0.84), float(1.06), smoothstep(0, 9, positionWorld.y)));
    return m;
  },
  skin(m) {
    m.material = each(original(m), (o) => {
      let t = toySkin.get(o);
      if (!t) {
        const s = o.clone() as THREE.MeshStandardMaterial;
        s.roughness = Math.max(0.45, o.roughness ?? 0.5);
        s.envMapIntensity = 0.7;
        s.userData.shared = true;
        toySkin.set(o, (t = s));
      }
      return t;
    });
  },
  async stage(ctx) {
    const { renderer, scene, camera, d, tier } = ctx;
    const { light } = await sky(d.sky);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(light).texture;
    pmrem.dispose();
    scene.environmentIntensity = d.env * 0.6;
    turnSky(scene, d);
    const far = Math.min(1100, 2.6 / d.fog[1]);
    scene.fog = new THREE.Fog(toyColour(d.paint.horizon, 1.1, 1.05), far * 0.18, far);
    // a painted sky in screen space (as Ink's): a saturated gradient from the horizon glow up, with soft round clouds
    const h = screenUV.y.oneMinus();
    const cl = mx_noise_float(vec3(screenUV.x.mul(2.4).add(time.mul(0.003)), h.mul(5), 3.3)).add(mx_noise_float(vec3(screenUV.x.mul(6), h.mul(12), 7.7)).mul(0.35));
    const clouds = smoothstep(0.18, 0.42, cl).mul(smoothstep(0.55, 0.78, h)).mul(0.8);
    const skyNode = mix(mix(tslColor(toyColour(d.paint.glow, 1.15, 1)), tslColor(toyColour(d.paint.horizon, 1.2, 1)), smoothstep(0.32, 0.5, h)), tslColor(toyColour(d.paint.top, 1.35, 1.0)), smoothstep(0.45, 0.9, h));
    scene.backgroundNode = mix(skyNode, vec3(1, 0.99, 0.97), clouds);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = d.exposure * 1.05;
    sun(ctx, { color: toyColour(d.sun.color, 1.1, 1.05).getStyle(), i: Math.max(2.6, d.sun.i * 1.05), radius: 6, size: tier === 'phone' ? 1024 : 2048 });
    ctx.lights.add(new THREE.HemisphereLight(toyColour(d.hemi[0], 1.2, 1.05), toyColour(d.hemi[1], 1.2, 1.1), Math.max(0.9, d.hemi[2] * 1.6)));
    pointLights(ctx, 0.8, CORNER_LIGHTS.current);

    const scenePass = pass(scene, camera);
    scenePass.setMRT(mrt({ output, normal: normalView }));
    const color = scenePass.getTextureNode('output');
    const aoPass = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), camera);
    aoPass.resolutionScale = tier === 'phone' ? 0.5 : 0.75;
    aoPass.radius.value = 1.1;
    aoPass.distanceExponent.value = 1.1;
    aoPass.scale.value = 1.3;
    const occ = aoPass.getTextureNode().sample(screenUV).r;
    const lit = color.rgb.mul(mix(float(1), occ, 0.95));
    const glow = bloom(color, 0.16, 0.35, 1.0);
    const toned = renderOutput(vec4(lit.add(glow.rgb), 1));
    const l = luminance(toned.rgb);
    const rich = mix(vec3(l), toned.rgb, 1.18).mul(vec3(1.03, 1.0, 0.96));
    let out: ReturnType<typeof vec4> = vec4(rich, 1);
    if (tier !== 'phone') {
      // tilt-shift: sharp in a band across the middle, softly blurred above and below
      const soft = gaussianBlur(out, 1, 2);
      const band = smoothstep(0.36, 0.52, abs(screenUV.y.sub(0.5))); // the sky and the nearest street, never the cast
      out = vec4(mix(out.rgb, soft.rgb, band), 1);
    }
    const pipe = new THREE.RenderPipeline(renderer);
    pipe.outputColorTransform = false;
    pipe.outputNode = fxaa(out);
    return pipe;
  },
};

// ---------------------------------------------------------------- Sunlit

/** Toy's greens on Grit's textures: greens grow richer and a little more yellow; other colours are left as they are */
function lush(c: THREE.Node<'vec3'>, sat = 1.6) {
  const green = smoothstep(0.005, 0.05, c.g.sub(max(c.r, c.b)));
  const rich = mix(vec3(luminance(c)), c, sat).mul(vec3(1.0, 1.08, 0.8)).max(0);
  return mix(c, rich, green);
}

/** terrain in Sunlit: Toy's greens, a little deeper, mottled at two scales so no slope reads as a flat fill */
function lushGround(c: THREE.Node<'vec3'>) {
  const p = positionWorld;
  const mottle = float(1).add(mx_noise_float(p.mul(0.07)).mul(0.22)).mul(float(1).add(mx_noise_float(p.mul(0.9)).mul(0.1)));
  const deeper = mix(float(1), float(0.8), smoothstep(0.005, 0.05, c.g.sub(max(c.r, c.b)))); // greens only; rock keeps its tone
  return lush(c, 1.35).mul(mottle.mul(deeper));
}

/**
 * Fair-weather sky over `clear`: cumulus on a layer about 1.5 km up, seen through the view direction `v`, with thin
 * cirrus higher still. Each cloud is lit from the sun's side and greys toward its thick core and flat underside; its
 * edges are soft. They drift slowly. Clouds sink into the haze at the horizon.
 */
function sunlitClouds(clear: THREE.Node<'vec3'>, v: THREE.Node<'vec3'>, sunDirection: THREE.Vector3) {
  const up = v.y.max(0.035);
  const drift = vec2(time.mul(0.004), time.mul(0.0015));
  const p = v.xz.div(up).mul(1.5).add(drift); // km across the cloud layer
  const sunXZ = vec2(sunDirection.x, sunDirection.z).normalize();
  const field = (q: THREE.Node<'vec2'>) => {
    // billowed octaves (1 - |noise|) give the heaped, rounded tops of fair-weather cumulus
    const billow = (f: number, seed: number) => float(1).sub(mx_noise_float(vec3(q.mul(f), seed)).abs()).sub(0.5);
    const n = mx_noise_float(vec3(q.mul(0.42), 1.3)).mul(0.55)
      .add(billow(1.1, 4.1).mul(0.3))
      .add(billow(2.7, 7.9).mul(0.14))
      .add(mx_noise_float(vec3(q.mul(6.8), 2.2)).mul(0.06));
    // patchy cover: clusters of cumulus with clear sky between, and cloud sizes that vary across the sky
    const cover = mx_noise_float(vec3(q.mul(0.13), 9.4)).mul(0.3);
    return smoothstep(0.1, 0.42, n.add(cover));
  };
  const dens = field(p);
  const towardSun = field(p.add(sunXZ.mul(0.12)));
  // lit where the cloud thins toward the sun, grey in the thick core and underneath, bright silver at thin edges
  const lit = float(1).sub(towardSun.sub(dens).max(0).mul(2.2)).clamp(0.3, 1);
  const core = smoothstep(0.35, 1, dens);
  const white = tslColor(new THREE.Color('#fffaf2')).mul(1.18);
  const under = tslColor(new THREE.Color('#9aa5b6'));
  const cloud = mix(white, under, core.mul(0.7)).mul(lit.mul(0.4).add(0.6));
  const fade = smoothstep(0.035, 0.16, v.y); // far clouds sink into the haze
  const withCu = mix(clear, cloud, dens.mul(fade).mul(0.96));
  // cirrus: faint streaks on a higher, slower layer
  const q = v.xz.div(up).mul(0.5).add(drift.mul(0.5));
  const streak = mx_noise_float(vec3(q.x.mul(0.9).add(q.y.mul(0.5)), q.y.mul(4.5).sub(q.x.mul(1.2)), 3.7)).mul(0.7)
    .add(mx_noise_float(vec3(q.mul(2.4), 5.5)).mul(0.3));
  const cirrus = smoothstep(0.22, 0.7, streak).mul(smoothstep(0.06, 0.3, v.y)).mul(0.3);
  return mix(withCu, tslColor(new THREE.Color('#f4f7fb')).mul(1.05), cirrus.mul(float(1).sub(dens)));
}

const sunlit: Style = {
  id: 'sunlit', name: 'Sunlit', round: 0, light: 'clear sky, high sun',
  blurb: "Grit's world on a clear, warm day: the same scanned materials and detail under a high sun and a blue sky, with lush greens and turquoise water.",
  prepare: grit.prepare,
  material(s, d) {
    if (s.water) return new THREE.MeshPhysicalMaterial({ color: toyColour('#2f9fb0', 1.1, 1), roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.8, normalMap: rippleMap(), normalScale: new THREE.Vector2(0.55, 0.55) });
    if (s.cut && s.map) {
      // leaves: the cut-out keeps its alpha, its colour goes lush
      const m = new THREE.MeshStandardNodeMaterial({ map: s.map, roughness: s.rough ?? 0.75, alphaTest: 0.5, side: THREE.DoubleSide });
      const t = texture(s.map);
      m.colorNode = vec4(lush(t.rgb), t.a);
      return m;
    }
    const m = grit.material(s, d);
    if ((s.vcol || s.veg) && m instanceof THREE.MeshStandardNodeMaterial) {
      const c = vec3((m.colorNode ?? materialColor) as unknown as THREE.Node<'vec3'>);
      m.colorNode = s.vcol ? lushGround(c) : lush(c);
    }
    return m;
  },
  skin: grit.skin,
  async stage(ctx) {
    const { renderer, scene, camera, d, tier } = ctx;
    // a higher, warmer and brighter sun than the district's own
    const sd: District = { ...d, sun: { ...d.sun, el: Math.max(d.sun.el + 14, 50), color: '#' + new THREE.Color(d.sun.color).lerp(new THREE.Color('#ffd9a6'), 0.35).getHexString() } };
    const dir = sunDir(sd);
    const { light } = await sky(d.sky);
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromEquirectangular(light).texture;
    pmrem.dispose();
    scene.environmentIntensity = d.env * 0.65;
    turnSky(scene, d);
    // a clear blue sky: deep at the zenith, pale at the horizon, warm around the sun
    const v = positionWorldDirection;
    const up = v.y.max(0);
    const blue = mix(tslColor(new THREE.Color('#9fc6ea')), tslColor(new THREE.Color('#1f5cc0')), up.pow(0.55));
    const horizon = mix(tslColor(new THREE.Color('#d6e6f2')), blue, smoothstep(0, 0.1, up));
    const toSun = dot(v, vec3(dir.x, dir.y, dir.z)).max(0);
    const clear = horizon.add(tslColor(new THREE.Color('#fff0d4')).mul(toSun.pow(10).mul(0.35).add(toSun.pow(900).mul(6))));
    scene.backgroundNode = sunlitClouds(clear, v, dir);
    // clear air at street level; only the distance turns a little blue
    const far = positionView.z.negate().sub(70).max(0).mul(d.fog[1] * 0.45);
    scene.fogNode = fog(tslColor(new THREE.Color('#a4c3e4')), far.mul(far).negate().exp().oneMinus().mul(0.65));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = d.exposure * 0.9;
    sun({ ...ctx, d: sd }, { color: sd.sun.color, i: d.sun.i * 1.05, radius: 3, size: tier === 'phone' ? 1024 : 2048 });
    // the blue sky fills the shade, so shadows read cool and open rather than murky
    ctx.lights.add(new THREE.HemisphereLight('#9cc2ff', new THREE.Color(d.hemi[1]).lerp(new THREE.Color('#c9a77c'), 0.3), 0.7));
    pointLights(ctx, 0.6, CORNER_LIGHTS.current);

    const scenePass = pass(scene, camera);
    scenePass.setMRT(mrt({ output, normal: normalView }));
    const color = scenePass.getTextureNode('output');
    const aoPass = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), camera);
    aoPass.resolutionScale = tier === 'phone' ? 0.5 : 0.75;
    aoPass.radius.value = 0.6;
    aoPass.distanceExponent.value = 1.4;
    aoPass.thickness.value = 1.2;
    const occ = aoPass.getTextureNode().sample(screenUV).r;
    const lit = color.rgb.mul(mix(float(1), occ, 0.6));
    const glow = bloom(color, 0.06, 0.3, 1.2);
    const toned = renderOutput(vec4(lit.add(glow.rgb), 1));
    // a bright grade: richer colour, warm in the light, a cool lift in the shade, a faint vignette and grain
    const punch = toned.rgb.sub(0.5).mul(1.05).add(0.5).max(0);
    const l = luminance(punch);
    const sat = mix(vec3(l), punch, 1.16);
    const shade = float(1).sub(smoothstep(0.05, 0.45, l));
    const graded = sat.mul(vec3(1.04, 1.01, 0.95)).add(vec3(0.004, 0.012, 0.03).mul(shade));
    const vig = float(1).sub(smoothstep(0.45, 1.05, screenUV.sub(0.5).length().mul(1.35)).mul(0.14));
    const px0 = screenCoordinate.xy.floor();
    const grain = hash(px0.x.add(px0.y.mul(1973)).add(fract(time).mul(7919))).sub(0.5).mul(0.02);
    const pipe = new THREE.RenderPipeline(renderer);
    pipe.outputColorTransform = false;
    pipe.outputNode = fxaa(vec4(graded.mul(vig).add(grain), 1));
    return pipe;
  },
};

export const STYLES: Record<StyleId, Style> = { grit, sunlit, toy, ink };
