// Procedural trees, shrubs and grass built from real leaf scans (ambientCG leaf sets), drawn as instanced cards.
import * as THREE from 'three';
import { rng, merge, place, canvasTex, shared, clamp, isPhone } from './lib.js';

// ---------- leaf sprites: split a leaf-set atlas into its separate leaves ----------
async function sprites(url) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); g.drawImage(img, 0, 0, S, S);
  const a = g.getImageData(0, 0, S, S).data, seen = new Uint8Array(S * S), boxes = [];
  for (let i = 0; i < S * S; i++) {
    if (seen[i] || a[i * 4 + 3] < 60) continue;
    let x0 = S, y0 = S, x1 = 0, y1 = 0, n = 0; const st = [i]; seen[i] = 1;
    while (st.length) {
      const j = st.pop(), x = j % S, y = (j / S) | 0; n++;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      for (const k of [j - 1, j + 1, j - S, j + S]) if (k >= 0 && k < S * S && !seen[k] && a[k * 4 + 3] >= 60 && Math.abs((k % S) - x) <= 1) { seen[k] = 1; st.push(k); }
    }
    if (n > 40) { const f = img.width / S; boxes.push([x0 * f, y0 * f, (x1 - x0 + 1) * f, (y1 - y0 + 1) * f]); }
  }
  return { img, boxes };
}
const drawLeaf = (g, sp, b, x, y, size, rot, shade = 1) => {
  const [bx, by, bw, bh] = b, k = size / Math.max(bw, bh);
  g.save(); g.translate(x, y); g.rotate(rot);
  g.filter = shade !== 1 ? `brightness(${shade.toFixed(2)})` : 'none';
  g.drawImage(sp.img, bx, by, bw, bh, -bw * k / 2, -bh * k / 2, bw * k, bh * k); g.restore();
};

// cluster cards: many small leaves composed into one alpha texture
function clusterTex(sp, kind, seed = 3) {
  const R = rng(seed);
  const W = kind === 'frond' ? 1024 : 512, H = kind === 'frond' ? 256 : 512;
  return canvasTex(W, H, (g) => {
    if (kind === 'broad' || kind === 'olive') {
      const n = kind === 'broad' ? 150 : 110;
      for (let i = 0; i < n; i++) {
        const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 215, x = 256 + Math.cos(a) * r, y = 256 + Math.sin(a) * r * 0.92;
        const sz = kind === 'broad' ? R.range(46, 74) : R.range(60, 92);
        drawLeaf(g, sp, R.pick(sp.boxes), x, y, sz, a + R.range(-0.8, 0.8) + Math.PI / 2, R.range(0.62, 1.12) * (0.75 + 0.35 * (1 - y / 512)));
      }
    } else if (kind === 'pine') {
      // a drooping branch seen from above: fronds fanned from the left edge
      g.strokeStyle = '#4a3423'; g.lineWidth = 9; g.beginPath(); g.moveTo(0, 256); g.lineTo(470, 256); g.stroke();
      for (let i = 0; i < 26; i++) {
        const t = i / 26, x = 20 + t * 450, side = i % 2 ? 1 : -1;
        drawLeaf(g, sp, R.pick(sp.boxes), x + 40, 256 + side * R.range(30, 120) * (1 - t * 0.5), R.range(150, 230) * (1 - t * 0.45), side * R.range(0.5, 1.1) + R.range(-0.2, 0.2), R.range(0.7, 1.1));
      }
      for (let i = 0; i < 8; i++) drawLeaf(g, sp, R.pick(sp.boxes), 120 + i * 48, 256 + R.range(-20, 20), R.range(140, 200), R.range(-0.2, 0.2), R.range(0.8, 1.15));
    } else if (kind === 'frond') {
      // palm frond: a rib with narrow leaflets both sides
      g.strokeStyle = '#7a6a3a'; g.lineWidth = 7; g.beginPath(); g.moveTo(0, 128); g.quadraticCurveTo(512, 118, 1020, 128); g.stroke();
      for (let i = 0; i < 64; i++) {
        const t = i / 64, x = 20 + t * 990, side = i % 2 ? 1 : -1, len = 210 * Math.sin(Math.PI * (0.12 + t * 0.85));
        drawLeaf(g, sp, R.pick(sp.boxes), x + side * 6 + len * 0.18, 128 + side * len * 0.45, len, side * 1.25 + Math.PI / 2 + R.range(-0.08, 0.08), R.range(0.75, 1.05));
      }
    }
  });
}
function grassTex(tone, seed = 9) {
  const R = rng(seed);
  return canvasTex(256, 256, (g) => {
    for (let i = 0; i < 70; i++) {
      const x = R.range(10, 246), h = R.range(120, 250), lean = R.range(-40, 40), w = R.range(3, 7);
      const gr = g.createLinearGradient(0, 256, 0, 256 - h);
      gr.addColorStop(0, tone[0]); gr.addColorStop(0.55, tone[1]); gr.addColorStop(1, tone[2]);
      g.fillStyle = gr; g.beginPath(); g.moveTo(x - w, 256); g.quadraticCurveTo(x + lean * 0.4, 256 - h * 0.6, x + lean, 256 - h); g.quadraticCurveTo(x + lean * 0.4 + w * 0.3, 256 - h * 0.6, x + w, 256); g.fill();
    }
  });
}
function barkTex(tone) {
  const R = rng(5);
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = tone; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(0,0,0,${R.range(0.05, 0.3)})`; g.fillRect(R() * w, R() * h, R.range(1, 4), R.range(10, 60)); }
    for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(255,240,220,${R.range(0.03, 0.1)})`; g.fillRect(R() * w, R() * h, R.range(1, 3), R.range(6, 30)); }
  }, { rep: [1, 1] });
}

// ---------- wind ----------
function windy(mat, amp = 1, cards = true) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.time;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 ip = vec3(0.0);
      #endif
      float ph = ip.x * 0.13 + ip.z * 0.17;
      float hgt = max(position.y, 0.0);
      float sway = (sin(uTime * 1.3 + ph) * 0.6 + sin(uTime * 2.7 + ph * 1.7) * 0.25) * ${(0.18 * amp).toFixed(4)} * (hgt * 0.1) * (hgt * 0.1);
      transformed.x += sway; transformed.z += sway * 0.6;
      ${cards ? `transformed += normal * sin(uTime * 3.1 + ph + position.y * 2.0) * ${(0.03 * amp).toFixed(3)};` : ''}`);
  };
  return mat;
}

// ---------- tree recipes: return {trunk, crown} geometries in metres, base at origin ----------
function quad(w, h, ox = 0, oy = 0) { const g = new THREE.PlaneGeometry(w, h); g.translate(ox, oy, 0); return g; }
function sphereNormals(g, c, mix = 0.85) {
  const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), m = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).sub(c).normalize(); m.fromBufferAttribute(n, i); m.lerp(v, mix).normalize(); n.setXYZ(i, m.x, m.y, m.z); }
  return g;
}
function aoColor(g, y0, y1, lo = 0.45) {
  const p = g.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const t = clamp((p.getY(i) - y0) / (y1 - y0), 0, 1), s = lo + (1 - lo) * t; a[i * 3] = a[i * 3 + 1] = a[i * 3 + 2] = s; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
function trunkGeo(R, h, r0, r1, bend = 0.2, branches = 0, by = 0.55) {
  const gs = [];
  const t = new THREE.CylinderGeometry(r1, r0, h, 7, 4, true); t.translate(0, h / 2, 0);
  const p = t.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i) / h; p.setX(i, p.getX(i) + Math.sin(y * 2.4) * bend * y); }
  gs.push(t);
  for (let i = 0; i < branches; i++) {
    const L = h * R.range(0.3, 0.45), b = new THREE.CylinderGeometry(r1 * 0.5, r1 * 0.9, L, 5, 1, true); b.translate(0, L / 2, 0);
    place(b, 0, h * R.range(by, 0.85), 0, R() * 6.28, R.range(0.6, 1.0)); gs.push(b);
  }
  return aoColor(merge(gs.map(g => g.toNonIndexed())), 0, h * 0.6, 0.5);
}
const RECIPES = {
  broad(R) {
    const h = R.range(4.5, 6.5), cy = h + 1.2, rx = R.range(2.6, 3.4), ry = rx * 0.8;
    const cards = [];
    for (let i = 0; i < 46; i++) {
      const u = R() * 2 - 1, a = R() * Math.PI * 2, s = Math.sqrt(1 - u * u), q = quad(R.range(2.0, 2.8), R.range(2.0, 2.8));
      const x = Math.cos(a) * s * rx * R.range(0.55, 1), y = u * ry * R.range(0.55, 1), z = Math.sin(a) * s * rx * R.range(0.55, 1);
      q.lookAt(new THREE.Vector3(x, y * 0.5, z)); place(q, x, cy + y, z); cards.push(q);
    }
    const crown = sphereNormals(aoColor(merge(cards), cy - ry, cy + ry, 0.4), new THREE.Vector3(0, cy, 0));
    return { trunk: trunkGeo(R, h + 0.6, 0.22, 0.12, 0.25, 4), crown, h: cy + ry };
  },
  pine(R) {
    const h = R.range(11, 17), tiers = 11, cards = [];
    for (let k = 0; k < tiers; k++) {
      const t = k / tiers, y = h * (0.28 + t * 0.7), len = (1 - t) * 3.6 + 0.7, n = Math.max(4, Math.round(8 - t * 4));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + R() * 0.6 + k;
        const q = quad(len, len * 0.85, len / 2, 0); q.rotateX(-Math.PI / 2); q.rotateZ(-R.range(0.25, 0.5)); q.rotateY(a);
        q.translate(0, y, 0); cards.push(q);
      }
    }
    const crown = aoColor(merge(cards), h * 0.25, h, 0.35);
    const n = crown.attributes.normal, p = crown.attributes.position;
    for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3(p.getX(i), 0.9, p.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
    return { trunk: trunkGeo(R, h * 0.93, 0.32, 0.06, 0.05), crown, h };
  },
  palm(R) {
    const h = R.range(7, 11), lean = R.range(0.6, 1.6);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(lean * 0.2, h * 0.5, 0), new THREE.Vector3(lean, h, 0));
    const trunk = aoColor(new THREE.TubeGeometry(curve, 10, 0.2, 7, false).toNonIndexed(), 0, h, 0.6);
    const fronds = [], top = curve.getPoint(1);
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2 + R() * 0.3, droop = R.range(0.25, 0.9), L = R.range(3.6, 4.6);
      const g = new THREE.PlaneGeometry(L, 1.1, 8, 1); g.translate(L / 2, 0, 0);
      const p = g.attributes.position; for (let j = 0; j < p.count; j++) { const x = p.getX(j); p.setZ(j, p.getY(j)); p.setY(j, Math.sin(x / L * 1.4) * 0.9 - (x / L) ** 2 * droop * 2.6); }
      g.computeVertexNormals(); g.rotateY(a); g.translate(top.x, top.y, top.z); fronds.push(g);
    }
    const crown = merge(fronds); const n = crown.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
    return { trunk, crown: aoColor(crown, top.y - 2.5, top.y + 1, 0.55), h: h + 1 };
  },
  olive(R) {
    const h = R.range(2.4, 3.6), cards = [];
    for (let c = 0; c < 4; c++) {
      const a = R() * 6.28, d = R.range(0.6, 1.6), cx = Math.cos(a) * d, cz = Math.sin(a) * d, cy = h + R.range(0, 1.2);
      for (let i = 0; i < 10; i++) { const q = quad(R.range(1.4, 2), R.range(1.2, 1.7)); q.lookAt(new THREE.Vector3(R() - 0.5, R() * 0.6, R() - 0.5)); place(q, cx + R.range(-0.7, 0.7), cy + R.range(-0.4, 0.5), cz + R.range(-0.7, 0.7)); cards.push(q); }
    }
    const crown = sphereNormals(aoColor(merge(cards), h - 0.6, h + 1.8, 0.45), new THREE.Vector3(0, h + 0.4, 0), 0.7);
    return { trunk: trunkGeo(R, h + 0.4, 0.2, 0.1, 0.5, 5, 0.35), crown, h: h + 2 };
  },
  shrub(R) {
    const cards = [], r = R.range(0.7, 1.2);
    for (let i = 0; i < 14; i++) { const q = quad(1.3, 1.1); const a = R() * 6.28; q.lookAt(new THREE.Vector3(Math.cos(a), R() * 0.7, Math.sin(a))); place(q, Math.cos(a) * r * 0.5, r * 0.65 + R.range(-0.2, 0.3), Math.sin(a) * r * 0.5); cards.push(q); }
    return { trunk: null, crown: sphereNormals(aoColor(merge(cards), 0, r * 1.4, 0.4), new THREE.Vector3(0, 0, 0), 0.8), h: r * 1.3 };
  },
};

// ---------- a forest kind: a few variants, each one InstancedMesh pair ----------
export async function makeFoliage(cfg) {
  const leafSets = { broad: 'LeafSet024', pine: 'LeafSet019', frond: 'LeafSet013', olive: 'LeafSet013' };
  const sp = {};
  for (const k of new Set(Object.values(leafSets))) sp[k] = await sprites(`assets/tex/${k}.webp`);
  const tex = {
    broad: clusterTex(sp.LeafSet024, 'broad'), pine: clusterTex(sp.LeafSet019, 'pine'),
    palm: clusterTex(sp.LeafSet013, 'frond'), olive: clusterTex(sp.LeafSet013, 'olive'),
  };
  tex.shrub = cfg.shrubLeaf === 'olive' ? tex.olive : tex.broad;
  const bark = barkTex(cfg.bark || '#5b4a3c');
  const crownMat = {}, trunkMat = new THREE.MeshStandardMaterial({ map: bark, roughness: 0.95, vertexColors: true });
  windy(trunkMat, 0.5, false);
  for (const k of Object.keys(tex)) {
    crownMat[k] = windy(new THREE.MeshStandardMaterial({ map: tex[k], alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.78, vertexColors: true, color: new THREE.Color(cfg.leafTint?.[k] ?? 0xffffff) }), k === 'palm' ? 0.7 : 1);
    crownMat[k].shadowSide = THREE.DoubleSide;
  }
  const kinds = {};
  // instances: list of [kind, x, y, z, rotY, scale]
  function build(list) {
    const grp = new THREE.Group(); const by = {};
    // bucket by kind and by 300 m cell so off-screen cells are culled
    for (const it of list) { const k = `${it[0]}|${Math.floor(it[1] / 300)}|${Math.floor(it[3] / 300)}`; (by[k] ||= []).push(it); }
    for (const [key, items] of Object.entries(by)) {
      const k = key.split('|')[0];
      const V = 2, R = rng(k.length * 31 + 7);
      const variants = kinds[k] ||= Array.from({ length: V }, () => RECIPES[k](R));
      const per = variants.map(() => []);
      items.forEach((it, i) => per[i % V].push(it));
      variants.forEach((v, vi) => {
        const n = per[vi].length; if (!n) return;
        const mk = (geo, mat, shadow) => {
          const im = new THREE.InstancedMesh(geo, mat, n); const m = new THREE.Matrix4(), q = new THREE.Quaternion();
          per[vi].forEach((it, i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it[4]); m.compose(new THREE.Vector3(it[1], it[2], it[3]), q, new THREE.Vector3(it[5], it[5], it[5])); im.setMatrixAt(i, m); });
          im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); grp.add(im);
          if (k === 'shrub') im.layers.set(1);
          return im;
        };
        if (v.trunk) mk(v.trunk, trunkMat, true);
        mk(v.crown, crownMat[k], k !== 'shrub');
      });
    }
    return grp;
  }
  // grass: three crossed cards per clump
  const gt = grassTex(cfg.grass || ['#2e4a1c', '#5d7a2c', '#b9b56a']);
  const grassMat = new THREE.MeshStandardMaterial({ map: gt, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9, color: 0xffffff });
  grassMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.time; sh.uniforms.uCam = { value: cfg.camRef.position };
    sh.vertexShader = 'uniform float uTime; uniform vec3 uCam; varying float vFade; varying float vGh;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      float d = distance(ip.xz, uCam.xz);
      vFade = 1.0 - smoothstep(55.0, 80.0, d); vGh = uv.y;
      transformed.y *= mix(0.2, 1.0, vFade);
      float w = uv.y * uv.y; float ph = ip.x * 0.3 + ip.z * 0.21;
      transformed.x += (sin(uTime * 1.9 + ph) * 0.12 + sin(uTime * 4.1 + ph * 2.3) * 0.04) * w;
      transformed.z += cos(uTime * 1.5 + ph) * 0.06 * w;`);
    sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');
    sh.fragmentShader = 'varying float vFade; varying float vGh;\n' + sh.fragmentShader.replace('#include <alphatest_fragment>', 'diffuseColor.a *= vFade; diffuseColor.rgb *= mix(0.55, 1.08, vGh);\n#include <alphatest_fragment>');
  };
  const clump = merge([0, 1, 2].map(i => { const q = new THREE.PlaneGeometry(0.9, 0.55); q.translate(0, 0.27, 0); q.rotateY(i * Math.PI / 3); return q; }));
  function grass(points) {
    const grp = new THREE.Group(), by = {};
    for (const p of points) (by[`${Math.floor(p[0] / 120)}|${Math.floor(p[2] / 120)}`] ||= []).push(p);
    for (const pts of Object.values(by)) {
      const im = new THREE.InstancedMesh(clump, grassMat, pts.length); const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
      pts.forEach((p, i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p[3]); m.compose(new THREE.Vector3(p[0], p[1], p[2]), q, new THREE.Vector3(p[4], p[4] * (0.8 + (i % 7) * 0.07), p[4])); im.setMatrixAt(i, m); im.setColorAt(i, c.setHSL(0, 0, 0.82 + (i % 13) * 0.025)); });
      im.receiveShadow = true; im.computeBoundingSphere(); im.layers.set(1); grp.add(im);
    }
    return grp;
  }
  return { build, grass };
}
