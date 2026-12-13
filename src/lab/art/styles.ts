// The four art styles. Each turns the corners' surfaces into its own materials, re-skins the foxes, bikes and props,
// lights the scene and sets up its own post-processing (three.js TSL RenderPipeline: runs on WebGPU and on the
// WebGL2 fallback alike).
//   Grit: grounded PBR. Scanned CC0 materials, an HDR sky, ambient occlusion, bloom, AgX, a filmic grade.
//   Ink:  graphic novel. Three-tone cel shading, ink outlines from depth and normals, halftone shadows, flat skies.
//   Toy:  soft stylised. Bevelled shapes, saturated painted colours, soft light and deep AO, tilt-shift focus.
//   Sunlit: the game's look (src/engine/look/sunlit.ts), shown here as it is: Grit's world on a clear, warm day.
import * as THREE from 'three/webgpu';
type V2 = THREE.Node<'vec2'>;
import {
  abs, color as tslColor, float, fract, hash, luminance, materialColor, max, mix, mrt, mx_noise_float, normalView, output, pass, perspectiveDepthToViewZ,
  positionWorld, renderOutput, screenCoordinate, screenSize, screenUV, smoothstep, time, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { sky } from '../../engine/assets';
import { addPointLights, addSun, richer as toyColour, sunDir, turnSky, type PointSpec } from '../../engine/look/light';
import { loadSurfaceTextures, mistMaterial as common, pbrMaterial, rippleMap, terrainColor } from '../../engine/look/materials';
import { sunlitMaterial, sunlitStage, type LookQuality } from '../../engine/look/sunlit';
import type { Surface } from '../../engine/look/surface';
import type { District } from './corners';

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

/** the look's quality by the lab's tier */
const quality = (tier: Tier): LookQuality => (tier === 'phone' ? { shadowSize: 1024, aoScale: 0.5, bloom: true } : { shadowSize: 2048, aoScale: 0.75, bloom: true });

const sun = (ctx: StageCtx, o: { color: string; i: number; radius: number; size: number }) => addSun(ctx.lights, ctx.d, o);
const pointLights = (ctx: StageCtx, scale: number, lights: PointSpec[]) => addPointLights(ctx.lights, scale, lights);
export const CORNER_LIGHTS: { current: PointSpec[] } = { current: [] };

const cache = <K extends object, V>() => new WeakMap<K, V>();
const original = (m: THREE.Mesh) => (m.userData.orig ??= m.material) as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[];
const each = (mat: THREE.Material | THREE.Material[], f: (m: THREE.MeshStandardMaterial) => THREE.Material) =>
  Array.isArray(mat) ? mat.map((m) => f(m as THREE.MeshStandardMaterial)) : f(mat as THREE.MeshStandardMaterial);

// ---------------------------------------------------------------- Grit

const grit: Style = {
  id: 'grit', name: 'Grit', round: 0,
  blurb: 'Grounded and cinematic: scanned CC0 materials, real skies, soft contact shadows, wet streets, a filmic grade.',
  prepare: loadSurfaceTextures,
  material: pbrMaterial,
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

const sunlit: Style = {
  id: 'sunlit', name: 'Sunlit', round: 0, light: 'clear sky, high sun',
  blurb: "Grit's world on a clear, warm day: the same scanned materials and detail under a high sun and a blue sky, with lush greens and turquoise water.",
  prepare: loadSurfaceTextures,
  material: sunlitMaterial,
  skin: grit.skin,
  async stage(ctx) {
    const { pipeline } = await sunlitStage({ ...ctx, light: ctx.d, points: CORNER_LIGHTS.current, quality: quality(ctx.tier) });
    return pipeline;
  },
};

export const STYLES: Record<StyleId, Style> = { grit, sunlit, toy, ink };
