// Physically based materials from Surfaces: scanned CC0 texture sets (Poly Haven, streamed from Vercel Blob), shader
// weathering, rippling water, painted terrain with rock strata, and banks of mist. Sunlit builds on these; the lab's
// Grit style uses them as they are.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, color as tslColor, float, fract, materialColor, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, texture, transformNormalToView, uv, vec2, vec3, vertexColor } from 'three/tsl';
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
    const n = new THREE.Vector3(-dx * 3, -dy * 3, 1).normalize(); // (gentle: a steep ripple reflects the dark below the horizon)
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
 * The land's colour at a point before the scanned textures' grain: its own colour (`land`, linear) in patches at every
 * scale, so a field never reads as one flat colour from near or far. On green ground, drier straw among the summer
 * grass; on bare ground, paler and darker drifts; and a fine mottle of clumps, bare spots and shadowed tussocks.
 * The ground and the grass on it (cover/grass.ts) both take it, so a blade is the colour of the ground it grows from.
 */
export function landTint(q: THREE.Node<'vec2'>, land: THREE.Node<'vec3'>) {
  const field = mx_noise_float(vec3(q.mul(0.004), 0.3)).mul(0.5).add(mx_noise_float(vec3(q.mul(0.014), 1.7)).mul(0.3))
    .add(mx_noise_float(vec3(q.mul(0.05), 4.1)).mul(0.14)).add(mx_noise_float(vec3(q.mul(0.2), 6.3)).mul(0.06));
  const green = smoothstep(0.0, 0.04, land.g.sub(land.r.max(land.b)));
  const dry = smoothstep(0.1, 0.38, field);
  const straw = tslColor(new THREE.Color('#ab9c62')).mul(float(0.85).add(mx_noise_float(vec3(q.mul(0.09), 8.8)).mul(0.15)));
  const patched = mix(land.mul(float(1).add(field.mul(0.22))), straw, dry.mul(green).mul(0.7));
  // fine mottle between the texture's reach and the far distance (clumps, bare spots, shadowed tussocks)
  const mottle = float(1).add(mx_noise_float(vec3(q.mul(0.35), 2.2)).mul(0.1)).add(mx_noise_float(vec3(q.mul(1.1), 5.5)).mul(0.06));
  return patched.mul(mottle);
}

/**
 * Open ground at the lab's quality: each scanned set's colour grain, normal, roughness and AO blended by the vertex
 * weights `splat`; bare rock on steep faces, projected from the side (triplanar) so it never stretches down a cliff;
 * wide, slow patches of tint so a field is never one flat colour; and a finer normal up close. The vertex colour
 * keeps the hue (the surface table's colour); the textures add what a colour can't.
 */
function groundNodes(m: THREE.MeshPhysicalNodeMaterial, s: Surface) {
  const splat = s.splat!, w = attribute<'vec4'>('splat', 'vec4'), ws = [w.x, w.y, w.z, w.w].slice(0, splat.length);
  const p = positionWorld, N = normalWorld.normalize();
  const sets = splat.map((t) => ({ ...t, set: texCache.get(t.tex) })).filter((t) => t.set);
  const rock = texCache.get(ROCK);
  // the vertex colour is the land's colour; its alpha says how much the district has rock strata
  const vc = attribute<'vec4'>('color', 'vec4'), land = vc.rgb, strataW = vc.a;
  // cliffs in a district with strata (the edge where wall meets talus soft and broken up, so it never follows the
  // triangles of the ground grid into teeth)
  const breakup = mx_noise_float(p.mul(0.05)).mul(0.14).add(mx_noise_float(p.mul(0.2)).mul(0.06));
  const cliffs = smoothstep(0.1, 0.32, float(1).sub(N.y).add(breakup.mul(0.5))).mul(strataW);
  // elsewhere bare rock: steep faces, and more of it the higher the ground (thin soil on hilltops and ridges)
  const high = smoothstep(45, 150, p.y).mul(smoothstep(0.08, 0.3, float(1).sub(N.y))).mul(0.6);
  const steep = smoothstep(0.3, 0.6, float(1).sub(N.y.abs())).max(high).mul(float(1).sub(strataW));
  const flat = float(1).sub(steep).sub(cliffs).max(0);
  // the up-close fade for the fine normal
  const near = float(1).sub(smoothstep(12, 40, p.sub(cameraPosition).length()));
  let grain: THREE.Node<'vec3'> = vec3(float(1).sub(ws.reduce((a, b) => a.add(b), float(0)) as THREE.Node<'float'>));
  let bump: THREE.Node<'vec3'> = vec3(0, 0, 0), rough: THREE.Node<'float'> = float(0), ao: THREE.Node<'float'> = float(0), wsum: THREE.Node<'float'> = float(0);
  sets.forEach((t, i) => {
    const { diff, nor, arm } = t.set!;
    // two samples, the second 3.7× larger and turned, so the repeat never lines up into a grid across a field
    const uv = p.xz.div(t.tile), uv2 = vec2(p.x.mul(0.8).sub(p.z.mul(0.6)), p.x.mul(0.6).add(p.z.mul(0.8))).div(t.tile * 3.7);
    const mean = texture(diff, vec2(0.5, 0.5)).level(float(16)).rgb.max(vec3(0.03));
    // the scan's fine light and dark (each sample over its own blurred self, so a tile's broad shading, which would
    // repeat into stripes across a field, drops out), a little stronger than life so it reads under a high sun; then
    // the broad shading of the larger, turned sample only, which never lines up
    const hp = (q: THREE.Node<'vec2'>) => texture(diff, q).rgb.div(texture(diff, q).level(float(5)).rgb.max(vec3(0.03)));
    const speck = mix(hp(uv), hp(uv2), 0.4).sub(1).mul(1.7).add(1).max(vec3(0.3));
    const broad = mix(vec3(1, 1, 1), texture(diff, uv2).level(float(5)).rgb.div(mean), 0.5);
    grain = grain.add(speck.mul(broad).mul(ws[i]));
    // tangent-space normals (x along +x, y along +z), the fine one a fifth the size, near the camera only
    const n = texture(nor, uv).xyz.mul(2).sub(1), fine = texture(nor, p.xz.div(t.tile / 5)).xyz.mul(2).sub(1);
    bump = bump.add(vec3(n.x.add(fine.x.mul(near).mul(0.6)), 0, n.y.add(fine.y.mul(near).mul(0.6))).mul(ws[i]));
    const a = texture(arm, uv);
    rough = rough.add(a.g.mul(ws[i]));
    ao = ao.add(a.r.mul(ws[i]));
    wsum = wsum.add(ws[i]);
  });
  const left = float(1).sub(wsum).max(0);
  rough = rough.add(left.mul(0.95));
  ao = ao.add(left);
  // rock, triplanar from the two side axes, weighted by how much each faces that way
  let rockGrain: THREE.Node<'vec3'> = vec3(1, 1, 1), rockBump: THREE.Node<'vec3'> = vec3(0, 0, 0), rockRough: THREE.Node<'float'> = float(0.85);
  if (rock) {
    // triplanar on all three axes (a slope takes the top projection, so nothing stretches into stripes), each plane's
    // coordinates turned 35° so the scan's stony layers never line up with the strata or the horizon
    const bx = N.x.abs().pow(4), by = N.y.abs().pow(4), bz = N.z.abs().pow(4), bs = bx.add(by).add(bz), tile = 24;
    const wx = bx.div(bs), wy = by.div(bs), wz = bz.div(bs);
    const turn = (u: THREE.Node<'float'>, v: THREE.Node<'float'>) => vec2(u.mul(0.819).sub(v.mul(0.574)), u.mul(0.574).add(v.mul(0.819))).div(tile);
    const ux = turn(p.z, p.y), uy = turn(p.x, p.z), uz = turn(p.x, p.y);
    const mean = texture(rock.diff, vec2(0.5, 0.5)).level(float(16)).rgb.max(vec3(0.03));
    const tri = (t: THREE.Texture) => [texture(t, ux), texture(t, uy), texture(t, uz)] as const;
    const [dx, dy, dz] = tri(rock.diff), [nx, ny, nz] = tri(rock.nor).map((n) => n.xyz.mul(2).sub(1)), [ax, ay, az] = tri(rock.arm);
    // (a fifth of its strength: the rock adds grit, the strata and the data keep their colour and bands)
    rockGrain = mix(vec3(1, 1, 1), dx.rgb.mul(wx).add(dy.rgb.mul(wy)).add(dz.rgb.mul(wz)).div(mean), 0.2);
    // (each projection's tangent normal swizzled onto its own plane in world space)
    rockBump = vec3(0, nx.y, nx.x).mul(wx).add(vec3(ny.x, 0, ny.y).mul(wy)).add(vec3(nz.x, nz.y, 0).mul(wz)).mul(0.4);
    rockRough = ax.g.mul(wx).add(ay.g.mul(wy)).add(az.g.mul(wz));
  }
  const ground = landTint(p.xz, land).mul(mix(grain, rockGrain, steep));
  // the cliffs: bands of uneven thickness (two layerings that never line up), a dark lip under each harder layer where
  // it stands out as a ledge, weathering streaks running down the face, and the grain of the rock
  const yw = p.y.add(mx_noise_float(vec3(p.x.mul(0.004), 0.7, p.z.mul(0.004))).mul(9)).add(mx_noise_float(p.mul(0.035)).mul(1.6));
  const t1 = fract(yw.mul(0.11)), t = t1.mul(0.55).add(fract(yw.mul(0.043).add(0.31)).mul(0.45));
  // each layer its own shade, and eroded back in patches along the face (noise stretched sideways), so no stripe
  // runs clean round the mesa
  const band = fract(yw.mul(0.11).floor().mul(0.618).add(0.13)), erode = smoothstep(0.05, 0.5, mx_noise_float(vec3(p.x.mul(0.045), p.y.mul(0.32), p.z.mul(0.045))));
  const stop = (h: string) => tslColor(new THREE.Color(h));
  const ramp = mix(mix(mix(mix(stop('#9c4a30'), stop('#c06a3e'), smoothstep(0.0, 0.35, t)), stop('#d99a68'), smoothstep(0.35, 0.6, t)),
    stop('#e8c49a'), smoothstep(0.6, 0.8, t)), stop('#b2593a'), smoothstep(0.8, 1.0, t));
  const lip = float(1).sub(float(1).sub(smoothstep(0.0, 0.07, t1)).mul(0.32));
  const streak = smoothstep(0.1, 0.65, mx_noise_float(vec3(p.x.mul(0.28), p.y.mul(0.011), p.z.mul(0.28))))
    .mul(smoothstep(-0.2, 0.4, mx_noise_float(vec3(p.x.mul(0.03), 2.9, p.z.mul(0.03)))));
  const layered = mix(ramp.mul(float(0.82).add(band.mul(0.3))), stop('#a8603e'), erode.mul(0.55));
  const cliff = mix(layered, layered.mul(vec3(0.5, 0.4, 0.36)), streak.mul(0.6)).mul(lip)
    .mul(float(0.86).add(mx_noise_float(p.mul(0.45)).mul(0.14)));
  // a touch deeper than the flat data colour, so open ground under a high sun never washes out
  m.colorNode = mix(ground, cliff, cliffs).mul(0.94);
  // the cliffs' relief: vertical fractures (noise stretched up the face, its slope across it bending the normal)
  const frac = (o: THREE.Node<'vec3'>) => mx_noise_float(vec3(p.x.add(o.x).mul(0.2), p.y.mul(0.02), p.z.add(o.z).mul(0.2)));
  const e = 0.6, fx = frac(vec3(e, 0, 0)).sub(frac(vec3(-e, 0, 0))), fz = frac(vec3(0, 0, e)).sub(frac(vec3(0, 0, -e)));
  const cliffBump = vec3(fx.negate(), float(1).sub(smoothstep(0.0, 0.07, t1)).mul(-0.35), fz.negate()).mul(1.6);
  // the bumped normal: tangent frame on the ground's own slope (x along +x, z along +z), in view space
  const T = vec3(1, 0, 0).sub(N.mul(N.x)).normalize(), flatBump = T.mul(bump.x).add(T.cross(N).mul(bump.z));
  const nWorld = N.add(flatBump.mul(flat).mul(0.9)).add(rockBump.mul(steep)).add(cliffBump.mul(cliffs)).normalize();
  m.normalNode = transformNormalToView(nWorld);
  m.roughnessNode = mix(mix(rough, rockRough, steep), float(0.9), cliffs).clamp(0.45, 1);
  m.aoNode = mix(float(1), ao, 0.7);
  // grass, soil and sand reflect little: at full strength the sky's reflection at a grazing angle lays a milky sheen over
  // the land toward the sun
  m.specularIntensityNode = float(SPECULAR);
}
/** open ground's and grass's specular strength (1 is a standard material's) */
export const SPECULAR = 0.3;
/** the scanned rock on steep ground (triplanar), loaded with the ground's own sets */
export const ROCK = 'dry_riverbed_rock';

const tiled = (t: THREE.Texture, tile: number) => {
  const c = t.clone();
  c.repeat.set(1 / tile, 1 / tile);
  c.needsUpdate = true;
  return c;
};

/**
 * A texture read in world space, so the asphalt runs on unbroken from a road onto its junction's apron with no seam at
 * the mouth. A broad noise splits the ground into bands; each band reads the scan turned 37° further than the last and
 * shifted by its own amount, and neighbouring bands blend across their border. (Two fixed scans blended by noise left
 * wide stretches of one scan alone, whose cracks repeated every tile along x or z.) Each band's turn and shift are
 * constants within it, so the two reads stay continuous where the band index steps over.
 */
function worldScan(tile: number) {
  const pw = positionWorld.xz;
  const l = mx_noise_float(vec3(pw.mul(0.03), 1.7)).mul(0.5).add(0.5).mul(7), i = l.floor(), w = smoothstep(0.25, 0.75, fract(l));
  const band = (k: THREE.Node<'float'>) => {
    const c = k.mul(0.6435).cos(), sn = k.mul(0.6435).sin();
    const q = vec2(pw.x.mul(c).sub(pw.y.mul(sn)), pw.x.mul(sn).add(pw.y.mul(c))).div(tile).add(vec2(k.mul(3.1).sin(), k.mul(7.3).sin()));
    return { q, c, sn };
  };
  const A = band(i), B = band(i.add(1));
  const scan = (tx: THREE.Texture) => mix(texture(tx, A.q), texture(tx, B.q), w);
  /**
   * The normal map's relief, in world space: each read's normal turned out of its own texture frame (u along its band's
   * turned x, v along its turned z) about the surface's normal, then the two blended. (A normal map node takes its frame
   * from the mesh's uv, which doesn't run with these reads: the relief was lit from the wrong side on any road not
   * running along the uv axes.)
   */
  const relief = (nor: THREE.Texture) => {
    const N = normalWorld;
    const frame = (b: ReturnType<typeof band>) => {
      const d = texture(nor, b.q).xyz.mul(2).sub(1), T = vec3(b.c, 0, b.sn.negate()), Bv = vec3(b.sn, 0, b.c);
      return T.sub(N.mul(N.dot(T))).normalize().mul(d.x).add(Bv.sub(N.mul(N.dot(Bv))).normalize().mul(d.y)).add(N.mul(d.z));
    };
    return mix(frame(A), frame(B), w).normalize();
  };
  return { scan, relief };
}

/** loads the texture sets `surfaces` name, so `pbrMaterial` can build their materials */
export async function loadSurfaceTextures(surfaces: Surface[]) {
  const ids = [...new Set(surfaces.flatMap((s) => [s.tex, ...(s.splat ?? []).map((t) => t.tex), ...(s.splat?.length ? [ROCK] : [])]).filter(Boolean) as string[])];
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
  if (s.vcol && s.splat?.length) {
    // (open ground: a physical material only for its weaker specular; see groundNodes)
    const g = new THREE.MeshPhysicalNodeMaterial({ color: '#ffffff', roughness: s.rough ?? 1, metalness: 0 });
    groundNodes(g, s);
    return g;
  }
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
    if (s.grain) {
      const q = uv().div(tile), mean = texture(t.diff, vec2(0.5, 0.5)).level(float(16)).rgb.max(vec3(0.03));
      const scan: (tx: THREE.Texture) => THREE.Node<'vec4'> = s.dust ? worldScan(tile).scan : (tx) => texture(tx, q);
      m.colorNode = scan(t.diff).rgb.div(mean).mul(tslColor(new THREE.Color(s.color)));
      if (s.dust) {
        // a negative vertex alpha blends the deck's tone toward the vertex colour by that much, smoothly (a junction's
        // plate taking on a narrower road's tone of the same scan, so no step shows where the plate ends)
        const v = attribute<'vec4'>('color', 'vec4'), pw = positionWorld.xz;
        m.colorNode = scan(t.diff).rgb.div(mean).mul(mix(tslColor(new THREE.Color(s.color)), v.rgb, v.a.negate().max(0)));
        // dust drifted over the deck's edges: a positive alpha says how much lies there, fading in softly and wandering in
        // broad drifts (no fine noise: it read as ragged teeth along the edge)
        const drift = smoothstep(0.25, 0.95, v.a.mul(0.85).add(mx_noise_float(vec3(pw.mul(0.08), 3.3)).mul(0.3)).add(mx_noise_float(vec3(pw.mul(0.4), 5.1)).mul(0.08)));
        m.colorNode = mix(m.colorNode, v.rgb.mul(scan(t.diff).rgb.div(mean).mul(0.25).add(0.75)), drift.mul(v.a.max(0).sign()));
      }
      m.color.set('#ffffff');
    } else m.map = tiled(t.diff, tile);
    const arm = tiled(t.arm, tile);
    if (s.dust) {
      // (its relief, roughness and AO from the same world-space scans: from the deck's uv its cracks' relief made the rungs)
      const { scan, relief } = worldScan(tile);
      m.normalNode = transformNormalToView(relief(t.nor));
      const a = scan(t.arm);
      m.roughnessNode = a.g.mul(m.roughness);
      m.metalnessNode = a.b.mul(m.metalness);
      m.aoNode = mix(float(1), a.r, 0.8);
    } else {
      m.normalMap = tiled(t.nor, tile);
      m.roughnessMap = arm;
      m.metalnessMap = arm;
      m.aoMap = arm;
      m.aoMapIntensity = 0.8;
    }
  }
  if (s.glow) { m.emissive = new THREE.Color(s.glow); m.emissiveIntensity = s.glowI ?? 1; }
  return m;
}
