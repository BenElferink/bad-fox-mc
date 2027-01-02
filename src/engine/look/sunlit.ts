// Sunlit, the game's look (Ben, 2026-12-13; docs/art-direction.md): scanned CC0 materials and weathering under a
// high, warm sun and a blue sky with fair-weather cumulus and thin cirrus; greens grow lush and water turquoise.
// The shade is lit by the sky, so it reads cool and open. ACES tone mapping and a bright, saturated grade.
// One code path for WebGPU and the WebGL2 fallback (three.js TSL). The lab's /lab/art renders the same Sunlit.
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, color as tslColor, dot, float, fog, fract, hash, luminance, materialColor, max, mix, mrt, mx_noise_float, normalMap, normalView, output, pass,
  positionView, positionWorld, positionWorldDirection, renderOutput, screenCoordinate, screenUV, smoothstep, texture, time, uint, vec2, vec3, vec4,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { sky } from '../assets';
import { addPointLights, addSun, CORNER_SHADOW, richer, sunDir, sunlitEl, turnSky, type Light, type PointSpec, type ShadowArea } from './light';
import { loadSurfaceTextures, pbrMaterial, rippleMap } from './materials';
import type { Surface } from './surface';

/** what a quality tier lets the look spend */
export interface LookQuality {
  /** sun shadow map size (texels a side) */
  shadowSize: number;
  /** ground-truth AO resolution as a share of the screen; 0 turns AO off */
  aoScale: number;
  /** bloom on bright highlights */
  bloom: boolean;
}

export interface LookCtx {
  renderer: THREE.WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  light: Light;
  /** where the look adds its lights (cleared by the caller between places) */
  lights: THREE.Group;
  points: PointSpec[];
  quality: LookQuality;
  /** the sun's shadow area (default: a lab corner's) */
  shadow?: ShadowArea;
  /** for an open world: from `from` to `to` metres the land fades fully into the pale sky at the horizon, so its far
   *  edge never shows (a lab corner has no far land and leaves it out) */
  horizon?: { from: number; to: number };
}

/** the sky's pale colour at the horizon (and below it) */
const HORIZON = '#d6e6f2';

/** Toy's greens on scanned textures: greens grow richer and a little more yellow; other colours are left as they are */
function lush(c: THREE.Node<'vec3'>, sat = 1.6) {
  const green = smoothstep(0.005, 0.05, c.g.sub(max(c.r, c.b)));
  const rich = mix(vec3(luminance(c)), c, sat).mul(vec3(1.0, 1.08, 0.8)).max(0);
  return mix(c, rich, green);
}

/** terrain: Toy's greens, a little deeper, mottled at two scales so no slope reads as a flat fill */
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
function clouds(clear: THREE.Node<'vec3'>, v: THREE.Node<'vec3'>, sunDirection: THREE.Vector3) {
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

/** loads what the materials of `surfaces` need (texture sets from Blob) */
export const prepareSunlit = loadSurfaceTextures;

/** the Sunlit material of a surface */
export function sunlitMaterial(s: Surface): THREE.Material {
  if (s.water) {
    const m = new THREE.MeshPhysicalNodeMaterial({ color: richer('#2f9fb0', 1.1, 1), roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.8 });
    // ripples from two samples of the tile, the second larger and turned, so no grid of 7 m tiles shows; and calmer
    // with distance, until far out the water is a mirror of the sky at the horizon (rippled normals at a grazing angle
    // reflect the land below the horizon and lay a dark band across the far sea)
    const p = positionWorld.xz, t = rippleMap();
    const r = mix(texture(t, p.div(7)), texture(t, vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8))).div(19)), 0.5);
    const calm = float(1).sub(smoothstep(40, 900, positionView.z.negate()));
    // (the ripples flatten as the view grazes the water: a ripple tilted past the line of sight reflects the dark below
    // the horizon, in specks)
    const steep = smoothstep(0.02, 0.45, positionWorld.sub(cameraPosition).normalize().y.abs());
    m.normalNode = normalMap(r.rgb, vec2(0.45, 0.45).mul(calm).mul(mix(float(0.12), float(1), steep)));
    // and seen at a grazing angle it shows the sky near the horizon (the environment map's horizon is the photo's own
    // land, which a calm sea would mirror as a dark band), and past a few kilometres it turns into the sky's own horizon
    // colour, sooner than the land does: the land stands up into the haze, the sea lies flat under it and would meet the
    // sky in a hard line
    const graze = float(1).sub(smoothstep(0.005, 0.07, positionWorld.sub(cameraPosition).normalize().y.abs())).mul(0.75);
    const away = smoothstep(2500, 16000, positionView.z.negate());
    m.outputNode = vec4(mix(output.rgb, tslColor(new THREE.Color(HORIZON)).mul(0.93), max(graze, away)), output.a);
    // water with its own colours (a river's shallows and channel): rgb is the colour, alpha how much of the look's
    // turquoise it replaces
    if (s.vcol) {
      const v = attribute<'vec4'>('color', 'vec4');
      m.colorNode = mix(materialColor, v.rgb, v.a);
    }
    return m;
  }
  if (s.cut && s.map) {
    // leaves: the cut-out keeps its alpha, its colour goes lush
    const m = new THREE.MeshStandardNodeMaterial({ map: s.map, roughness: s.rough ?? 0.75, alphaTest: 0.5, side: THREE.DoubleSide });
    const t = texture(s.map);
    m.colorNode = vec4(lush(t.rgb), t.a);
    return m;
  }
  const m = pbrMaterial(s);
  if ((s.vcol || s.veg) && m instanceof THREE.MeshStandardNodeMaterial) {
    const c = vec3((m.colorNode ?? materialColor) as unknown as THREE.Node<'vec3'>);
    m.colorNode = s.vcol ? lushGround(c) : lush(c);
  }
  return m;
}

/**
 * Lights the scene in Sunlit (sky, sun, fill, fog) and builds its post-processing (AO, bloom, tone mapping, grade).
 * Returns the pipeline to render with, the sun (the game moves its shadow area with the camera: `followSun`), and
 * `compile`, for what joins the scene while it shows.
 */
export async function sunlitStage(ctx: LookCtx): Promise<{ pipeline: THREE.RenderPipeline; sun: THREE.DirectionalLight; compile: (root: THREE.Object3D) => Promise<void> }> {
  const { renderer, scene, camera, light: d, quality } = ctx;
  // a higher, warmer and brighter sun than the place's own
  const sd: Light = { ...d, sun: { ...d.sun, el: sunlitEl(d.sun.el), color: '#' + new THREE.Color(d.sun.color).lerp(new THREE.Color('#ffd9a6'), 0.35).getHexString() } };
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
  const horizon = mix(tslColor(new THREE.Color(HORIZON)), blue, smoothstep(0, 0.1, up));
  const toSun = dot(v, vec3(dir.x, dir.y, dir.z)).max(0);
  const clear = horizon.add(tslColor(new THREE.Color('#fff0d4')).mul(toSun.pow(10).mul(0.35).add(toSun.pow(900).mul(6))));
  scene.backgroundNode = clouds(clear, v, dir);
  // clear air at street level; only the distance turns a little blue
  const dist = positionView.z.negate(), far = dist.sub(70).max(0).mul(d.fog[1] * 0.45);
  const haze = far.mul(far).negate().exp().oneMinus().mul(0.65);
  if (ctx.horizon) {
    // past `from` the haze turns into the sky's own horizon colour and closes in completely by `to`, by the distance
    // from the eye (by the depth along the view, the ground toward a tall or wide screen's edges, seen off its axis,
    // closed in later: from high up on a phone the land still showed a fifth of itself near the horizon, where the
    // haze should have hidden it)
    const t = smoothstep(ctx.horizon.from, ctx.horizon.to, positionView.length());
    scene.fogNode = fog(mix(tslColor(new THREE.Color('#a4c3e4')), tslColor(new THREE.Color(HORIZON)), t), max(haze, t));
  } else scene.fogNode = fog(tslColor(new THREE.Color('#a4c3e4')), haze);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = d.exposure * 0.9;
  const sun = addSun(ctx.lights, sd, { color: sd.sun.color, i: d.sun.i * 1.05, radius: 3, size: quality.shadowSize, area: ctx.shadow ?? CORNER_SHADOW });
  // the blue sky fills the shade, so shadows read cool and open rather than murky
  ctx.lights.add(new THREE.HemisphereLight('#9cc2ff', new THREE.Color(d.hemi[1]).lerp(new THREE.Color('#c9a77c'), 0.3), 0.7));
  addPointLights(ctx.lights, 0.6, ctx.points);

  const scenePass = pass(scene, camera);
  // (the normal target's spare alpha carries how near each pixel is, 1 within 60 m to 0 past 160 m, for fading the AO;
  // reading the pass's depth in the output pass instead changed what the AO read and drew creases in the ground)
  scenePass.setMRT(mrt({ output, normal: vec4(normalView, float(1).sub(smoothstep(60, 160, positionView.z.negate()))) }));
  const color = scenePass.getTextureNode('output');
  let lit: THREE.Node<'vec3'> = color.rgb;
  if (quality.aoScale > 0) {
    const aoPass = ao(scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), camera);
    aoPass.resolutionScale = quality.aoScale;
    aoPass.radius.value = 0.6;
    aoPass.distanceExponent.value = 1.4;
    aoPass.thickness.value = 1.2;
    // (faded out past 60–160 m: far off, over the sea and the haze, its sparse samples left a faint dotted grid, and
    // there is no contact shade to see at that distance anyway)
    const occ = aoPass.getTextureNode().sample(screenUV).r, near = scenePass.getTextureNode('normal').sample(screenUV).a;
    lit = color.rgb.mul(mix(float(1), occ, near.mul(0.6)));
  }
  const hdr = quality.bloom ? lit.add(bloom(color, 0.06, 0.3, 1.2).rgb) : lit;
  const toned = renderOutput(vec4(hdr, 1));
  // a bright grade: richer colour, warm in the light, a cool lift in the shade, a faint vignette and grain
  const punch = toned.rgb.sub(0.5).mul(1.05).add(0.5).max(0);
  const l = luminance(punch);
  const sat = mix(vec3(l), punch, 1.16);
  const shade = float(1).sub(smoothstep(0.05, 0.45, l));
  const graded = sat.mul(vec3(1.04, 1.01, 0.95)).add(vec3(0.004, 0.012, 0.03).mul(shade));
  const vig = float(1).sub(smoothstep(0.45, 1.05, screenUV.sub(0.5).length().mul(1.35)).mul(0.14));
  const px0 = screenCoordinate.xy.floor();
  // (an integer seed: hash() on a float seed repeats in a pattern)
  const grain = hash(uint(px0.x).add(uint(px0.y).mul(uint(1973))).add(uint(fract(time).mul(7919)))).sub(0.5).mul(0.02);
  const pipeline = new THREE.RenderPipeline(renderer);
  pipeline.outputColorTransform = false;
  pipeline.outputNode = fxaa(vec4(graded.mul(vig).add(grain), 1));
  /**
   * Builds the shaders of `root`, which isn't in the scene yet, and sends its geometry and textures to the GPU in small
   * steps between frames, so adding it doesn't stop a frame for all of that. For the scene pass's own target: three
   * builds a shader per target, and one built for the canvas is no use to the pass. While it runs, three leaves that
   * target set on the renderer between its steps: a frame drawn meanwhile sets the canvas back first (play/main.ts).
   */
  const compile = async (root: THREE.Object3D) => {
    // (out of view counts too: three would leave it for the frame it first shows in)
    const culled: THREE.Object3D[] = [];
    root.traverse((o) => { if (o.frustumCulled) culled.push(o); });
    for (const o of culled) o.frustumCulled = false;
    renderer.setRenderTarget(scenePass.renderTarget);
    renderer.setMRT(scenePass.getMRT());
    try {
      const done = renderer.compileAsync(root, camera, scene);
      // (three lists what to build before it first waits)
      for (const o of culled) o.frustumCulled = true;
      await done;
    } finally {
      renderer.setRenderTarget(null);
      renderer.setMRT(null);
    }
  };
  return { pipeline, sun, compile };
}
