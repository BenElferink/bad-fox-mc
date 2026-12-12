// The greybox scene: painted ground, water, roads and rail, junction signposts, blocks for buildings, trees, landmarks,
// turf zones, rival squads and objective markers. Everything is built from data/county/county.json.
import * as THREE from 'three';
import { pointInPoly, dist } from './graph.js';

export const rng = seed => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const col = c => new THREE.Color(c);

export const DISTRICT_LOOK = {
  saltmarsh: { fog: '#d8b98e', sky: '#e9c79a', sun: '#ffd9a0', sunI: 2.6, hemi: ['#ffe6c4', '#6a5a44'], bld: ['#d9cdb8', '#c9b79c', '#b7c3c8', '#e2d6c0', '#a9b8b0'], roof: '#8a5a46' },
  millrace: { fog: '#a9b0a6', sky: '#bcc4bd', sun: '#e8ecf0', sunI: 1.5, hemi: ['#dfe6ea', '#4a5040'], bld: ['#8a4d3c', '#9a5a44', '#7a4434', '#a8705a', '#6e5a4e'], roof: '#3f3a38' },
  drywash: { fog: '#e0a37a', sky: '#f0b48a', sun: '#ffb070', sunI: 2.2, hemi: ['#ffd2b0', '#7a4a30'], bld: ['#e2c9a4', '#d8b48a', '#c99d76', '#ecd9bc', '#b98d6a'], roof: '#7a5a44' },
  none: { fog: '#c9b49a', sky: '#d9c3a6', sun: '#fff0d8', sunI: 2.2, hemi: ['#f0e6d8', '#5a5040'], bld: ['#bbb'], roof: '#555' },
};

export function buildWorld(G, scene) {
  const C = G.county, B = C.bounds, W = B.maxX - B.minX, H = B.maxZ - B.minZ, R = rng(20);
  const sea = C.water.find(w => w.id === 'sea'), river = C.water.find(w => w.id === 'river'), res = C.water.find(w => w.id === 'reservoir'), wash = C.water.find(w => w.id === 'wash'), marsh = C.water.find(w => w.id === 'marsh');
  const segD = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); return dist(x, z, a[0] + u * dx, a[1] + u * dz); };
  const lineD = (x, z, line) => { let m = 1e9; for (let i = 0; i < line.length - 1; i++) m = Math.min(m, segD(x, z, line[i], line[i + 1])); return m; };
  const isWater = (x, z) => pointInPoly(x, z, sea.polygon) || pointInPoly(x, z, res.polygon) || lineD(x, z, river.line) < river.width / 2 || x < B.minX;
  const roadClear = (x, z, m) => { const n = G.nearestRoad(x, z, 80); return !n || n.d > n.edge.cls.width / 2 + m; };

  // ---- ground: one painted texture over the county, plain land beyond it, the sea to the west ------------------------
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = Math.round(2048 * H / W);
  const g = cv.getContext('2d'), sx = cv.width / W, toPx = ([x, z]) => [(x - B.minX) * sx, (z - B.minZ) * sx];
  const poly = (pts, fill) => { g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...toPx(p))); g.closePath(); g.fillStyle = fill; g.fill(); };
  const line = (pts, w, stroke) => { g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...toPx(p))); g.lineWidth = w * sx; g.strokeStyle = stroke; g.lineCap = g.lineJoin = 'round'; g.stroke(); };
  for (const d of C.districts) poly(d.polygon, d.ground);
  for (let i = 0; i < 2600; i++) { // patches of grass, scrub, sand so the ground isn't flat colour
    const x = B.minX + R() * W, z = B.minZ + R() * H, d = G.districtAt(x, z); if (!d) continue;
    const pal = { saltmarsh: ['#c7ae84', '#a99468', '#8f9a6a'], millrace: ['#62724f', '#7b8763', '#56664a', '#8a8a6a'], drywash: ['#d09666', '#b77c50', '#d8a978', '#a8784e'] }[d.id];
    g.globalAlpha = 0.35; g.fillStyle = pal[(R() * pal.length) | 0]; g.beginPath(); g.ellipse(...toPx([x, z]), (10 + R() * 60) * sx, (10 + R() * 40) * sx, R() * 3, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
  line(sea.polygon.filter(([x]) => x > B.minX + 1), 90, '#e3cf9f'); // beach
  poly(marsh.polygon, '#7d865a'); line(marsh.polygon, 30, '#8d9466');
  line(wash.line, wash.width + 30, '#caa478'); line(wash.line, wash.width, '#e3c79c');
  poly(sea.polygon, '#2c5870'); poly(res.polygon, '#2f6378'); line(river.line, river.width, '#3a6a72');
  const groundTex = new THREE.CanvasTexture(cv); groundTex.colorSpace = THREE.SRGBColorSpace; groundTex.anisotropy = 8;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(B.minX + W / 2, 0, B.minZ + H / 2); ground.receiveShadow = true; scene.add(ground);
  const outer = new THREE.MeshStandardMaterial({ color: '#8b7a60', roughness: 1 });
  for (const [x0, z0, x1, z1, c] of [[B.minX - 200, B.minZ - 8000, B.maxX + 8000, B.minZ, '#5f6b50'], [B.maxX, B.minZ, B.maxX + 8000, B.maxZ + 8000, '#b88458'], [-1700, B.maxZ, B.maxX, B.maxZ + 8000, '#b98a5c']]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), outer.clone()); m.material.color = col(c); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, -0.02, (z0 + z1) / 2); scene.add(m);
  }

  // ---- water ----------------------------------------------------------------------------------------------------------
  const waterMat = new THREE.MeshStandardMaterial({ color: '#2b5f7c', roughness: 0.18, metalness: 0.2 });
  const shapeMesh = (pts, y, mat) => { const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))); const m = new THREE.Mesh(new THREE.ShapeGeometry(s), mat); m.rotation.x = -Math.PI / 2; m.position.y = y; scene.add(m); return m; };
  shapeMesh(sea.polygon.map(([x, z]) => [x <= B.minX ? -12000 : x, z >= B.maxZ ? 12000 : z <= B.minZ ? -12000 : z]), 0.18, waterMat);
  shapeMesh(res.polygon, 0.25, waterMat);
  scene.add(ribbon(river.line.map(([x, z]) => [x, z]), river.width, 0.2, waterMat));

  // ---- roads ----------------------------------------------------------------------------------------------------------
  const roadPos = [], roadCol = [], markPos = [], order = { dirt: 0, rail: 1, back: 2, street: 3, main: 4, highway: 5 };
  for (const e of G.edges) {
    const c = col(e.cls.color), y = 0.06 + order[e.class] * 0.004;
    strip(e.pts, e.cls.width, y, roadPos, roadCol, c, 0.06);
    if (e.class === 'highway' || e.class === 'main') dashes(e.pts, 0.35, y + 0.01, markPos, e.class === 'highway' ? 14 : 8);
  }
  const jPos = [], jCol = [];
  for (const n of G.nodes.values()) {
    const wide = n.edges.reduce((a, l) => (l.edge.cls.width > a.cls.width ? l.edge : a), n.edges[0].edge);
    if (wide.class === 'rail') continue;
    disc(n.x, n.z, wide.cls.width * 0.62, 0.09, jPos, jCol, col(wide.cls.color));
  }
  scene.add(mergeMesh(roadPos, roadCol, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })));
  scene.add(mergeMesh(jPos, jCol, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })));
  scene.add(mergeMesh(markPos, null, new THREE.MeshBasicMaterial({ color: '#e8dcae' })));
  // rail: sleepers and two rails
  const sleeper = new THREE.InstancedMesh(new THREE.BoxGeometry(3.2, 0.18, 0.5), new THREE.MeshStandardMaterial({ color: '#4a3a2e', roughness: 1 }), 4000);
  const railPos = []; let si = 0; const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const e of G.edges.filter(e => e.class === 'rail')) {
    for (let s = 0; s < e.length && si < 4000; s += 1.6) { const p = G.pointAt(e, s); q.setFromAxisAngle(up, Math.atan2(p.tx, p.tz)); m4.compose(new THREE.Vector3(p.x, 0.12, p.z), q, new THREE.Vector3(1, 1, 1)); sleeper.setMatrixAt(si++, m4); }
    for (const off of [-0.72, 0.72]) strip(e.pts.map(([x, z], i) => { const a = e.pts[Math.max(0, i - 1)], b = e.pts[Math.min(e.pts.length - 1, i + 1)], L = dist(...a, ...b) || 1; return [x + ((b[1] - a[1]) / L) * off, z - ((b[0] - a[0]) / L) * off]; }), 0.14, 0.26, railPos, null);
  }
  sleeper.count = si; scene.add(sleeper);
  scene.add(mergeMesh(railPos, null, new THREE.MeshStandardMaterial({ color: '#9aa0a6', metalness: 0.7, roughness: 0.35 })));
  // bridge railings over water
  const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 1.1, 0.3), new THREE.MeshStandardMaterial({ color: '#8f8a80' }), 3000); let pi = 0;
  for (const e of G.edges.filter(e => e.bridges)) for (let s = 0; s < e.length; s += 4) {
    const p = G.pointAt(e, s); if (!isWater(p.x, p.z) && !(e.id.startsWith('iron') || e.id === 'dam_crest')) continue;
    for (const side of [-1, 1]) { m4.makeTranslation(p.x + p.tz * side * (e.cls.width / 2 + 0.3), 0.6, p.z - p.tx * side * (e.cls.width / 2 + 0.3)); if (pi < 3000) post.setMatrixAt(pi++, m4); }
  }
  post.count = pi; scene.add(post);

  // ---- signposts: one post per junction, a board for each road out, pointing down it -----------------------------------
  const boards = [];
  for (const n of G.nodes.values()) { if (n.edges.length < 3) continue; for (const l of n.edges) boards.push({ n, l }); }
  const atlas = document.createElement('canvas'); atlas.width = 2048; atlas.height = 2048; const ag = atlas.getContext('2d');
  const BW = 512, BH = 80, perRow = 4;
  boards.forEach((b, i) => {
    const x = (i % perRow) * BW, y = Math.floor(i / perRow) * BH, far = G.nodes.get(b.l.other), t = G.turfByNode.get(far.id);
    ag.fillStyle = '#1f5a3a'; ag.fillRect(x + 2, y + 2, BW - 4, BH - 4); ag.strokeStyle = '#e9e4d6'; ag.lineWidth = 3; ag.strokeRect(x + 6, y + 6, BW - 12, BH - 12);
    ag.fillStyle = '#f4efe2'; ag.font = '700 30px Barlow, sans-serif'; ag.textBaseline = 'middle'; ag.fillText(b.l.edge.name, x + 18, y + 28, BW - 120);
    ag.font = '600 22px Barlow, sans-serif'; ag.fillStyle = '#cfe0d2'; ag.fillText(`to ${far.name}${t ? ' · turf' : ''}`, x + 18, y + 58, BW - 120);
    ag.font = '700 26px Barlow, sans-serif'; ag.fillStyle = '#f4efe2'; ag.textAlign = 'right'; ag.fillText(`${(b.l.edge.length / 1000).toFixed(1)} km ▶`, x + BW - 16, y + 42); ag.textAlign = 'left';
    b.uv = [x / 2048, 1 - (y + BH) / 2048, (x + BW) / 2048, 1 - y / 2048];
  });
  const signTex = new THREE.CanvasTexture(atlas); signTex.colorSpace = THREE.SRGBColorSpace; signTex.anisotropy = 8;
  const sPos = [], sUv = [];
  const postGeo = [];
  for (const n of new Set(boards.map(b => b.n))) {
    const mine = boards.filter(b => b.n === n), wMax = Math.max(...n.edges.map(l => l.edge.cls.width));
    // stand the post in the widest gap between roads, just off the junction
    const angs = n.edges.map(l => Math.atan2(...G.exitDir(n.id, l).reverse())).sort((a, b) => a - b);
    let gap = 0, at = 0; angs.forEach((a, i) => { const nx = i + 1 < angs.length ? angs[i + 1] : angs[0] + Math.PI * 2; if (nx - a > gap) { gap = nx - a; at = a + (nx - a) / 2; } });
    const px = n.x + Math.cos(at) * (wMax / 2 + 7), pz = n.z + Math.sin(at) * (wMax / 2 + 7);
    postGeo.push([px, pz, 2.8 + mine.length * 0.9]);
    mine.forEach((b, k) => {
      const [dx, dz] = G.exitDir(n.id, b.l), y = 2.2 + k * 0.9, len = 5.2, hh = 0.4;
      // board extends from the post in the road's direction; readable from both sides
      const ax = px, az = pz, bx = px + dx * len, bz = pz + dz * len;
      const [u0, v0, u1, v1] = b.uv;
      for (const flip of [0, 1]) {
        const [L, Rr] = flip ? [[bx, bz], [ax, az]] : [[ax, az], [bx, bz]], [ul, ur] = flip ? [u1, u0] : [u0, u1];
        sPos.push(L[0], y - hh, L[1], Rr[0], y - hh, Rr[1], Rr[0], y + hh, Rr[1], L[0], y - hh, L[1], Rr[0], y + hh, Rr[1], L[0], y + hh, L[1]);
        sUv.push(ul, v0, ur, v0, ur, v1, ul, v0, ur, v1, ul, v1);
      }
    });
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(sUv, 2)); sg.computeVertexNormals();
  scene.add(new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ map: signTex, side: THREE.DoubleSide, roughness: 0.8 })));
  const postMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.12, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#7d7a72' }), postGeo.length);
  postGeo.forEach(([x, z, h], i) => { m4.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(1, h, 1)); postMesh.setMatrixAt(i, m4); });
  scene.add(postMesh);

  // ---- colliders (oriented boxes and circles) in a grid ------------------------------------------------------------------
  const CELL = 60, grid = new Map(), gk = (i, j) => i * 10007 + j;
  function addCollider(c) {
    const r = c.r ?? Math.hypot(c.hw, c.hd);
    for (let i = Math.floor((c.x - r) / CELL); i <= Math.floor((c.x + r) / CELL); i++) for (let j = Math.floor((c.z - r) / CELL); j <= Math.floor((c.z + r) / CELL); j++) { const k = gk(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(c); }
    return c;
  }
  function collide(p, rad) {
    let hit = false; const list = grid.get(gk(Math.floor(p.x / CELL), Math.floor(p.z / CELL))) || [];
    for (const c of list) {
      if (c.off) continue;
      if (c.r != null) { const d = dist(p.x, p.z, c.x, c.z); if (d < c.r + rad) { const k = (c.r + rad - d) / (d || 1); p.x += (p.x - c.x) * k; p.z += (p.z - c.z) * k; hit = true; } continue; }
      const dx = p.x - c.x, dz = p.z - c.z, lx = dx * c.c + dz * c.s, lz = -dx * c.s + dz * c.c, ox = c.hw + rad - Math.abs(lx), oz = c.hd + rad - Math.abs(lz);
      if (ox > 0 && oz > 0) { hit = true; let nx = lx, nz = lz; if (ox < oz) nx += Math.sign(lx) * ox; else nz += Math.sign(lz) * oz; p.x = c.x + nx * c.c - nz * c.s; p.z = c.z + nx * c.s + nz * c.c; }
    }
    return hit;
  }

  // ---- buildings: blocks along town streets, around turf lots --------------------------------------------------------------
  const towns = ['s_harbor', 's_market', 's_gull', 's_docks', 's_marsh', 'm_square', 'm_kiln', 'm_station', 'm_bridge_s', 'm_bridge_n', 'm_millhill', 'd_motel', 'd_truck', 'd_arroyo', 'd_drivein'].map(id => G.nodes.get(id));
  const placed = [], blds = [];
  const nearTown = (x, z) => towns.some(n => dist(x, z, n.x, n.z) < 420);
  for (const e of G.edges) {
    if (!['street', 'main', 'highway'].includes(e.class)) continue;
    for (let s = 16; s < e.length - 16; s += 15 + R() * 10) {
      const p = G.pointAt(e, s); if (!nearTown(p.x, p.z)) continue;
      const d = G.districtAt(p.x, p.z)?.id || 'none', look = DISTRICT_LOOK[d];
      for (const side of [-1, 1]) {
        if (R() < 0.18) continue;
        const w = 9 + R() * 10, dep = 9 + R() * 12, h = d === 'millrace' ? 7 + R() * 12 : d === 'drywash' ? 3.5 + R() * 4 : 4.5 + R() * 7;
        const off = e.cls.width / 2 + 5 + w / 2, x = p.x + p.tz * side * off, z = p.z - p.tx * side * off;
        if (isWater(x, z) || !roadClear(x, z, w / 2 + 2)) continue;
        if ([...G.nodes.values()].some(n => dist(x, z, n.x, n.z) < 26 + n.edges.length * 2)) continue;
        if (G.turfs.some(t => dist(x, z, t.x, t.z) < 22)) continue;
        if (placed.some(o => dist(x, z, o[0], o[1]) < (o[2] + Math.max(w, dep) / 2) * 0.9)) continue;
        placed.push([x, z, Math.max(w, dep) / 2]);
        const yaw = Math.atan2(p.tx, p.tz);
        blds.push({ x, z, w, dep, h, yaw, color: look.bld[(R() * look.bld.length) | 0], roof: look.roof });
        addCollider({ x, z, hw: w / 2, hd: dep / 2, c: Math.cos(yaw), s: -Math.sin(yaw) });
      }
    }
  }
  const bMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ roughness: 0.9 }), blds.length);
  const rMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.6, 1).translate(0, 0.3, 0), new THREE.MeshStandardMaterial({ roughness: 0.8 }), blds.length);
  blds.forEach((b, i) => {
    q.setFromAxisAngle(up, b.yaw);
    m4.compose(new THREE.Vector3(b.x, 0, b.z), q, new THREE.Vector3(b.w, b.h, b.dep)); bMesh.setMatrixAt(i, m4); bMesh.setColorAt(i, col(b.color));
    m4.compose(new THREE.Vector3(b.x, b.h, b.z), q, new THREE.Vector3(b.w + 0.6, 1, b.dep + 0.6)); rMesh.setMatrixAt(i, m4); rMesh.setColorAt(i, col(b.roof));
  });
  bMesh.castShadow = bMesh.receiveShadow = true; rMesh.castShadow = true; scene.add(bMesh, rMesh);

  // ---- trees, palms, cacti, shrubs --------------------------------------------------------------------------------------
  const flora = { pine: [], broad: [], palm: [], cactus: [], shrub: [] };
  for (let i = 0; i < 14000; i++) {
    const x = B.minX + R() * W, z = B.minZ + R() * H, d = G.districtAt(x, z)?.id; if (!d || isWater(x, z)) continue;
    if (pointInPoly(x, z, marsh.polygon) || lineD(x, z, wash.line) < wash.width) continue;
    if (!roadClear(x, z, 10) || placed.some(o => dist(x, z, o[0], o[1]) < o[2] + 4) || G.turfs.some(t => dist(x, z, t.x, t.z) < t.radius + 8)) continue;
    if (d === 'millrace') { if (R() < (z < -1000 ? 0.95 : 0.45)) flora[R() < 0.85 ? 'pine' : 'broad'].push([x, z, 0.7 + R() * 0.7]); }
    else if (d === 'saltmarsh') { const coast = pointInPoly(x + 140, z, sea.polygon) || pointInPoly(x - 140, z, sea.polygon); if (coast && R() < 0.5) flora.palm.push([x, z, 0.8 + R() * 0.5]); else if (R() < (z < -500 ? 0.55 : 0.18)) flora[R() < 0.5 ? 'pine' : 'broad'].push([x, z, 0.6 + R() * 0.6]); }
    else if (R() < 0.3) flora[R() < 0.4 ? 'cactus' : 'shrub'].push([x, z, 0.6 + R() * 0.8]);
  }
  const plant = (list, geo, color, yScale = 1) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true }), Math.max(1, list.length)); list.forEach(([x, z, s], i) => { q.setFromAxisAngle(up, s * 9); m4.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s * yScale, s)); m.setMatrixAt(i, m4); }); m.count = list.length; m.castShadow = true; scene.add(m); };
  plant(flora.pine, new THREE.ConeGeometry(3.4, 13, 7).translate(0, 8, 0), '#33503a'); plant(flora.pine, new THREE.CylinderGeometry(0.4, 0.5, 3, 5).translate(0, 1.5, 0), '#5a4434');
  plant(flora.broad, new THREE.IcosahedronGeometry(4.2, 0).translate(0, 7, 0), '#5f7a44'); plant(flora.broad, new THREE.CylinderGeometry(0.45, 0.6, 5, 5).translate(0, 2.5, 0), '#5a4434');
  plant(flora.palm, new THREE.CylinderGeometry(0.3, 0.45, 11, 5).translate(0, 5.5, 0), '#7a6448'); plant(flora.palm, new THREE.ConeGeometry(4.2, 2.2, 7).translate(0, 11.4, 0), '#4f7a3e');
  plant(flora.cactus, new THREE.CylinderGeometry(0.5, 0.6, 5, 6).translate(0, 2.5, 0), '#5f7a4a');
  plant(flora.shrub, new THREE.DodecahedronGeometry(1.6, 0).translate(0, 0.8, 0), '#8a7a4e', 0.7);

  // ---- mountains on the skyline -----------------------------------------------------------------------------------------
  const hills = [];
  for (let i = 0; i < 70; i++) { const t = R(); hills.push(t < 0.5 ? [B.minX + R() * (W + 1500), B.minZ - 300 - R() * 1800, 600 + R() * 700, 300 + R() * 500, '#55644f'] : t < 0.8 ? [B.maxX + 300 + R() * 1500, B.minZ + R() * (H + 1000), 500 + R() * 600, 200 + R() * 400, '#a8714a'] : [-1500 + R() * 5000, B.maxZ + 300 + R() * 1500, 500 + R() * 500, 120 + R() * 260, '#b07e52']); }
  for (const [x, z, r, h, c] of hills) { const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), new THREE.MeshStandardMaterial({ color: c, roughness: 1, flatShading: true })); m.position.set(x, h / 2 - 5, z); scene.add(m); }

  // ---- landmarks ----------------------------------------------------------------------------------------------------------
  const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 });
  const box = (x, z, w, h, d, c, yaw = 0, y = 0, solid = true) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c)); m.position.set(x, y + h / 2, z); m.rotation.y = yaw; m.castShadow = m.receiveShadow = true; scene.add(m); if (solid && y < 2) addCollider({ x, z, hw: w / 2, hd: d / 2, c: Math.cos(yaw), s: -Math.sin(yaw) }); return m; };
  const cyl = (x, z, r0, r1, h, c, y = 0, seg = 10, solid = true) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat(c)); m.position.set(x, y + h / 2, z); m.castShadow = true; scene.add(m); if (solid && y < 2) addCollider({ x, z, r: Math.max(r0, r1) }); return m; };
  const clubColor = id => C.clubs.find(c => c.id === id).color;
  for (const L of C.landmarks) {
    const { x, z } = L;
    switch (L.kind) {
      case 'clubhouse': box(x, z, 34, 8, 18, '#2a2622'); box(x, z, 34.6, 1.2, 18.6, '#f2672a', 0, 8); cyl(x + 24, z - 10, 0.2, 0.2, 14, '#ccc', 0, 6, false); box(x + 24.9, z - 10, 1.6, 1.2, 0.05, '#f2672a', 0, 12.4, false); break;
      case 'lighthouse': for (let k = 0; k < 6; k++) cyl(x, z, 3.6 - k * 0.2, 3.8 - k * 0.2, 5, k % 2 ? '#c8413a' : '#f1ece2', k * 5, 12, k === 0); cyl(x, z, 2.2, 2.2, 3, '#ffe9a8', 30, 10, false); break;
      case 'cranes': for (let k = 0; k < 3; k++) { const cx = x + 8, cz = z - 60 + k * 50; box(cx - 6, cz, 2, 34, 2, '#c4512e'); box(cx + 10, cz, 2, 34, 2, '#c4512e'); box(cx - 6, cz, 56, 3, 3, '#c4512e', 0, 34, false); } for (let k = 0; k < 12; k++) box(-2190 + (k % 4) * 11, -140 - Math.floor(k / 4) * 17, 6, 2.6 * (1 + (k % 3)), 13, ['#3b6fa8', '#b8412e', '#d29a2a', '#4f7a4a'][k % 4]); break;
      case 'stronghold': { const owner = C.clubs.find(c => c.home && dist(G.nodes.get(c.home).x, G.nodes.get(c.home).z, x, z) < 120)?.id; box(x, z, 26, 9, 18, '#3a342e'); box(x, z, 27, 1.5, 19, clubColor(owner), 0, 9); cyl(x, z + 14, 0.5, 0.5, 34, clubColor(owner), 0, 6, false); break; }
      case 'fort': for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; box(x + Math.cos(a) * 40, z + Math.sin(a) * 40, 26, 6, 4, '#8f877a', -a + Math.PI / 2); } break;
      case 'mill': box(x, z, 44, 16, 20, '#8a4d3c'); box(x - 14, z - 4, 6, 30, 6, '#7a4434'); { const w = new THREE.Mesh(new THREE.TorusGeometry(7, 0.8, 6, 18), mat('#5a4434')); w.position.set(x + 24, 7, z + 6); w.rotation.y = Math.PI / 2; scene.add(w); } break;
      case 'weir': box(x, z, 4, 2.2, 52, '#9a958c', 0.45, 0, false); break;
      case 'watertower': for (const [a, b] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) box(x + a, z + b, 0.8, 22, 0.8, '#6a6a6a'); cyl(x, z, 8, 8, 9, '#b8b2a6', 22, 14, false); break;
      case 'lookout': for (const [a, b] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) box(x + a, z + b, 0.6, 24, 0.6, '#6a5a44'); box(x, z, 9, 4, 9, '#7a6448', 0, 24, false); break;
      case 'dam': { const pts = [[L.x2, L.z2], [L.x, L.z], [L.x3, L.z3]]; for (let k = 0; k < 2; k++) { const [a, b] = [pts[k], pts[k + 1]], len = dist(...a, ...b); box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, len + 4, 3.5, 4, '#b4aea2', -Math.atan2(b[1] - a[1], b[0] - a[0]), 0); } break; }
      case 'screen': box(x, z, 36, 16, 1.2, '#e8e4da', 0, 3); box(x - 14, z, 1, 3, 1, '#555'); box(x + 14, z, 1, 3, 1, '#555'); break;
      case 'headframe': box(x - 6, z, 1.2, 26, 1.2, '#4a3a2e', 0.25); box(x + 6, z, 1.2, 26, 1.2, '#4a3a2e', -0.25); box(x, z, 14, 2, 3, '#4a3a2e', 0, 24, false); box(x + 18, z + 10, 16, 8, 12, '#6a5a4a'); break;
      case 'mesa': cyl(x, z, L.r * 0.82, L.r, L.h, '#a0583a', 0, 9); break;
      case 'sign': { // a roadside sign on two posts, set back from the road and facing the traffic, lettered on both faces
        const n = G.nearestRoad(x, z, 200); let sx = x, sz = z, yaw = 0;
        if (n) { const nx = -n.tz, nz = n.tx, side = Math.sign((x - n.x) * nx + (z - n.z) * nz) || 1, off = n.edge.cls.width / 2 + 9; sx = n.x + nx * side * off; sz = n.z + nz * side * off; yaw = Math.atan2(n.tx, n.tz); }
        const cv = document.createElement('canvas'); cv.width = 512; cv.height = 160; const g = cv.getContext('2d');
        g.fillStyle = '#2a4a7a'; g.fillRect(0, 0, 512, 160); g.strokeStyle = '#e9e4d6'; g.lineWidth = 6; g.strokeRect(10, 10, 492, 140);
        g.fillStyle = '#f4efe2'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 46px Barlow, sans-serif'; g.fillText('STATE LINE', 256, 62); g.font = '600 28px Barlow, sans-serif'; g.fillText('Leaving Redtail County', 256, 112);
        const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; const face = new THREE.MeshStandardMaterial({ map: tex }), edge = mat('#2a4a7a');
        const board = new THREE.Mesh(new THREE.BoxGeometry(9, 2.8, 0.25), [edge, edge, edge, edge, face, face]); board.position.set(sx, 3.6, sz); board.rotation.y = yaw; board.castShadow = true; scene.add(board);
        for (const k of [-3.6, 3.6]) box(sx + Math.cos(yaw) * k, sz - Math.sin(yaw) * k, 0.3, 3.6, 0.3, '#7d7a72', yaw, 0, false);
        break;
      }
      case 'pit': { const m = new THREE.Mesh(new THREE.CircleGeometry(110, 24), mat('#9a8a76')); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.03, z); scene.add(m); for (let k = 0; k < 8; k++) box(x - 80 + k * 22, z + 60 + (k % 2) * 30, 12, 4 + (k % 3) * 3, 12, '#b0a08a'); break; }
      case 'station': box(x, z, 60, 7, 14, '#7a4434'); box(x, z - 14, 120, 1, 6, '#8a8278', 0, 0, false); break;
    }
  }
  for (const m of C.landmarks.filter(l => l.kind === 'mesa')) addCollider({ x: m.x, z: m.z, r: m.r });

  // ---- turf zones ---------------------------------------------------------------------------------------------------------
  const zones = new Map();
  for (const t of G.turfs) {
    const grp = new THREE.Group(); grp.position.set(t.x, 0, t.z);
    const ringMat = new THREE.MeshBasicMaterial({ color: '#888', transparent: true, opacity: 0.85 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(t.radius - 2.5, t.radius, 64), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.3;
    const wallMat = new THREE.MeshBasicMaterial({ color: '#888', transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false });
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(t.radius, t.radius, 7, 64, 1, true), wallMat); wall.position.y = 3.5;
    const holdMat = new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: 0.95 });
    const hold = new THREE.Mesh(new THREE.RingGeometry(t.radius - 6, t.radius - 3.5, 64, 1, 0, Math.PI * 2), holdMat); hold.rotation.x = -Math.PI / 2; hold.position.y = 0.32;
    // the flag stands just inside the ring, at the point furthest from any road, so nobody rides through the pole
    let fx = 0, fz = 0, best = -1;
    for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2, px = Math.cos(a) * (t.radius - 8), pz = Math.sin(a) * (t.radius - 8), n = G.nearestRoad(t.x + px, t.z + pz, 80), d = n ? n.d : 80; if (d > best) { best = d; fx = px; fz = pz; } }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 16, 6), mat('#ddd')); pole.position.set(fx, 8, fz);
    const flagMat = new THREE.MeshStandardMaterial({ color: '#888', side: THREE.DoubleSide }); const flag = new THREE.Mesh(new THREE.PlaneGeometry(5, 3), flagMat); flag.position.set(fx + 2.6, 14.4, fz);
    grp.add(ring, wall, hold, pole, flag); scene.add(grp);
    zones.set(t.id, { grp, ringMat, wallMat, holdMat, hold, flag, flagMat, r: t.radius, last: -1, lastOwner: '' });
  }
  function updateZones(sim, time) {
    for (const [id, z] of zones) {
      const t = sim.S.turf.get(id), c = col(t.owner ? sim.color(t.owner) : '#a29a8e');
      if (t.owner !== z.lastOwner) { z.ringMat.color = c; z.wallMat.color = c; z.flagMat.color = c; z.lastOwner = t.owner; }
      const h = Math.round(t.hold); if (h !== z.last) { z.hold.geometry.dispose(); z.hold.geometry = new THREE.RingGeometry(z.r - 6, z.r - 3.5, 64, 1, Math.PI / 2, Math.max(0.001, (Math.PI * 2 * h) / 100)); z.last = h; }
      const sieged = sim.S.squads.some(q => q.target === id && q.state === 'siege');
      z.wallMat.opacity = sieged ? 0.18 + 0.12 * Math.sin(time * 8) : 0.1; z.holdMat.color = sieged ? col('#ff5544') : col('#f4efe2');
      z.flag.rotation.y = Math.sin(time * 2 + z.r) * 0.25;
    }
  }

  // ---- bikes (player, crew, squads, bounty) -------------------------------------------------------------------------------
  const bikeGeo = { body: new THREE.BoxGeometry(0.5, 0.55, 1.9).translate(0, 0.75, 0), wheel: new THREE.CylinderGeometry(0.34, 0.34, 0.18, 12).rotateZ(Math.PI / 2), rider: new THREE.BoxGeometry(0.55, 0.85, 0.5).translate(0, 1.45, -0.15), head: new THREE.BoxGeometry(0.34, 0.34, 0.38).translate(0, 2.05, -0.05) };
  function makeBike(color, rider = '#3a3430') {
    const g = new THREE.Group(), lean = new THREE.Group(); g.add(lean);
    const body = new THREE.Mesh(bikeGeo.body, mat(color)), r = new THREE.Mesh(bikeGeo.rider, mat(rider)), h = new THREE.Mesh(bikeGeo.head, mat('#d06a30'));
    const w1 = new THREE.Mesh(bikeGeo.wheel, mat('#1a1a1a')), w2 = w1.clone(); w1.position.set(0, 0.34, 0.85); w2.position.set(0, 0.34, -0.85);
    lean.add(body, r, h, w1, w2); for (const m of [body, r, h, w1, w2]) m.castShadow = true;
    g.userData.lean = lean; scene.add(g); return g;
  }
  const squadPool = [];
  function updateSquads(sim, time) {
    let k = 0;
    for (const s of sim.S.squads) {
      for (let i = 0; i < s.size; i++) {
        if (!squadPool[k]) { const b = makeBike('#888'); b.userData.club = ''; squadPool[k] = b; }
        const b = squadPool[k++]; b.visible = true;
        if (b.userData.club !== s.club) { b.userData.lean.children[0].material.color = col(sim.color(s.club)); b.userData.club = s.club; }
        const back = (i >> 1) * 6 + 3, side = i % 2 ? 1.4 : -1.4, sy = Math.sin(s.yaw || 0), cy = Math.cos(s.yaw || 0);
        const ring = s.state === 'siege' ? sim.G.turfByNode.get(sim.S.turf.get(s.target).node) : null;
        if (ring) { const a = time * 0.6 + (i / s.size) * Math.PI * 2, rr = sim.S.turf.get(s.target).radius * 0.55; b.position.set(ring.x + Math.cos(a) * rr, 0, ring.z + Math.sin(a) * rr); b.rotation.y = -a; }
        else { b.position.set(s.x - sy * back + cy * side, 0, s.z - cy * back - sy * side); b.rotation.y = s.yaw || 0; }
      }
    }
    for (; k < squadPool.length; k++) squadPool[k].visible = false;
  }

  // ---- objective markers ----------------------------------------------------------------------------------------------------
  const icon = (glyph, bg) => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = bg; x.beginPath(); x.arc(64, 64, 56, 0, 7); x.fill(); x.strokeStyle = '#f4efe2'; x.lineWidth = 6; x.stroke(); x.fillStyle = '#f4efe2'; x.font = '700 58px Barlow, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(glyph, 64, 68); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return new THREE.SpriteMaterial({ map: t, depthTest: true }); };
  const icons = { ambush: icon('!', '#a8322a'), roadblock: icon('✕', '#a8322a'), sprint: icon('⚑', '#2a6aa8'), delivery: icon('▣', '#2a8a5a'), stranded: icon('?', '#b8862a'), stash: icon('$', '#6a5aa8'), bounty: icon('☠', '#3a3430') };
  const marks = [];
  for (const ob of sim0Objectives(C, G)) {
    const grp = new THREE.Group(); grp.position.set(ob.x, 0, ob.z);
    const sp = new THREE.Sprite(icons[ob.type]); sp.scale.set(7, 7, 1); sp.position.y = 12; grp.add(sp);
    if (ob.type === 'roadblock') {
      const e = G.roadById.get(ob.road), yaw = Math.atan2(ob.tx, ob.tz), w = e.cls.width + 4;
      for (let k = -1; k <= 1; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, 0.8), mat(k ? '#d8d2c4' : C.clubs.find(c => c.id === ob.club).color)); b.position.set(0, 0.55, k * 2.2); grp.add(b); }
      grp.rotation.y = yaw;
      ob.collider = addCollider({ x: ob.x, z: ob.z, hw: w / 2, hd: 3.2, c: Math.cos(yaw), s: -Math.sin(yaw) });
    }
    if (ob.type === 'ambush') for (let k = 0; k < 3; k++) { const b = makeBike(C.clubs.find(c => c.id === ob.club).color); scene.remove(b); b.position.set(ob.tz * (8 + k * 2.5), 0, -ob.tx * (8 + k * 2.5) + k * 3); b.rotation.y = 1.2; grp.add(b); }
    if (ob.type === 'stranded') { const b = makeBike('#7a7a7a'); scene.remove(b); b.position.set(ob.tz * 9, 0, -ob.tx * 9); b.rotation.z = 1.3; grp.add(b); const f = new THREE.Mesh(bikeGeo.rider, mat('#d06a30')); f.position.set(ob.tz * 11, -0.6, -ob.tx * 11 + 1.5); grp.add(f); }
    if (ob.type === 'stash') { const b = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 1.2), new THREE.MeshStandardMaterial({ color: '#b9a4ff', emissive: '#5a3aa8' })); b.position.y = 1.2; grp.add(b); }
    if (ob.type === 'sprint' || ob.type === 'delivery') { const b = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.3), mat(ob.type === 'sprint' ? '#2a6aa8' : '#2a8a5a')); b.position.set(14, 3.5, 14); grp.add(b); const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2, 0.3), mat('#777')); p.position.set(14, 1, 14); grp.add(p); }
    if (ob.type === 'bounty') { const b = makeBike(C.clubs.find(c => c.id === ob.club).color, '#111'); scene.remove(b); grp.add(b); grp.userData.bike = b; }
    scene.add(grp); marks.push({ id: ob.id, grp });
  }
  function updateMarks(sim, time) {
    for (const m of marks) {
      const ob = sim.S.objectives.find(o => o.id === m.id), live = ob.state === 'ready' || ob.state === 'live';
      m.grp.visible = live; if (ob.collider) ob.collider.off = !live;
      if (ob.type === 'bounty' && live) { m.grp.position.set(ob.x, 0, ob.z); m.grp.userData.bike.rotation.y = ob.yaw; }
      m.grp.children[0].position.y = 12 + Math.sin(time * 2 + m.grp.position.x) * 0.6;
    }
  }

  return { isWater, collide, makeBike, updateZones, updateSquads, updateMarks, groundCanvas: cv };
}

// objectives' positions, before the sim exists (same maths as sim.js)
function sim0Objectives(C, G) {
  return C.objectives.map(o => {
    const ob = { ...o };
    if (o.road) { const e = G.roadById.get(o.road), p = G.pointAt(e, e.length * o.t); Object.assign(ob, { x: p.x, z: p.z, tx: p.tx, tz: p.tz }); }
    const a = o.start || o.pickup || (o.loop && o.loop[0]); if (a) { const n = G.nodes.get(a); Object.assign(ob, { x: n.x, z: n.z }); }
    return ob;
  });
}

// ---- geometry helpers -------------------------------------------------------------------------------------------------------
function strip(pts, width, y, pos, colors, c, shade = 0) {
  const hw = width / 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const n = i2 => { const a = pts[Math.max(0, i2 - 1)], b = pts[Math.min(pts.length - 1, i2 + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]; };
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], na = n(i), nb = n(i + 1);
    const l0 = [ax + na[0] * hw, az + na[1] * hw], r0 = [ax - na[0] * hw, az - na[1] * hw], l1 = [bx + nb[0] * hw, bz + nb[1] * hw], r1 = [bx - nb[0] * hw, bz - nb[1] * hw];
    pos.push(l0[0], y, l0[1], r0[0], y, r0[1], l1[0], y, l1[1], r0[0], y, r0[1], r1[0], y, r1[1], l1[0], y, l1[1]);
    if (colors) { const k = 1 - shade * ((i * 7) % 3) / 3; for (let v = 0; v < 6; v++) colors.push(c.r * k, c.g * k, c.b * k); }
  }
}
function dashes(pts, width, y, pos, every) {
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) { const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); if (Math.floor(acc / every) % 2 === 0) strip([pts[i], pts[i + 1]], width, y, pos, null); acc += d; }
}
function disc(x, z, r, y, pos, colors, c) {
  const n = 24;
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, b = ((i + 1) / n) * Math.PI * 2; pos.push(x, y, z, x + Math.cos(b) * r, y, z + Math.sin(b) * r, x + Math.cos(a) * r, y, z + Math.sin(a) * r); for (let v = 0; v < 3; v++) colors.push(c.r, c.g, c.b); }
}
function mergeMesh(pos, colors, material) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals(); const m = new THREE.Mesh(g, material); m.receiveShadow = true; return m;
}
function ribbon(line, width, y, material) {
  const pos = []; strip(line, width, y, pos, null);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return new THREE.Mesh(g, material);
}
