// Grass: blades drawn by the GPU around the camera, never placed by a CPU loop. One small blade, drawn `count` times
// in clumps. Each clump has a cell on a grid snapped to the camera; each blade in it is placed, sized, bent and turned
// by an integer hash of its clump's cell and its own number, so nothing repeats and nothing swims as the camera moves.
// Every blade reads the cover map (cover/map.ts) for the ground's height, the cover's density and height, and the
// land's colour, and takes the ground's colour through the same field patches as the ground (look/materials.ts's
// landTint): darker at the root, lit as the ground under it. Farther out the blades thin, widen and fade into the
// ground's colour, so there is no edge and nothing thin enough to shimmer. Wind sways the tips.
// Two layers draw the same field: the blades within `near` of the camera in five segments, the rest in two (three
// triangles, not nine), so the far grass costs a third as much; a blade is the same blade in either layer (its clump's
// cell and number decide it), so the change of layer never shows.
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cos, float, floor, fract, hash, instanceIndex, ivec2, mix, sin, smoothstep, step, textureLoad, time, transformNormalToView, uint, uniform, vec2, vec3 } from 'three/tsl';
import { landTint, SPECULAR } from '../look/materials';
import type { CoverMap } from './map';

export interface GrassOptions {
  /** blades drawn (desktop 400,000, phones 64,000) */
  count: number;
  /** how far from the camera blades grow, metres */
  radius: number;
  /** how far from the camera blades keep all five segments, metres (desktop 7, phones 4.5) */
  near: number;
}

/** blades a clump */
const CLUMP = 12;

/** a blade one unit tall and one wide at the root: `SEG` tapering segments and a tip */
function blade(SEG: number) {
  const pos: number[] = [], idx: number[] = [];
  for (let k = 0; k < SEG; k++) {
    const y = k / SEG, half = 0.5 * (1 - Math.pow(y, 1.15) * 0.88);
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
  const clumps = Math.floor(o.count / CLUMP), G = Math.ceil(Math.sqrt(clumps)), spacing = (2 * o.radius) / G;
  // about 205 blades a square metre on desktop; a sparser tier gets wider blades, so the near ground is hidden on both
  const perM2 = (G * G * CLUMP) / (4 * o.radius * o.radius), widen = Math.min(2, Math.max(1, Math.sqrt(205 / perM2)));
  const Gn = Math.min(G, Math.max(1, Math.round((2 * o.near) / spacing)));

  const res = 256, tex = new THREE.DataTexture(new Float32Array(res * res * 4), res, res, THREE.RGBAFormat, THREE.FloatType);
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  const origin = uniform(new THREE.Vector2(0, 0)), texel = uniform(1), size = uniform(res);

  /** one layer: `seg` segments a blade, the middle `side` cells of the field's grid, less the middle `hole` cells */
  const layer = (seg: number, side: number, hole: number) => {
    const b = blade(seg), g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
    g.setIndex(b.idx);
    g.instanceCount = side * side * CLUMP;

    // this blade's clump: its cell around the camera, as whole cell numbers, and a seed that is a whole number too
    const c = instanceIndex.div(CLUMP), k = instanceIndex.mod(CLUMP);
    const cam = floor(cameraPosition.xz.div(spacing));
    const dx = float(c.mod(side)).sub(Math.floor(side / 2)), dz = float(c.div(side)).sub(Math.floor(side / 2));
    const ix = dx.add(cam.x), iz = dz.add(cam.y);
    // (the far layer leaves out the cells the near one draws: the same offsets from the camera's cell)
    const lo = -Math.floor(hole / 2) - 0.5, hi = hole - 1 - Math.floor(hole / 2) + 0.5;
    const outside = hole ? float(1).sub(step(lo, dx).mul(step(dx, hi)).mul(step(lo, dz)).mul(step(dz, hi))) : float(1);
    const cu = ix.add(32768).toUint().mul(65536).add(iz.add(32768).toUint());
    const bu = cu.bitXor(k.mul(uint(0x9e3779b9)));
    const salt = (n: number) => uint((Math.imul(n + 1, 0x632be5ab) >>> 0));
    const rc = (n: number) => hash(cu.add(salt(n))), rb = (n: number) => hash(bu.add(salt(n + 16)));

    // the clump's centre and size, then this blade's spot in it
    const centre = vec2(ix.add(0.5).add(rc(0).sub(0.5).mul(0.8)), iz.add(0.5).add(rc(1).sub(0.5).mul(0.8))).mul(spacing);
    const reach = float(spacing).mul(float(0.55).add(rc(2).mul(0.35)));
    const ang = rb(0).mul(Math.PI * 2), out = vec2(cos(ang), sin(ang)), off = rb(1).sqrt();
    // (a quarter of the blades grow loose anywhere in the cell, between the clumps)
    const loose = step(rb(10), float(0.25));
    const anywhere = vec2(ix.add(rb(11)), iz.add(rb(12))).mul(spacing);
    const spot = mix(centre.add(out.mul(off.mul(reach))), anywhere, loose);

    // the cover map there: height, density and blade height bilinear, the land's colour from the nearest texel
    const t = spot.sub(origin).div(texel).sub(0.5), t0 = floor(t), f = fract(t);
    const load = (dx: number, dz: number) => textureLoad(tex, ivec2(t0.x.add(dx).clamp(0, size.sub(1)).toInt(), t0.y.add(dz).clamp(0, size.sub(1)).toInt()));
    const s00 = load(0, 0), s10 = load(1, 0), s01 = load(0, 1), s11 = load(1, 1);
    const s = mix(mix(s00, s10, f.x), mix(s01, s11, f.x), f.y);
    // (density from the thinnest of the four texels, so no blade grows within a texel of a road's deck; none off the
    // map, which is centred on the view's focus and can lie away from the camera in an orbit view)
    const inside = step(0, t.x).mul(step(0, t.y)).mul(step(t.x, size.sub(1))).mul(step(t.y, size.sub(1)));
    const thin = s00.y.min(s10.y).min(s01.y).min(s11.y).mul(inside);
    const packed = mix(mix(s00.w, s10.w, step(0.5, f.x)), mix(s01.w, s11.w, step(0.5, f.x)), step(0.5, f.y));
    const enc = vec3(floor(packed.div(65536)), floor(packed.div(256)).mod(256), packed.mod(256)).div(255);
    const land = enc.mul(enc);

    // thinning: the cover's own density, then fewer clumps and lower blades toward the edge of the radius
    const dist = spot.sub(cameraPosition.xz).length();
    const many = float(1).sub(smoothstep(o.radius * 0.25, o.radius * 0.95, dist));
    // (clumps fuller or sparser, so they don't sit in an even pattern)
    const keep = outside.mul(step(rc(4), thin.mul(many))).mul(step(rb(7), thin.mul(0.4).add(0.6))).mul(step(rb(9), rc(6).mul(0.55).add(0.45)));
    const low = float(1).sub(smoothstep(o.radius * 0.3, o.radius, dist));
    const tall = s.z.mul(float(0.6).add(rc(3).mul(0.6))).mul(float(0.6).add(rb(4).mul(rb(4)).mul(0.8)))
      .mul(float(1).sub(off.mul(0.35))).mul(keep).mul(low);

    // the blade: bent mostly away from its clump's centre, its face across the bend, the wind on top, more toward the tip
    const bendA = ang.add(rb(2).sub(0.5).mul(1.4)), bend = vec2(cos(bendA), sin(bendA)), arc = float(0.3).add(rb(5).mul(0.6));
    const faceA = bendA.add(Math.PI / 2).add(rb(3).sub(0.5).mul(0.8)), across = vec2(cos(faceA), sin(faceA));
    // (the blade's own coordinates from its attribute: once positionNode is set, three assigns the placed position back
    // to the local position node, so the colour would read metres above the sea for its height up the blade)
    const own0 = attribute<'vec3'>('position', 'vec3'), y = own0.y, y2 = y.mul(y);
    const gust = sin(time.mul(1.3).add(spot.x.mul(0.21)).add(spot.y.mul(0.13))).mul(0.5).add(0.5);
    const flutter = sin(time.mul(4.1).add(rb(6).mul(Math.PI * 2)));
    const sway = bend.mul(arc).add(vec2(0.8, 0.6).mul(gust.mul(0.18).add(flutter.mul(0.04)))).mul(y2.mul(y).mul(0.6).add(y2.mul(0.4))).mul(tall);
    const width = float(0.022).add(rb(6).mul(0.022)).mul(widen).mul(float(1).add(dist.mul(0.05)));
    const world = vec3(
      spot.x.add(across.x.mul(own0.x).mul(width)).add(sway.x),
      s.x.add(y.mul(tall).mul(float(1).sub(arc.mul(y2).mul(0.45)))),
      spot.y.add(across.y.mul(own0.x).mul(width)).add(sway.y),
    );

    // the colour: the ground's own (as the ground material paints it, before its textures' grain), darker at the root
    // where the blades shade each other, each clump a little drier or greener, and, from a few metres out, more and more
    // the ground's colour, so the far blades never flicker and the edge never shows
    // (as the ground shows on screen: its scanned grain makes it greener and deeper than the flat land colour, so the land
    // colour per channel as measured against the ground beside a fading field)
    const ground = landTint(spot, land).mul(0.94).mul(vec3(0.78, 0.97, 0.4));
    // each blade a little yellower or bluer green; one in nine dry, the colour of straw; a dark root, a light tip
    const hue = mix(vec3(0.94, 1, 1.08), vec3(1.08, 1.03, 0.84), rc(5).mul(0.5).add(rb(13).mul(0.5)));
    const dry = step(rb(14), float(0.11).add(rc(7).mul(0.08)));
    const straw = vec3(ground.y.mul(1.25), ground.y.mul(1.05), ground.y.mul(0.55));
    const own = mix(ground.mul(hue), straw, dry).mul(mix(float(0.55), float(1.3), y.pow(0.7))).mul(float(0.85).add(rb(8).mul(0.3)));
    const m = new THREE.MeshPhysicalNodeMaterial({ side: THREE.DoubleSide, roughness: 0.95, metalness: 0 });
    m.specularIntensityNode = float(SPECULAR);
    m.positionNode = world;
    m.colorNode = mix(own, ground, smoothstep(2, o.radius * 0.6, dist));
    m.aoNode = mix(float(0.75), float(1), y);
    // lit as the ground under it: an upward normal, leaning a little the blade's way
    m.normalNode = transformNormalToView(vec3(bend.x.mul(0.2), 1, bend.y.mul(0.2)).normalize());

    const mesh = new THREE.Mesh(g, m);
    mesh.name = seg > 2 ? 'grass near' : 'grass far';
    mesh.frustumCulled = false; // its blades are placed in the shader
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    return mesh;
  };

  const group = new THREE.Group();
  group.name = 'grass';
  group.add(layer(5, Gn, 0), layer(2, G, Gn));

  return {
    mesh: group,
    /**
     * Each frame, how high the eye stands above the ground under it: the blades stand within `radius` of the spot right
     * below the eye, however high it is, so from well above (twice the radius) the field is a small patch under the eye
     * that no level view has in frame, and it is not drawn at all (from the county overview it was some 300,000
     * triangles on phones). It goes at once, not faded, so the height is out of a chase camera's reach, on a bridge too.
     */
    follow(eyeAboveGround: number) {
      group.visible = eyeAboveGround < o.radius * 2;
    },
    /** a new cover map from the chunk worker (same size every time) */
    setMap(cm: CoverMap) {
      if (cm.res !== res) throw new Error(`cover map is ${cm.res} texels a side, grass reads ${res}`);
      (tex.image.data as Float32Array).set(cm.data);
      tex.needsUpdate = true;
      origin.value.set(cm.x0, cm.z0);
      texel.value = cm.texel;
    },
    dispose() {
      for (const o of group.children) {
        const m = o as THREE.Mesh;
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      tex.dispose();
    },
  };
}
