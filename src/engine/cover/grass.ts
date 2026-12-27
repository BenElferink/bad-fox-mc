// Grass: blades drawn by the GPU around the camera, never placed by a CPU loop. One small bent blade, drawn `count`
// times; each instance finds its own spot from its index on a grid snapped to the camera (jittered by a hash of the
// spot, so blades stay put as the camera moves), reads the cover map (cover/map.ts) there for the ground's height and
// the cover's density, height and colour, and thins out toward the edge of its radius, where the ground's own
// textures carry the look. Wind sways the tips.
import * as THREE from 'three/webgpu';
import { cameraPosition, cos, float, floor, fract, hash, instanceIndex, ivec2, mix, positionLocal, sin, smoothstep, step, textureLoad, time, transformNormalToView, uniform, vec2, vec3 } from 'three/tsl';
import type { CoverMap } from './map';

export interface GrassOptions {
  /** blades drawn (desktop about 150,000, phones about 25,000) */
  count: number;
  /** how far from the camera blades grow, metres */
  radius: number;
}

/** a blade one unit tall and wide: four tapering segments and a tip */
function blade() {
  const pos: number[] = [], idx: number[] = [], SEG = 4;
  for (let k = 0; k < SEG; k++) {
    const y = k / SEG, half = 0.5 * (1 - y * 0.85);
    pos.push(-half, y, 0, half, y, 0);
  }
  pos.push(0, 1, 0);
  for (let k = 0; k < SEG - 1; k++) {
    const a = k * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  idx.push((SEG - 1) * 2, (SEG - 1) * 2 + 1, SEG * 2);
  return { pos, idx };
}

export function grassField(o: GrassOptions) {
  const b = blade(), g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setIndex(b.idx);
  g.instanceCount = o.count;

  const G = Math.ceil(Math.sqrt(o.count)), spacing = (2 * o.radius) / G;
  const res = 256, tex = new THREE.DataTexture(new Float32Array(res * res * 4), res, res, THREE.RGBAFormat, THREE.FloatType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  const origin = uniform(new THREE.Vector2(0, 0)), texel = uniform(1), size = uniform(res);

  // this instance's spot: its grid cell around the camera, jittered
  const i = float(instanceIndex);
  const cell = vec2(i.mod(G), floor(i.div(G))).sub(G / 2).mul(spacing).add(floor(cameraPosition.xz.div(spacing)).mul(spacing));
  const seed = cell.x.mul(0.1031).add(cell.y.mul(0.11369));
  const r1 = hash(seed), r2 = hash(seed.add(1.7)), r3 = hash(seed.add(3.1)), r4 = hash(seed.add(5.3)), r5 = hash(seed.add(7.9));
  const spot = cell.add(vec2(r1, r2).sub(0.5).mul(spacing));

  // the cover map there: height, density and blade height bilinear, colour from the nearest texel
  const t = spot.sub(origin).div(texel).sub(0.5), t0 = floor(t), f = fract(t);
  const load = (dx: number, dz: number) => textureLoad(tex, ivec2(t0.x.add(dx).clamp(0, size.sub(1)).toInt(), t0.y.add(dz).clamp(0, size.sub(1)).toInt()));
  const s00 = load(0, 0), s10 = load(1, 0), s01 = load(0, 1), s11 = load(1, 1);
  const s = mix(mix(s00, s10, f.x), mix(s01, s11, f.x), f.y);
  const packed = mix(mix(s00.w, s10.w, step(0.5, f.x)), mix(s01.w, s11.w, step(0.5, f.x)), step(0.5, f.y));
  const tint = vec3(floor(packed.div(65536)), floor(packed.div(256)).mod(256), packed.mod(256)).div(255);

  // thinning: the cover's own density, then fewer and shorter toward the edge, so no line shows where grass stops
  const dist = spot.sub(cameraPosition.xz).length(), fade = float(1).sub(smoothstep(o.radius * 0.5, o.radius, dist));
  const keep = step(r3, s.y.mul(fade));
  const tall = s.z.mul(float(0.65).add(r4.mul(0.7))).mul(keep).mul(fade.sqrt());

  // the blade: turned by its hash, leaning a little its own way and swaying with the wind, more toward the tip
  const a = r5.mul(Math.PI * 2), dir = vec2(cos(a), sin(a)), y = positionLocal.y;
  const gust = sin(time.mul(1.6).add(spot.x.mul(0.31)).add(spot.y.mul(0.17))).mul(0.5).add(0.5);
  const lean = dir.mul(0.18).add(vec2(0.7, 0.3).mul(gust.mul(0.3))).mul(y.mul(y)).mul(tall);
  const width = float(0.045);
  const world = vec3(
    spot.x.add(dir.y.negate().mul(positionLocal.x).mul(width)).add(lean.x),
    s.x.add(y.mul(tall)),
    spot.y.add(dir.x.mul(positionLocal.x).mul(width)).add(lean.y),
  );

  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
  m.positionNode = world;
  // darker at the root, where the blades shade each other, lighter and a touch warmer at the tip
  m.colorNode = mix(tint.mul(0.45), tint.mul(vec3(1.12, 1.1, 1.0)), y).mul(float(0.85).add(r4.mul(0.3)));
  // lit mostly as the ground under it, so a field reads as soft cover and not as shiny cards
  m.normalNode = transformNormalToView(vec3(dir.y.negate().mul(0.25), 1, dir.x.mul(0.25)).normalize());

  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'grass';
  mesh.frustumCulled = false; // its blades are placed in the shader
  mesh.receiveShadow = true;
  mesh.castShadow = false;

  return {
    mesh,
    /** a new cover map from the chunk worker (same size every time) */
    setMap(c: CoverMap) {
      if (c.res !== res) throw new Error(`cover map is ${c.res} texels a side, grass reads ${res}`);
      (tex.image.data as Float32Array).set(c.data);
      tex.needsUpdate = true;
      origin.value.set(c.x0, c.z0);
      texel.value = c.texel;
    },
    dispose() {
      g.dispose();
      m.dispose();
      tex.dispose();
    },
  };
}
