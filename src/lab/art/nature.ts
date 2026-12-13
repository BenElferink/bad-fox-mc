// Procedural nature for the corners: noise terrain (headlands, forested hills, mesas), real palms, instanced pines,
// desert plants, bushes and banks of mist. Every mesh carries a Surface like the kit's pieces, so each art style
// skins it its own way. Terrain, instanced trees and mist are marked `nobake` (they keep their own buffers).
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTex, rnd, type Surface } from './kit';

// ---------------------------------------------------------------- noise

function hash2(x: number, y: number) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** value noise in [-1, 1] */
export function noise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}
export function fbm(x: number, y: number, oct = 5) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) {
    s += a * noise(x * f + i * 17.3, y * f - i * 9.1);
    f *= 2.03;
    a *= 0.5;
  }
  return s;
}
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const tagged = (m: THREE.Mesh, s: Surface, cast = !s.flat) => {
  m.userData.surface = s;
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
};

// ---------------------------------------------------------------- terrain

export interface TerrainSpec {
  /** centre and size of the square patch, grid cells per side */
  x: number; z: number; size: number; cells: number;
  height: (x: number, z: number) => number;
  /** vertex colour from world position, height and slope (0 flat .. 1 sheer) */
  paint: (x: number, z: number, y: number, slope: number) => THREE.Color;
}

/** A height-field patch with vertex colours; UVs in metres so a texture's `tile` holds. */
export function terrain(s: Surface, t: TerrainSpec) {
  const g = new THREE.PlaneGeometry(t.size, t.size, t.cells, t.cells);
  g.rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + t.x, wz = pos.getZ(i) + t.z;
    pos.setY(i, t.height(wx, wz));
    uv.setXY(i, wx, wz);
  }
  g.computeVertexNormals();
  const nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const c = t.paint(pos.getX(i) + t.x, pos.getZ(i) + t.z, pos.getY(i), 1 - nor.getY(i));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = tagged(new THREE.Mesh(g), s, false);
  m.position.set(t.x, 0, t.z);
  m.userData.nobake = true;
  return m;
}

/** linear blend of colours by t in [0, 1] (used to paint terrain) */
export const ramp = (stops: [number, string][]) => {
  const cs = stops.map(([t, c]) => [t, new THREE.Color(c)] as const);
  return (t: number) => {
    if (t <= cs[0][0]) return cs[0][1].clone();
    for (let i = 1; i < cs.length; i++)
      if (t <= cs[i][0]) return cs[i - 1][1].clone().lerp(cs[i][1], (t - cs[i - 1][0]) / (cs[i][0] - cs[i - 1][0]));
    return cs[cs.length - 1][1].clone();
  };
};

// ---------------------------------------------------------------- palms

/** a swept tube along a curve whose radius follows r(t); UV x runs along it in metres / `along` */
function sweep(curve: THREE.Curve<THREE.Vector3>, r: (t: number) => number, segs: number, radial: number, along = 1) {
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const len = curve.getLength();
  const c = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, c);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      p.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r(t)).add(c);
      pos.setXYZ(k, p.x, p.y, p.z);
      uv.setX(k, (t * len) / along);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** a palm frond: a ribbon folded in a shallow V along its rib, rising then drooping; UV v runs base to tip */
function frondGeo(len: number, width: number, rise: number, droop: number, segs = 12) {
  const P: number[] = [], U: number[] = [], I: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const z = len * t * (1 - 0.12 * t), y = rise * t - droop * t * t;
    const w = width * Math.sin(Math.PI * Math.min(1, 0.08 + t * 0.95)) * (1 - 0.35 * t);
    const fold = w * 0.38;
    P.push(-w, y - fold, z, 0, y, z, w, y - fold, z);
    U.push(0, t, 0.5, t, 1, t);
    if (i) {
      const a = (i - 1) * 3, b = i * 3;
      I.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/** leaflets on a transparent ground, the rib up the middle, tips toward the top (UV v = 1) */
export function frondTex(key: string, light: string, dark: string, dead = false): Surface {
  const map = canvasTex(256, 512, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.lineCap = 'round';
    const n = 46;
    for (let i = 0; i < n; i++) {
      const y = h * (1 - (i + 0.5) / n);
      for (const s of [-1, 1]) {
        if (!dead && rnd() < 0.06) continue; // a missing leaflet
        const reach = (w / 2) * (0.82 + rnd() * 0.18);
        c.strokeStyle = rnd() < 0.5 ? light : dark;
        c.lineWidth = 5 + rnd() * 3;
        c.beginPath();
        c.moveTo(w / 2, y + 6);
        c.quadraticCurveTo(w / 2 + s * reach * 0.5, y - 4, w / 2 + s * reach, y - 26 - rnd() * 10);
        c.stroke();
      }
    }
    c.strokeStyle = dead ? '#6b5434' : '#8c8a4a';
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(w / 2, h);
    c.lineTo(w / 2, 0);
    c.stroke();
  });
  return { key, color: '#ffffff', map, cut: true, rough: 0.75 };
}

/** bark rings for palm trunks: UV x along the trunk, one ring per repeat */
export function ringTex(key: string, a: string, b: string): Surface {
  const map = canvasTex(64, 64, (c, w, h) => {
    const g = c.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, b);
    g.addColorStop(0.25, a);
    g.addColorStop(0.8, a);
    g.addColorStop(1, b);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(0,0,0,0.18)';
    for (let i = 0; i < 40; i++) c.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 6, 1);
  });
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return { key, color: '#ffffff', map, cut: true, rough: 0.95 };
}

export interface PalmLook { trunk: Surface; leaf: Surface; dead: Surface; nut: Surface }

/** A palm: a leaning, ringed trunk and a full crown of drooping fronds, a few dead ones hanging, coconuts. */
export function palm(L: PalmLook, x: number, z: number, h = 8, lean = 0.12, ry = rnd() * Math.PI * 2, y = 0) {
  const p = new THREE.Group();
  p.position.set(x, y, z);
  p.rotation.y = ry;
  const l = lean * h;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0), new THREE.Vector3(l * 0.12, h * 0.33, 0), new THREE.Vector3(l * 0.45, h * 0.68, 0), new THREE.Vector3(l, h, 0),
  ]);
  const trunk = sweep(curve, (t) => (0.24 - 0.07 * t + 0.12 * Math.max(0, 1 - t * 9)) * (1 + 0.05 * Math.cos(t * h * Math.PI * 2 * 2.6)), 28, 9, 0.38);
  p.add(tagged(new THREE.Mesh(trunk), L.trunk));
  const top = curve.getPoint(1);
  const crown = new THREE.Group();
  crown.position.copy(top);
  p.add(crown);
  const boot = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 9));
  boot.position.y = -0.1;
  crown.add(tagged(boot, L.trunk));
  const n = 15;
  for (let k = 0; k < n; k++) {
    const len = 3.4 + rnd() * 1.1;
    const tier = k % 3; // three rings: up, out, down
    const f = new THREE.Mesh(frondGeo(len, 0.62 + rnd() * 0.1, len * (0.42 - tier * 0.14), len * (0.55 + tier * 0.25)));
    f.rotation.order = 'YXZ';
    f.rotation.y = (k / n) * Math.PI * 2 + rnd() * 0.35;
    f.rotation.x = -0.25 + tier * 0.22 + rnd() * 0.1;
    f.rotation.z = (rnd() - 0.5) * 0.4;
    crown.add(tagged(f, L.leaf));
  }
  for (let k = 0; k < 4; k++) {
    const f = new THREE.Mesh(frondGeo(2.6, 0.45, 0.2, 1.6, 8));
    f.rotation.order = 'YXZ';
    f.rotation.y = rnd() * Math.PI * 2;
    f.rotation.x = 0.9 + rnd() * 0.3;
    f.position.y = -0.35;
    crown.add(tagged(f, L.dead));
  }
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    const c = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6));
    c.position.set(Math.cos(a) * 0.24, -0.32 - (k % 2) * 0.1, Math.sin(a) * 0.24);
    crown.add(tagged(c, L.nut));
  }
  return p;
}

// ---------------------------------------------------------------- pines (instanced)

function pineGeo() {
  const parts: THREE.BufferGeometry[] = [];
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const r = 0.46 - i * 0.075, h = 0.36 - i * 0.03, y = 0.16 + i * 0.15;
    const c = new THREE.ConeGeometry(r, h, 10, 1, true);
    const pos = c.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      if (pos.getY(k) < 0) { // the skirt: ragged and drooping
        const j = 0.85 + hash2(k, i * 31) * 0.3;
        pos.setXYZ(k, pos.getX(k) * j, pos.getY(k) - hash2(k + 7, i) * 0.05, pos.getZ(k) * j);
      }
    }
    c.translate(0, y + h / 2, 0);
    c.deleteAttribute('uv');
    c.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2));
    parts.push(c.toNonIndexed());
  }
  const g = mergeGeometries(parts)!;
  g.computeVertexNormals();
  return g;
}

/** Many pines as one instanced mesh: each [x, y, z, height]; colour varies per tree. */
export function pines(leaf: Surface, trunk: Surface, at: [number, number, number, number][], shadows = false) {
  const g = new THREE.Group();
  const fol = new THREE.InstancedMesh(pineGeo(), undefined, at.length);
  const stem = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.02, 0.035, 0.3, 5).translate(0, 0.15, 0), undefined, at.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  at.forEach(([x, y, z, h], i) => {
    e.set((hash2(i, 3) - 0.5) * 0.06, hash2(i, 5) * 6.28, (hash2(i, 9) - 0.5) * 0.06);
    q.setFromEuler(e);
    const w = h * (0.85 + hash2(i, 11) * 0.3);
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, h, w));
    fol.setMatrixAt(i, m);
    stem.setMatrixAt(i, m);
    c.setHSL(0.3 + hash2(i, 13) * 0.06, 0.32 + hash2(i, 17) * 0.15, 0.55 + hash2(i, 19) * 0.35);
    fol.setColorAt(i, c);
  });
  for (const [im, s] of [[fol, leaf], [stem, trunk]] as const) {
    im.userData.surface = s;
    im.userData.nobake = true;
    im.castShadow = shadows;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}

// ---------------------------------------------------------------- realistic trees (Grit): branch cards

/** a fir branch spray on a transparent ground: a twig along u with needles and side shoots */
export function firTex(key: string, light: string, dark: string): Surface {
  const map = canvasTex(512, 160, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    c.lineCap = 'round';
    const needles = (x0: number, y0: number, x1: number, y1: number, len: number) => {
      const n = Math.round(Math.hypot(x1 - x0, y1 - y0) / 3);
      for (let i = 0; i < n; i++) {
        const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, l = len * (1 - t * 0.55);
        const a = Math.atan2(y1 - y0, x1 - x0);
        for (const sgn of [-1, 1]) {
          c.strokeStyle = rnd() < 0.55 ? dark : light;
          c.lineWidth = 2 + rnd() * 1.5;
          const b = a + sgn * (0.9 + rnd() * 0.4);
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l + 2);
          c.stroke();
        }
      }
    };
    const mid = h / 2;
    // a dark backing under the needles, so the shoot stays solid when it is small and mipmapped in the distance
    c.globalAlpha = 0.92;
    c.fillStyle = dark;
    c.beginPath();
    c.moveTo(0, mid - h * 0.3);
    c.quadraticCurveTo(w * 0.5, mid - h * 0.26, w * 0.96, mid + 2);
    c.quadraticCurveTo(w * 0.5, mid + h * 0.26, 0, mid + h * 0.3);
    c.fill();
    c.globalAlpha = 1;
    for (let k = 0; k < 7; k++) { // side shoots, alternating, sweeping towards the tip
      const x = w * (0.1 + k * 0.12), sgn = k % 2 ? 1 : -1, len = w * (0.3 - k * 0.03);
      needles(x, mid, x + len * 0.85, mid + sgn * h * (0.36 - k * 0.03), 20 - k);
    }
    needles(0, mid, w * 0.98, mid + 4, 26);
    c.strokeStyle = '#4a3a2a';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(0, mid);
    c.lineTo(w * 0.9, mid + 3);
    c.stroke();
  });
  return { key, color: '#ffffff', map, cut: true, rough: 0.85 };
}

/** a broadleaf cluster: overlapping leaves on a transparent ground */
export function leafTex(key: string, light: string, dark: string): Surface {
  const map = canvasTex(256, 256, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * w * 0.44;
      const x = w / 2 + Math.cos(a) * r, y = h / 2 + Math.sin(a) * r;
      c.fillStyle = rnd() < 0.5 ? dark : light;
      c.beginPath();
      c.ellipse(x, y, 7 + rnd() * 4, 3.5 + rnd() * 2, rnd() * Math.PI, 0, Math.PI * 2);
      c.fill();
    }
  });
  return { key, color: '#ffffff', map, cut: true, rough: 0.8 };
}

/** normals that bulge out from the tree's axis and up: foliage lit as a soft volume, not as flat cards */
function bulge(g: THREE.BufferGeometry, cy: (y: number) => number) {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const n = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), (p.getY(i) - cy(p.getY(i))) * 0.6 + 0.35, p.getZ(i)).normalize();
    n.set([v.x, v.y, v.z], i * 3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  return g;
}

/** one card quad from a to the tip along dir, `w` wide, twisted by `roll` about its length */
function card(len: number, w: number, roll: number) {
  const g = new THREE.PlaneGeometry(len, w).translate(len / 2, 0, 0).rotateX(Math.PI / 2 + roll);
  return g.toNonIndexed();
}

/** a fir of height 1: whorls of drooping branch cards, two crossed cards each, shortening to a spire */
function firGeo() {
  const parts: THREE.BufferGeometry[] = [];
  const whorls = 12;
  for (let i = 0; i < whorls; i++) {
    const t = i / (whorls - 1), y = 0.14 + t * 0.78, len = 0.09 + 0.28 * (1 - t) ** 1.05, k = i < whorls - 2 ? 7 : 5;
    for (let j = 0; j < k; j++) {
      const yaw = (j / k) * Math.PI * 2 + i * 0.9 + hash2(i, j) * 0.4, droop = 0.18 + 0.32 * (1 - t) + hash2(j, i) * 0.12;
      for (const roll of [0, Math.PI / 2]) {
        const c = card(len, len * 0.34, roll);
        c.rotateZ(-droop).rotateY(yaw).translate(0, y, 0);
        parts.push(c);
      }
    }
  }
  // the leader: crossed shoot cards standing up from the top whorl to the tip, over the end of the trunk
  for (const r of [0, Math.PI / 2]) parts.push(card(0.16, 0.06, 0).rotateZ(Math.PI / 2).rotateY(r).translate(0, 0.84, 0));
  return bulge(mergeGeometries(parts)!, () => 0.55);
}

/** a broadleaf of height 1: leaf clusters (three crossed cards each) round a crown */
function broadGeo() {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4, r = 0.08 + hash2(i, 3) * 0.2, y = 0.45 + hash2(i, 7) * 0.45, sz = 0.28 + hash2(i, 9) * 0.12;
    for (const [rx, ry] of [[0, 0], [Math.PI / 2, 0], [Math.PI / 2, Math.PI / 2]] as const) {
      parts.push(new THREE.PlaneGeometry(sz, sz).rotateX(rx).rotateY(ry + a).translate(Math.cos(a) * r, y, Math.sin(a) * r).toNonIndexed());
    }
  }
  return bulge(mergeGeometries(parts)!, () => 0.68);
}

/**
 * A fir of height 1 for close range: twenty whorls of branches round a dark core that hides the trunk. Each branch is
 * a spray of three cards in a shallow V (never one standing on edge), drooping to its tip, with short fillers by the
 * trunk; the crown narrows to a leader of small upturned sprays.
 */
function firCloseGeo() {
  const parts: THREE.BufferGeometry[] = [];
  const whorls = 24;
  for (let i = 0; i < whorls; i++) {
    const t = i / (whorls - 1), y = 0.1 + t * 0.82, len = 0.05 + 0.29 * (1 - t) ** 1.1, k = t > 0.85 ? 7 : 13;
    for (let j = 0; j < k; j++) {
      const yaw = (j / k) * Math.PI * 2 + i * 1.3 + hash2(i, j) * 0.5, droop = 0.12 + 0.3 * (1 - t) + hash2(j, i) * 0.1;
      for (const [roll, f] of [[0, 1], [0.5, 0.82], [-0.5, 0.82]] as const) {
        const c = card(len * f, len * 0.6 * f, roll);
        c.rotateZ(-droop).rotateY(yaw).translate(0, y, 0);
        parts.push(c);
      }
      const fill = card(len * 0.55, len * 0.55, 0); // short shoots by the trunk
      fill.rotateZ(-droop * 0.6).rotateY(yaw + 0.35).translate(0, y + 0.012, 0);
      parts.push(fill);
    }
  }
  for (let j = 0; j < 4; j++) parts.push(card(0.07, 0.04, 0).rotateZ(1.1).rotateY(j * 1.57).translate(0, 0.93, 0)); // the leader
  return bulge(mergeGeometries(parts)!, () => 0.55);
}

/** Close-range firs (each [x, y, z, height]): `firCloseGeo` crowns over a dark core cone, the trunk only below them. */
export function closeFirs(leaf: Surface, trunk: Surface, core: Surface, at: [number, number, number, number][], shadows = true) {
  const g = new THREE.Group();
  const fol = new THREE.InstancedMesh(firCloseGeo(), undefined, at.length);
  const coreM = new THREE.InstancedMesh(new THREE.ConeGeometry(0.06, 0.84, 7).translate(0, 0.52, 0), undefined, at.length);
  const stem = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.012, 0.026, 0.4, 8).translate(0, 0.2, 0), undefined, at.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  at.forEach(([x, y, z, h], i) => {
    e.set((hash2(i, 3) - 0.5) * 0.04, hash2(i, 5) * 6.28, (hash2(i, 9) - 0.5) * 0.04);
    q.setFromEuler(e);
    const w = h * (0.85 + hash2(i, 11) * 0.25);
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, h, w));
    for (const im of [fol, coreM, stem]) im.setMatrixAt(i, m);
    c.setHSL(0.2 + hash2(i, 13) * 0.1, 0.16, 0.74 + hash2(i, 19) * 0.22);
    fol.setColorAt(i, c);
  });
  for (const [im, s] of [[fol, leaf], [coreM, core], [stem, trunk]] as const) {
    im.userData.surface = s;
    im.userData.nobake = true;
    im.castShadow = shadows;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}

/**
 * A broadleaf of height 1 for close range: a dense, lumpy crown of leaf clusters (three cards each) over a shell and
 * a few sub-crowns, a dark core inside so no sky shows through its middle, a trunk forking into limbs below it.
 */
function oakCloseGeo() {
  const parts: THREE.BufferGeometry[] = [];
  const lobes: [number, number, number, number][] = [[0, 0.66, 0, 0.34], [0.2, 0.6, 0.08, 0.2], [-0.18, 0.63, -0.1, 0.21], [0.05, 0.8, -0.16, 0.19], [-0.08, 0.56, 0.2, 0.19]];
  let n = 0;
  for (const [lx, ly, lz, lr] of lobes) {
    const count = Math.round(lr * 260);
    for (let i = 0; i < count; i++, n++) {
      const t = (i + 0.5) / count, phi = Math.acos(1 - 2 * t), th = i * 2.39996;
      const r = lr * (0.78 + hash2(n, 2) * 0.28);
      const x = lx + Math.sin(phi) * Math.cos(th) * r, y = ly + Math.cos(phi) * r * 0.82, z = lz + Math.sin(phi) * Math.sin(th) * r;
      const sz = 0.13 + hash2(n, 4) * 0.07;
      for (const [rx, ry] of [[0, 0], [1.2, 0.5], [-1.0, 1.6]] as const) {
        parts.push(new THREE.PlaneGeometry(sz, sz).rotateX(rx + hash2(n, 6)).rotateY(ry + th).translate(x, y, z).toNonIndexed());
      }
    }
  }
  return bulge(mergeGeometries(parts)!, () => 0.66);
}
function oakWood() {
  const limbs: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.028, 0.05, 0.5, 8).translate(0, 0.25, 0)];
  for (const [ax, az, len] of [[0.5, 0.2, 0.3], [-0.45, -0.3, 0.28], [0.1, -0.55, 0.26], [-0.2, 0.55, 0.25]] as const) {
    const l = new THREE.CylinderGeometry(0.012, 0.024, len, 6).translate(0, len / 2, 0);
    l.rotateX(az).rotateZ(-ax).translate(0, 0.44, 0);
    limbs.push(l);
  }
  return mergeGeometries(limbs.map((l) => l.toNonIndexed()))!;
}

/** Close-range broadleaves (each [x, y, z, height]): `oakCloseGeo` crowns over a dark core, trunk and limbs. */
export function closeOaks(leaf: Surface, trunk: Surface, core: Surface, at: [number, number, number, number][]) {
  const g = new THREE.Group();
  const fol = new THREE.InstancedMesh(oakCloseGeo(), undefined, at.length);
  const coreM = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10).scale(0.3, 0.24, 0.3).translate(0, 0.66, 0), undefined, at.length);
  const wood = new THREE.InstancedMesh(oakWood(), undefined, at.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  at.forEach(([x, y, z, h], i) => {
    e.set(0, hash2(i, 5) * 6.28, 0);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(h * (0.95 + hash2(i, 11) * 0.2), h, h * (0.95 + hash2(i, 7) * 0.2)));
    for (const im of [fol, coreM, wood]) im.setMatrixAt(i, m);
    c.setHSL(0.2 + hash2(i, 13) * 0.1, 0.16, 0.78 + hash2(i, 19) * 0.2);
    fol.setColorAt(i, c);
  });
  for (const [im, s] of [[fol, leaf], [coreM, core], [wood, trunk]] as const) {
    im.userData.surface = s;
    im.userData.nobake = true;
    im.castShadow = true;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}

/** Many realistic trees as instanced meshes: each [x, y, z, height]; `kind` picks fir or broadleaf. */
export function trees(kind: 'fir' | 'broad', leaf: Surface, trunk: Surface, at: [number, number, number, number][], shadows = false) {
  const g = new THREE.Group();
  const fol = new THREE.InstancedMesh(kind === 'fir' ? firGeo() : broadGeo(), undefined, at.length);
  const stemGeo = kind === 'fir'
    ? new THREE.CylinderGeometry(0.008, 0.022, 0.8, 6).translate(0, 0.4, 0) // ends inside the crown
    : new THREE.CylinderGeometry(0.02, 0.045, 0.62, 7).translate(0, 0.31, 0);
  const stem = new THREE.InstancedMesh(stemGeo, undefined, at.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  at.forEach(([x, y, z, h], i) => {
    e.set((hash2(i, 3) - 0.5) * 0.05, hash2(i, 5) * 6.28, (hash2(i, 9) - 0.5) * 0.05);
    q.setFromEuler(e);
    const w = h * (kind === 'fir' ? 0.9 + hash2(i, 11) * 0.3 : 0.8 + hash2(i, 11) * 0.3);
    m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, h, w));
    fol.setMatrixAt(i, m);
    stem.setMatrixAt(i, m);
    c.setHSL(0.2 + hash2(i, 13) * 0.12, 0.18, 0.72 + hash2(i, 19) * 0.26); // a near-white tint: each tree a little lighter or yellower
    fol.setColorAt(i, c);
  });
  for (const [im, s] of [[fol, leaf], [stem, trunk]] as const) {
    im.userData.surface = s;
    im.userData.nobake = true;
    im.castShadow = shadows;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    g.add(im);
  }
  return g;
}

// ---------------------------------------------------------------- mist

/** a soft, uneven disc of white: the alpha of a mist bank */
export function mistSurface(key: string, color: string, opacity: number): Surface {
  const map = canvasTex(256, 256, (c, w, h) => {
    const img = c.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const dx = x / w - 0.5, dy = y / h - 0.5, r = Math.hypot(dx, dy) * 2;
        const n = fbm(x / 40, y / 40, 4) * 0.5 + 0.5;
        const a = Math.max(0, 1 - r) ** 1.4 * (0.45 + n * 0.75);
        const o = (y * w + x) * 4;
        img.data.set([255, 255, 255, Math.min(255, a * 255)], o);
      }
    c.putImageData(img, 0, 0);
  });
  return { key, color, map, mist: true, flat: true, opacity };
}

/** horizontal banks of mist: each [x, y, z, radius] */
export function mist(s: Surface, banks: [number, number, number, number][]) {
  const g = new THREE.Group();
  banks.forEach(([x, y, z, r], i) => {
    const m = tagged(new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 1.3)), s, false);
    m.rotation.set(-Math.PI / 2, 0, hash2(i, 23) * 6.28);
    m.position.set(x, y, z);
    m.userData.nobake = true;
    m.renderOrder = 2;
    g.add(m);
  });
  return g;
}

// ---------------------------------------------------------------- desert plants and bushes

/** a ribbed column (saguaro) of radius r and height h, its base at y = 0 */
function ribbed(r: number, h: number) {
  const g = new THREE.CylinderGeometry(r, r * 1.05, h, 24, 6);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const a = Math.atan2(pos.getZ(i), pos.getX(i)), k = 1 + 0.09 * Math.cos(a * 12);
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i), pos.getZ(i) * k);
  }
  g.translate(0, h / 2, 0);
  g.computeVertexNormals();
  return g;
}

/** A saguaro: a ribbed trunk with a domed top and up to three upturned arms. */
export function saguaro(s: Surface, x: number, z: number, h = 6, arms = 2) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = rnd() * Math.PI * 2;
  const r = 0.26 + h * 0.012;
  g.add(tagged(new THREE.Mesh(ribbed(r, h)), s));
  const cap = new THREE.Mesh(new THREE.SphereGeometry(r * 1.02, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2));
  cap.position.y = h;
  g.add(tagged(cap, s));
  for (let k = 0; k < arms; k++) {
    const a = (k / arms) * Math.PI * 2 + rnd() * 0.8, ar = r * 0.72;
    const y0 = h * (0.38 + rnd() * 0.25), out = 0.7 + rnd() * 0.3, up = h * (0.25 + rnd() * 0.15);
    const arm = new THREE.Group();
    arm.position.y = y0;
    arm.rotation.y = a;
    const hor = new THREE.Mesh(new THREE.CylinderGeometry(ar, ar, out, 14));
    hor.rotation.z = Math.PI / 2;
    hor.position.x = out / 2;
    const elbow = new THREE.Mesh(new THREE.SphereGeometry(ar, 14, 10));
    elbow.position.x = out;
    const vert = new THREE.Mesh(ribbed(ar, up));
    vert.position.x = out;
    const top = new THREE.Mesh(new THREE.SphereGeometry(ar, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2));
    top.position.set(out, up, 0);
    for (const m of [hor, elbow, vert, top]) arm.add(tagged(m, s));
    g.add(arm);
  }
  return g;
}

/** An agave or yucca rosette: stiff tapering blades fanning out of the ground. */
export function agave(s: Surface, x: number, z: number, size = 1, blades = 18) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  for (let k = 0; k < blades; k++) {
    const len = size * (0.6 + rnd() * 0.5);
    const b = new THREE.Mesh(new THREE.ConeGeometry(0.07 * size, len, 4).scale(1, 1, 0.35).translate(0, len / 2, 0));
    b.rotation.order = 'YXZ';
    b.rotation.y = (k / blades) * Math.PI * 2 * 2.618;
    b.rotation.x = 0.25 + (k / blades) * 0.9;
    g.add(tagged(b, s));
  }
  return g;
}

/** A leafy bush: a lumpy, flattened ball. */
export function bush(s: Surface, x: number, y: number, z: number, r = 0.8, squash = 0.75) {
  const geo = new THREE.IcosahedronGeometry(1, 3);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const ox = rnd() * 100, oz = rnd() * 100;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
    const k = 1 + 0.22 * noise(vx * 2.3 + ox, vz * 2.3 + vy * 1.7 + oz) + 0.08 * noise(vx * 7 + oz, vy * 7 + ox);
    pos.setXYZ(i, vx * k * r, Math.max(vy * k * r * squash, -0.05), vz * k * r);
  }
  geo.computeVertexNormals();
  const m = tagged(new THREE.Mesh(geo), s);
  m.position.set(x, y, z);
  return m;
}
