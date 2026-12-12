// Buildings, the clubhouse and its garage, the waterfront set piece and street furniture for one direction.
import * as THREE from 'three';
import { rng, merge, place, boxUV, tint, pbr, loadGLB, loadTex, instanceModel, mat4, canvasTex, strip, smooth, clamp, isPhone, V3, shared } from './lib.js';

const PASTEL = [0xf0d2b0, 0xd8e2cc, 0xf3e6c6, 0xc9dde4, 0xecc8c0, 0xf4efe4, 0xe9d9a8, 0xbfd3c4];
const DESERT = [0xe2c9a6, 0xd9b496, 0xf0e2cc, 0xc9a98a, 0xe8d4bc, 0xbfa48c];
const SHUTTER = [0x2f6f73, 0x7a3b2e, 0x3b5a7a, 0x5f7a3b, 0xe0d8c8];

// text on a canvas: signs, job cards
export function signTex(lines, { w = 1024, h = 256, bg = '#1a1714', fg = '#f2ebdd', font = 'Anton', border = null, glow = null } = {}) {
  return canvasTex(w, h, (g) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    if (border) { g.strokeStyle = border; g.lineWidth = h * 0.05; g.strokeRect(h * 0.05, h * 0.05, w - h * 0.1, h - h * 0.1); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach(([t, size, color, y], i) => {
      g.font = `${size * h}px ${font}, Impact, sans-serif`; g.fillStyle = color || fg;
      if (glow) { g.shadowColor = glow; g.shadowBlur = h * 0.08; }
      g.fillText(t, w / 2, (y ?? (i + 0.5) / lines.length) * h);
    });
  });
}

export async function buildTown(cfg, ctx) {
  const { scene, path, hAt, R, colliders, y0, ROAD_W, LOT } = ctx;
  const half = ROAD_W / 2;
  const footprints = []; // {x, z, hx, hz, c, s}
  const block = (x, z, w, d, rot, solid = true) => { const f = { x, z, hx: w / 2, hz: d / 2, c: Math.cos(rot), s: Math.sin(rot) }; footprints.push(f); if (solid) colliders.push({ ...f, box: true }); };
  const blocked = (x, z, r = 0) => {
    if (x > LOT.x0 - r && x < LOT.x1 + r && z > LOT.z0 - r && z < LOT.z1 + r) return true;
    for (const f of footprints) { const dx = x - f.x, dz = z - f.z, lx = dx * f.c - dz * f.s, lz = dx * f.s + dz * f.c; if (Math.abs(lx) < f.hx + r && Math.abs(lz) < f.hz + r) return true; }
    return false;
  };

  // ---------- materials ----------
  const M = {};
  const need = new Set([cfg.lotWall, 'Concrete034', 'Concrete046', 'CorrugatedSteel005', 'Planks012', 'RoofingTiles006', 'Plaster001', 'Bricks097', 'WoodSiding005', 'WoodSiding008']);
  await Promise.all([...need].map(async id => { M[id] = await pbr(id, { vertexColors: true }); }));
  M.metal = new THREE.MeshStandardMaterial({ color: 0x5c6066, metalness: 0.8, roughness: 0.45 });
  M.dark = new THREE.MeshStandardMaterial({ color: 0x1c1b1a, roughness: 0.7 });
  M.paint = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, vertexColors: true });
  M.glass = new THREE.MeshStandardMaterial({ color: 0x8fa3b2, metalness: 0.55, roughness: 0.1, envMapIntensity: 1.6, emissive: 0x262c31 });
  M.lit = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc77a).multiplyScalar(2.2), toneMapped: true });
  M.lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.lamps ? 0xffd9a0 : 0xd8d4c8).multiplyScalar(cfg.lamps ? 4 : 0.9) });

  // per-material merged geometry buckets (walls tinted by vertex colour)
  const B = {}; const put = (mat, g) => (B[mat] ||= []).push(strip(g));
  const flush = () => { for (const [k, gs] of Object.entries(B)) { const m = new THREE.Mesh(merge(gs), M[k]); m.castShadow = m.receiveShadow = true; scene.add(m); } };
  // windows: glass, lit glass, frames (instanced)
  const W = { glass: [], lit: [], frame: [], shut: [], shutC: [] };
  const addWindow = (m, w, h, lit, shutters = null) => {
    (lit ? W.lit : W.glass).push(m.clone().multiply(new THREE.Matrix4().makeScale(w, h, 1)));
    W.frame.push(m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.03)).multiply(new THREE.Matrix4().makeScale(w + 0.16, h + 0.16, 0.1)));
    W.frame.push(m.clone().multiply(new THREE.Matrix4().makeTranslation(0, -h / 2 - 0.08, 0.06)).multiply(new THREE.Matrix4().makeScale(w + 0.3, 0.08, 0.22)));
    if (shutters != null) for (const sx of [-1, 1]) { W.shut.push(m.clone().multiply(new THREE.Matrix4().makeTranslation(sx * (w / 2 + w / 4 + 0.1), 0, 0.02)).multiply(new THREE.Matrix4().makeScale(w / 2, h + 0.1, 0.06))); W.shutC.push(shutters); }
  };
  const winQuad = new THREE.PlaneGeometry(1, 1), unitBox = new THREE.BoxGeometry(1, 1, 1);

  // ---------- one building: local frame, front faces +Z ----------
  // b: {x, z, rot, w, d, floors, fh, wall, color, roof: 'gable'|'flat', roofMat, win: {w, h, every}, door, shutters, balcony, lit}
  function building(b) {
    const y = b.y ?? hAt(b.x, b.z) - 0.3, H = b.floors * b.fh + 0.3;
    const T = new THREE.Matrix4().makeRotationY(b.rot).setPosition(b.x, y, b.z);
    const wall = tint(boxUV(b.w, H, b.d, b.tile || 2.5), b.color); wall.translate(0, H / 2, 0); wall.applyMatrix4(T); put(b.wall, wall);
    // cornice and a string course between floors
    const cor = tint(boxUV(b.w + 0.3, 0.28, b.d + 0.3, 2), b.trim ?? 0xe8e2d4); cor.translate(0, H - 0.14, 0); cor.applyMatrix4(T); put('Concrete046', cor);
    if (b.floors > 1 && b.style !== 'clap') for (let f = 1; f < b.floors; f++) { const sc = tint(boxUV(b.w + 0.1, 0.14, b.d + 0.1, 2), b.trim ?? 0xe8e2d4); sc.translate(0, f * b.fh + 0.3, 0); sc.applyMatrix4(T); put('Concrete046', sc); }
    // plinth
    const pl = tint(boxUV(b.w + 0.12, 0.6, b.d + 0.12, 2), 0xbbbbbb); pl.translate(0, 0.3, 0); pl.applyMatrix4(T); put('Concrete034', pl);
    if (b.roof === 'gable') {
      const rh = b.roofH || b.w * 0.28, ov = 0.45, rw = b.w / 2 + ov, L = b.d + ov * 2;
      const s = new THREE.Shape([new THREE.Vector2(-rw, 0), new THREE.Vector2(rw, 0), new THREE.Vector2(0, rh)]);
      const g = new THREE.ExtrudeGeometry(s, { depth: L, bevelEnabled: false }); g.translate(0, H, -L / 2);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2.2, uv.getY(i) / 2.2);
      tint(g, b.roofColor || 0xffffff); g.applyMatrix4(T); put(b.roofMat, g);
      const gab = tint(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(-b.w / 2, 0), new THREE.Vector2(b.w / 2, 0), new THREE.Vector2(0, rh * (b.w / 2) / rw)])), b.color);
      for (const sz of [-1, 1]) { const q = gab.clone(); if (sz < 0) q.rotateY(Math.PI); q.translate(0, H, sz * (b.d / 2 + 0.001)); const uv2 = q.attributes.uv; for (let i = 0; i < uv2.count; i++) uv2.setXY(i, uv2.getX(i) / 2.5, uv2.getY(i) / 2.5); q.applyMatrix4(T); put(b.wall, q); }
    } else {
      const par = tint(boxUV(b.w + 0.3, 0.7, b.d + 0.3, 2), b.parapet || 0x9a948a); par.translate(0, H + 0.35, 0); par.applyMatrix4(T); put('Concrete034', par);
      const top = tint(boxUV(b.w - 0.3, 0.1, b.d - 0.3, 3), 0x55524c); top.translate(0, H + 0.62, 0); top.applyMatrix4(T); put('Concrete034', top);
    }
    // windows on the front and back, sides if wide enough
    const ww = b.win?.w ?? 1.1, wh = b.win?.h ?? 1.5, step = b.win?.every ?? 2.8;
    const faces = [[0, b.d / 2, 0, b.w], [Math.PI, -b.d / 2, 0, b.w], [Math.PI / 2, b.w / 2, 1, b.d], [-Math.PI / 2, -b.w / 2, 1, b.d]];
    faces.forEach(([fr, off, sideways, len], fi) => {
      if (fi >= 2 && len < 8) return;
      const n = Math.max(1, Math.floor((len - 1.4) / step)), sp = len / n;
      for (let f = 0; f < b.floors; f++) for (let k = 0; k < n; k++) {
        const lx = -len / 2 + sp * (k + 0.5), ly = f * b.fh + b.fh * 0.55 + 0.3;
        if (f === 0 && fi === 0 && b.door && Math.abs(lx) < sp * 0.6) continue;
        const m = new THREE.Matrix4().makeRotationY(fr).setPosition(sideways ? off : lx, ly, sideways ? -lx * Math.sign(off) : off);
        m.premultiply(new THREE.Matrix4().makeRotationY(0)); const wm = T.clone().multiply(m).multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.02));
        addWindow(wm, ww, f === 0 && b.shop && fi === 0 ? wh * 1.4 : wh, R() < (b.lit ?? cfg.litFrac), b.shutters ? R.pick(SHUTTER) : null);
      }
    });
    if (b.door) {
      const dm = T.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.25 + 0.3, b.d / 2 + 0.03));
      W.frame.push(dm.clone().multiply(new THREE.Matrix4().makeScale(1.5, 2.6, 0.12)));
      (R() < 0.3 && cfg.lamps ? W.lit : W.glass).push(dm.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.07)).multiply(new THREE.Matrix4().makeScale(1.1, 2.3, 1)));
    }
    if (b.balcony) for (let f = 1; f < b.floors; f++) {
      const s = tint(boxUV(b.w * 0.5, 0.15, 1.2, 2), 0xd8d2c4); s.translate(0, f * b.fh + 0.3, b.d / 2 + 0.6); s.applyMatrix4(T); put('Concrete046', s);
      const r1 = tint(new THREE.BoxGeometry(b.w * 0.5, 0.05, 0.05), 0x222222); r1.translate(0, f * b.fh + 1.3, b.d / 2 + 1.18); r1.applyMatrix4(T); put('paint', r1);
      for (let k = 0; k <= 8; k++) { const p = tint(new THREE.BoxGeometry(0.03, 1, 0.03), 0x222222); p.translate(-b.w * 0.25 + k * b.w * 0.5 / 8, f * b.fh + 0.85, b.d / 2 + 1.18); p.applyMatrix4(T); put('paint', p); }
    }
    if (b.awning) { const a = tint(new THREE.BoxGeometry(b.w * 0.8, 0.08, 1.6), b.awning); a.rotateX(0.25); a.translate(0, 3.1, b.d / 2 + 0.75); a.applyMatrix4(T); put('paint', a); }
    if (b.fireEscape) for (let f = 1; f < b.floors; f++) {
      const pz = b.d / 2 + 0.6, px = b.w * 0.22;
      const pl2 = tint(new THREE.BoxGeometry(2.6, 0.06, 1.1), 0x2a2622); pl2.translate(px, f * b.fh + 0.25, pz); pl2.applyMatrix4(T); put('paint', pl2);
      const rl = tint(new THREE.BoxGeometry(2.6, 0.05, 0.05), 0x2a2622); rl.translate(px, f * b.fh + 1.2, pz + 0.53); rl.applyMatrix4(T); put('paint', rl);
      const st = tint(new THREE.BoxGeometry(0.6, 0.06, 3.3), 0x2a2622); st.rotateX(-0.95); st.rotateY(Math.PI / 2); st.translate(px, f * b.fh - b.fh / 2 + 0.3, pz); st.applyMatrix4(T); put('paint', st);
    }
    if (b.tower) waterTower(T, H + 0.7, b.w * 0.2);
    if (b.chimney) { const c = tint(boxUV(1.2, 3.5, 1.2, 2), 0xffffff); c.translate(b.w * 0.3, H + 1.5, -b.d * 0.2); c.applyMatrix4(T); put(b.wall === 'Bricks097' ? 'Bricks097' : 'Concrete034', c); }
    if (b.ac) acSpots.push(T.clone().multiply(new THREE.Matrix4().makeTranslation(R.range(-b.w / 3, b.w / 3), H + 0.7, R.range(-b.d / 4, b.d / 4))));
    if (b.ghost?.isTexture) signs.push({ T: T.clone().multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(b.w / 2 + 0.02, H - 2.2, 0)), w: Math.min(b.d * 0.8, 9), h: 2.4, tex: b.ghost });
    if (b.sign) signs.push({ T: T.clone().multiply(new THREE.Matrix4().makeTranslation(0, b.sign.y ?? 3.6, b.d / 2 + 0.06)), w: b.sign.w, h: b.sign.h, tex: b.sign.tex, lit: b.sign.lit });
    block(b.x, b.z, b.w + 0.4, b.d + 0.4, b.rot);
  }
  const acSpots = [], signs = [], lampSpots = [];
  function waterTower(T, y, r) {
    const legs = 4, h = 4;
    for (let k = 0; k < legs; k++) { const a = k / legs * Math.PI * 2 + 0.78; const l = tint(new THREE.CylinderGeometry(0.1, 0.12, h, 5), 0x3a2e26); l.translate(Math.cos(a) * r * 0.8, y + h / 2, Math.sin(a) * r * 0.8); l.applyMatrix4(T); put('paint', l); }
    const tank = new THREE.CylinderGeometry(r, r, r * 1.6, 16, 1, true); tint(tank, 0xb8a58c); const uv = tank.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 2.4, uv.getY(i)); tank.translate(0, y + h + r * 0.8, 0); tank.applyMatrix4(T); put('Planks012', tank);
    const cone = tint(new THREE.ConeGeometry(r * 1.08, r * 0.8, 16), 0x4a4038); cone.translate(0, y + h + r * 1.6 + r * 0.4, 0); cone.applyMatrix4(T); put('paint', cone);
  }

  // ---------- style recipes ----------
  const names = {
    harbor: [['TIDE & TACKLE', '#1f4a5a'], ['SALT CAFE', '#8a3b2e'], ['DOCKSIDE LAUNDRY', '#2f5d4a'], ['PIER 9 BARBER', '#5a3a6a']],
    mill: [['KILN STREET LOFTS', '#5a1e14'], ['MILLRACE HARDWARE', '#1f3a2a'], ['UNION COFFEE', '#2a2a2a'], ['BOBBIN & SONS 1898', '#5a1e14']],
    desert: [['DRY WASH MOTEL', '#7a2a1a'], ['CACTUS AUTO GLASS', '#1f4a5a'], ['ROCKHOUND TACOS', '#8a5a1a'], ['24H ICE', '#1f3a6a']],
  }[cfg.key];
  let nameI = 0;
  const shopSign = () => { const [t, c] = names[nameI++ % names.length]; return signTex([[t, 0.5, '#f4ecdc']], { w: 1024, h: 180, bg: c, border: '#f4ecdc' }); };
  function recipe(s, nearFront) {
    if (cfg.style === 'stucco') {
      const clap = R() < 0.25;
      const floors = R() < 0.35 ? 1 : R() < 0.7 ? 2 : 3;
      return { w: R.range(9, 13), d: R.range(9, 12), floors, fh: 3.2, wall: clap ? R.pick(['WoodSiding005', 'WoodSiding008']) : 'Plaster001', color: clap ? 0xffffff : R.pick(PASTEL), roof: floors < 3 && R() < 0.75 ? 'gable' : 'flat', style: clap ? 'clap' : 'stucco', trim: clap ? 0xf2efe6 : 0xf4ede0, roofMat: clap ? 'CorrugatedSteel005' : 'RoofingTiles006', roofColor: clap ? 0x8a8f94 : 0xffffff, shutters: !clap && R() < 0.6, balcony: floors > 1 && R() < 0.4, door: true, ac: R() < 0.4, shop: floors > 1 && R() < 0.3, tile: clap ? 2.5 : 3 };
    }
    if (cfg.style === 'brick') {
      const ware = R() < 0.4;
      return ware
        ? { trim: 0x9a8a7a, w: R.range(18, 26), d: R.range(14, 18), floors: R.pick([3, 4, 5]), fh: 3.8, wall: 'Bricks097', color: 0xffffff, roof: 'flat', parapet: 0x7a4a3a, win: { w: 1.4, h: 2.0, every: 3.0 }, door: true, fireEscape: R() < 0.5, tower: R() < 0.35, chimney: R() < 0.4, ghost: R() < 0.5 ? 'ghost' : null, ac: true, tile: 2.2 }
        : { trim: 0xb8a896, w: R.range(7, 10), d: R.range(11, 13), floors: R.pick([2, 3, 3, 4]), fh: 3.3, wall: R() < 0.8 ? 'Bricks097' : 'WoodSiding008', color: R() < 0.5 ? 0xffffff : 0xd8c4b4, roof: R() < 0.3 ? 'gable' : 'flat', roofMat: 'RoofingTiles006', roofColor: 0x5a5a60, parapet: 0x6a4a3a, win: { w: 1.1, h: 1.8, every: 2.4 }, door: true, fireEscape: R() < 0.3, chimney: R() < 0.5, tile: 2.2 };
    }
    const shed = R() < 0.3;
    return { trim: shed ? 0xb0b0a8 : 0xc8b49a, w: R.range(10, 16), d: R.range(9, 13), floors: 1, fh: R.range(3.6, 4.4), wall: shed ? 'CorrugatedSteel005' : 'Plaster001', color: shed ? 0xd0cfc8 : R.pick(DESERT), roof: shed ? 'gable' : 'flat', roofMat: 'CorrugatedSteel005', roofColor: 0xb0b0a8, roofH: 1.4, parapet: 0xb89a80, win: { w: 1.6, h: 1.3, every: 3.4 }, door: true, awning: !shed && R() < 0.5 ? R.pick([0x2f6f73, 0x9a3b2e, 0xd0a040]) : null, ac: R() < 0.7, shop: true, tile: shed ? 2 : 3 };
  }

  // ---------- the hood: buildings along both sides of the road ----------
  const signEvery = 3; let count = 0;
  for (const side of [-1, 1]) {
    let s = 34 + R.range(0, 8);
    while (s < cfg.zones.hood - 8) {
      const b = recipe(s);
      const a = path.at(s + b.w / 2), set = R.range(3.5, 6.5), o = side * (half + 3.5 + set + b.d / 2);
      b.x = a.x - a.tz * o; b.z = a.z + a.tx * o; b.rot = Math.atan2(-side * -a.tz, -side * a.tx);
      // face the road: local +Z points to the road
      b.rot = Math.atan2(a.tz * side, -a.tx * side);
      const n = path.nearest(b.x, b.z, 2);
      if (n.d > half + 3 + b.d / 2 - 0.5 && !blocked(b.x, b.z, 2) && hAt(b.x, b.z) > 0.2) {
        if (++count % signEvery === 0 && cfg.style !== 'brick') { b.sign = { w: Math.min(b.w * 0.7, 7), h: 1.2, tex: shopSign(), y: b.fh * 0.92 }; b.shop = true; }
        if (cfg.style === 'brick' && b.ghost) b.ghost = signTex([[names[nameI++ % names.length][0], 0.42, 'rgba(240,230,210,.78)']], { w: 1024, h: 270, bg: null, font: 'Anton' });
        building(b);
      }
      s += b.w + R.range(2, 7);
    }
  }
  // a second row behind the first, for depth
  for (const side of [-1, 1]) for (let s = 50; s < cfg.zones.hood - 30; s += R.range(16, 26)) {
    const b = recipe(s); const a = path.at(s), o = side * (half + 3.5 + R.range(22, 30) + b.d / 2);
    b.x = a.x - a.tz * o; b.z = a.z + a.tx * o; b.rot = Math.atan2(a.tz * side, -a.tx * side) + R.range(-0.08, 0.08);
    if (!blocked(b.x, b.z, 2.5) && path.nearest(b.x, b.z, 2).d > 18 && hAt(b.x, b.z) > 0.2) building(b);
  }

  // ---------- clubhouse with its garage ----------
  const club = { x: 0, z: 34, w: 26, d: 16, h: 7.2 };
  {
    const T = new THREE.Matrix4().makeTranslation(club.x, y0, club.z);
    const wm = cfg.lotWall, wc = cfg.lotTint;
    const box = (w, h, d, x, y, z, mat = wm, c = wc, tile = 2.5) => { const g = tint(boxUV(w, h, d, tile), c); g.translate(x, y, z); g.applyMatrix4(T); put(mat, g); };
    const D = club.d, Wd = club.w, Hh = club.h;
    box(Wd, Hh, 0.4, 0, Hh / 2, D / 2 - 0.2);           // back
    box(0.4, Hh, D, -Wd / 2 + 0.2, Hh / 2, 0);            // left
    box(0.4, Hh, D, Wd / 2 - 0.2, Hh / 2, 0);             // right
    box(Wd + 0.8, 0.5, D + 0.8, 0, Hh + 0.25, 0, 'Concrete034', 0x8a8680); // roof slab
    box(0.3, Hh, D - 0.4, 1, Hh / 2, 0, 'Concrete046', 0xc8c4bc);           // partition
    // front: garage opening from x=-11 to -2, 4.6 m tall
    box(1.6, Hh, 0.4, -Wd / 2 + 0.8, Hh / 2, -D / 2 + 0.2);
    box(9.4, Hh - 4.6, 0.4, -6.5, 4.6 + (Hh - 4.6) / 2, -D / 2 + 0.2);
    box(Wd / 2 + 2, Hh, 0.4, 1.8 + (Wd / 2 - 1.8) / 2 + 0.2 - 0.2, Hh / 2, -D / 2 + 0.2);
    // interior: floor, ceiling, walls
    box(12.4, 0.1, D - 0.8, -6.3, 0.07, 0, 'Concrete034', 0x9c9890, 3);
    box(12.4, 0.1, D - 0.8, -6.3, Hh - 0.15, 0, 'CorrugatedSteel005', 0x77756f, 2);
    const inner = (w, h, d, x, y, z) => box(w, h, d, x, y, z, 'CorrugatedSteel005', 0xa9a59c, 2);
    inner(12, Hh - 0.3, 0.05, -6.3, Hh / 2, D / 2 - 0.45);
    // bar side windows and door on the front
    for (const x of [4.2, 9.6]) addWindow(T.clone().multiply(new THREE.Matrix4().makeTranslation(x, 2.2, -D / 2 - 0.03)).multiply(new THREE.Matrix4().makeRotationY(Math.PI)), 2.6, 1.6, true);
    const dm = T.clone().multiply(new THREE.Matrix4().makeTranslation(6.9, 1.35, -D / 2 - 0.04)).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
    W.frame.push(dm.clone().multiply(new THREE.Matrix4().makeScale(1.6, 2.8, 0.12)));
    W.glass.push(dm.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, 0.07)).multiply(new THREE.Matrix4().makeScale(1.2, 2.5, 1)));
    block(club.x, club.z, Wd, D, 0);
  }
  // rolled-up garage door, inside the opening
  const doors = [];
  doors.push(mat4(-6.5, y0 + 4.3, club.z - club.d / 2 + 0.6, Math.PI, 1));

  // ---------- waterfront ----------
  const end = path.at(path.L), front = { x: end.x, z: end.z, y: end.y };
  const boats = [];
  if (cfg.front === 'marina') {
    const qz = end.z - 10, qy = end.y;
    // quay slab with a wall down to the sea
    const q = tint(boxUV(150, qy + 6, 22, 3), 0xb8b2a6); q.translate(end.x, (qy - 6) / 2, qz); put('Concrete034', q);
    for (const fx of [-48, -24, 0, 24, 48]) {
      const L = 46, x = end.x + fx;
      const pier = tint(boxUV(2.6, 0.3, L, 2), 0xffffff); pier.translate(x, qy - 0.35, qz - 11 - L / 2); put('Planks012', pier);
      for (let k = 0; k <= L; k += 4) for (const sx of [-1.2, 1.2]) { const p = tint(new THREE.CylinderGeometry(0.14, 0.14, 7, 6), 0x5a4a3a); p.translate(x + sx, qy - 3.4, qz - 11 - k); put('paint', p); }
      for (let k = 0; k < 4; k++) if (R() < 0.85) boats.push({ x: x + (k % 2 ? 4.6 : -4.6), z: qz - 18 - Math.floor(k / 2) * 14 - R.range(0, 4), rot: R.range(-0.05, 0.05), kind: R() < 0.55 ? 'sail' : 'motor', ph: R() * 6 });
    }
    block(end.x, qz, 150, 22, 0, false);
    // two clapboard boathouses on the quay
    for (const [dx, col] of [[-40, 0xffffff], [34, 0xffffff]]) building({ x: end.x + dx, z: qz + 4, y: qy - 0.3, rot: 0, w: 12, d: 10, floors: 1, fh: 5, wall: dx < 0 ? 'WoodSiding005' : 'WoodSiding008', color: col, roof: 'gable', roofMat: 'CorrugatedSteel005', roofColor: 0x8a8f94, door: true, tile: 2.5, sign: { w: 7, h: 1.1, y: 4.3, tex: signTex([[dx < 0 ? 'SALTMARSH BOAT CO.' : 'BAIT · ICE · FUEL', 0.5, '#f4ecdc']], { w: 1024, h: 160, bg: '#1f3a4a', border: '#f4ecdc' }) } });
    // a lighthouse on the breakwater
    const lx = end.x + 150, lz = qz - 130;
    const bw = tint(boxUV(10, 3, 150, 3), 0x9a948a); bw.rotateY(0.9); bw.translate(lx - 50, 0.2, lz + 40); put('Concrete034', bw);
    const lh = tint(new THREE.CylinderGeometry(1.8, 2.6, 18, 20), 0xf2efe8); lh.translate(lx, 9.5, lz); put('paint', lh);
    for (const y of [5, 11]) { const band = tint(new THREE.CylinderGeometry(2.25 - y * 0.03, 2.35 - y * 0.03, 2.2, 20), 0xb8382a); band.translate(lx, y, lz); put('paint', band); }
    const cap = tint(new THREE.CylinderGeometry(1.2, 1.5, 2, 12), 0x2a2a2a); cap.translate(lx, 19.5, lz); put('paint', cap);
  } else if (cfg.front === 'quay') {
    const qz = end.z - 6, qy = end.y;
    const q = tint(boxUV(360, qy + 6, 16, 2.4), 0xffffff); q.translate(end.x, (qy - 6) / 2, qz); put('Bricks097', q);
    const cap = tint(boxUV(360, 0.3, 1.2, 2), 0xb0aca4); cap.translate(end.x, qy + 0.15, qz - 7.4); put('Concrete046', cap);
    block(end.x, qz, 360, 16, 0, false);
    // warehouses on the quay, facing the river
    for (const dx of [-74, -46, 44, 74]) building({ x: end.x + dx, z: qz + 16, y: qy - 0.3, rot: Math.PI, w: 24, d: 16, floors: 4, fh: 3.8, wall: 'Bricks097', color: 0xffffff, roof: 'flat', parapet: 0x7a4a3a, win: { w: 1.4, h: 2, every: 3 }, door: true, tower: dx === -46, ghost: signTex([[dx < 0 ? 'MILLRACE WOOLEN CO.' : 'RIVER STORES', 0.42, 'rgba(240,230,210,.78)']], { w: 1024, h: 270, bg: null }), tile: 2.2 });
    // steel truss bridge over the river
    const bx = end.x - 120, bz0 = qz - 8, L = 76, by = qy + 0.2;
    const deck = tint(boxUV(9, 0.6, L, 3), 0x8a8680); deck.translate(bx, by, bz0 - L / 2); put('Concrete034', deck);
    const steel = 0x3f5a4a;
    for (const sx of [-4.6, 4.6]) {
      const top = tint(new THREE.BoxGeometry(0.4, 0.4, L - 8), steel); top.translate(bx + sx, by + 6, bz0 - L / 2); put('paint', top);
      const bot = tint(new THREE.BoxGeometry(0.4, 0.5, L), steel); bot.translate(bx + sx, by + 0.4, bz0 - L / 2); put('paint', bot);
      for (let k = 0; k <= 9; k++) {
        const z = bz0 - 4 - k * (L - 8) / 9;
        const v = tint(new THREE.BoxGeometry(0.3, 6, 0.3), steel); v.translate(bx + sx, by + 3, z); put('paint', v);
        if (k < 9) { const dg = tint(new THREE.BoxGeometry(0.25, Math.hypot(6, (L - 8) / 9), 0.25), steel); dg.rotateX(Math.atan2((L - 8) / 9, 6) * (k % 2 ? 1 : -1)); dg.translate(bx + sx, by + 3, z - (L - 8) / 18); put('paint', dg); }
      }
    }
    for (let k = 0; k <= 9; k++) { const t = tint(new THREE.BoxGeometry(9.6, 0.3, 0.3), steel); t.translate(bx, by + 6, bz0 - 4 - k * (L - 8) / 9); put('paint', t); }
    for (const z of [bz0 - 26, bz0 - 50]) { const pier = tint(boxUV(5, 9, 4, 2.4), 0xffffff); pier.translate(bx, by - 4.5, z); put('Bricks097', pier); }
    block(bx, bz0 - L / 2, 10, L, 0);
    for (let k = 0; k < 3; k++) boats.push({ x: end.x + 20 + k * 12, z: qz - 12, rot: Math.PI / 2, kind: 'motor', ph: k });
  } else {
    // reservoir: a boat ramp, a shack and the dam
    const qz = end.z - 4, qy = end.y;
    const pad = tint(boxUV(40, 0.4, 16, 3), 0xc8c0b4); pad.translate(end.x, qy - 0.15, qz); put('Concrete046', pad);
    const ramp = tint(boxUV(8, 0.4, 24, 3), 0xb8b0a4); ramp.rotateX(-0.09); ramp.translate(end.x - 8, qy - 1.2, qz - 18); put('Concrete046', ramp);
    block(end.x, qz, 40, 16, 0, false);
    building({ x: end.x + 13, z: qz + 2, y: qy - 0.3, rot: Math.PI * 0.5, w: 8, d: 6, floors: 1, fh: 3.4, wall: 'CorrugatedSteel005', color: 0xd8d0c0, roof: 'gable', roofMat: 'CorrugatedSteel005', roofColor: 0x9a9890, roofH: 1, door: true, tile: 2, sign: { w: 5.5, h: 1, y: 3.2, tex: signTex([['BOAT RENTAL', 0.55, '#f4ecdc']], { w: 1024, h: 180, bg: '#7a2a1a', border: '#f4ecdc' }) } });
    // floating dock
    const dock = tint(boxUV(3, 0.3, 26, 2), 0xffffff); dock.translate(end.x + 6, 0.15, qz - 22); put('Planks012', dock);
    for (let k = 0; k < 3; k++) boats.push({ x: end.x + 10.5, z: qz - 14 - k * 8, rot: 0, kind: 'motor', ph: k * 2 });
    // the dam: a curved concrete wall on the reservoir's east arc, with a walkway and lamps
    const cx = -40, cz = -790, rx = 262, rz = 177;
    for (let k = 0; k < 40; k++) {
      const a0 = 0.32 + k * 0.022, a1 = a0 + 0.022, x0 = cx + Math.cos(a0) * rx, z0 = cz + Math.sin(a0) * rz, x1 = cx + Math.cos(a1) * rx, z1 = cz + Math.sin(a1) * rz;
      const L = Math.hypot(x1 - x0, z1 - z0) + 0.2, seg = tint(boxUV(L, 26, 6, 4), 0xd6cfc2);
      seg.translate(0, -8, 0); seg.rotateY(-Math.atan2(z1 - z0, x1 - x0)); seg.translate((x0 + x1) / 2, 0, (z0 + z1) / 2); put('Concrete046', seg);
      if (k % 5 === 0) lampSpots.push([(x0 + x1) / 2, 5.1, (z0 + z1) / 2]);
    }
    const tw = tint(new THREE.CylinderGeometry(4, 4.5, 22, 20), 0xd6cfc2); tw.translate(cx + Math.cos(0.55) * rx - 30, 0, cz + Math.sin(0.55) * rz - 20); put('Concrete046', tw);
  }

  // ---------- street furniture ----------
  const lampPole = merge([new THREE.CylinderGeometry(0.07, 0.11, 6.5, 6).translate(0, 3.25, 0), new THREE.CylinderGeometry(0.05, 0.05, 1.6, 5).rotateZ(Math.PI / 2).translate(0.75, 6.4, 0)].map(g => g.toNonIndexed()));
  const lampHead = new THREE.BoxGeometry(0.75, 0.12, 0.34).translate(1.45, 6.3, 0);
  const lampSpotsRoad = [];
  for (let s = 20; s < path.L; s += 34) {
    if (s > cfg.zones.hood + 10 && s < cfg.zones.woods - 10 && cfg.key !== 'desert') continue;
    const a = path.at(s), side = (Math.floor(s / 34) % 2) ? 1 : -1, o = side * (half + 0.9), x = a.x - a.tz * o, z = a.z + a.tx * o;
    if (blocked(x, z, 0.3)) continue;
    lampSpotsRoad.push(mat4(x, a.y + 0.15, z, Math.atan2(-a.tz * side, a.tx * side) - Math.PI / 2));
    colliders.push({ x, z, r: 0.2 });
  }
  // power poles with sagging lines through the hood and the wash (desert), the woods (mill)
  const poles = [], wires = [];
  if (cfg.key !== 'harbor') {
    let prev = null;
    for (let s = 12; s < path.L - 20; s += 38) {
      const a = path.at(s), o = -(half + 4.2), x = a.x - a.tz * o, z = a.z + a.tx * o; if (blocked(x, z, 0.4)) { prev = null; continue; }
      const y = hAt(x, z), ry = Math.atan2(a.tx, a.tz);
      poles.push(mat4(x, y, z, ry)); colliders.push({ x, z, r: 0.25 });
      const tops = [-1.1, 0, 1.1].map(k => new V3(x + Math.cos(ry) * k, y + 8.6, z - Math.sin(ry) * k));
      if (prev) tops.forEach((p, k) => { const q = prev[k]; for (let i = 0; i < 8; i++) { const t0 = i / 8, t1 = (i + 1) / 8, sag = t => Math.sin(Math.PI * t) * 0.9; wires.push(new V3().lerpVectors(q, p, t0).setY(q.y + (p.y - q.y) * t0 - sag(t0)), new V3().lerpVectors(q, p, t1).setY(q.y + (p.y - q.y) * t1 - sag(t1))); } });
      prev = tops;
    }
    const poleGeo = merge([new THREE.CylinderGeometry(0.13, 0.17, 9, 6).translate(0, 4.5, 0), new THREE.BoxGeometry(2.8, 0.14, 0.14).translate(0, 8.5, 0)].map(g => g.toNonIndexed()));
    const pm = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x4a3c30, roughness: 0.9 }), poles.length); poles.forEach((m, i) => pm.setMatrixAt(i, m)); pm.castShadow = true; scene.add(pm);
    const wl = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wires), new THREE.LineBasicMaterial({ color: 0x1a1a1a })); scene.add(wl);
  }
  // guard rail through the woods
  {
    const posts = [], railGs = [];
    for (const side of [-1, 1]) {
      const prof = side > 0 ? [[half + 1.4, 0.45], [half + 1.4, 0.8]] : [[-half - 1.4, 0.8], [-half - 1.4, 0.45]]; prof.uvW = 1;
      railGs.push(sweepRail(path, cfg.zones.hood + 25, cfg.zones.woods - 25, prof));
      for (let s = cfg.zones.hood + 25; s < cfg.zones.woods - 25; s += 4) { const a = path.at(s), o = side * (half + 1.5); posts.push(mat4(a.x - a.tz * o, a.y, a.z + a.tx * o, Math.atan2(a.tx, a.tz))); }
    }
    const rail = new THREE.Mesh(merge(railGs), new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 0.85, roughness: 0.35, side: THREE.DoubleSide })); rail.castShadow = true; scene.add(rail);
    const pg = new THREE.BoxGeometry(0.12, 0.9, 0.12).translate(0, 0.45, 0);
    const pi = new THREE.InstancedMesh(pg, M.metal, posts.length); posts.forEach((m, i) => pi.setMatrixAt(i, m)); pi.castShadow = true; scene.add(pi);
  }
  function sweepRail(p, s0, s1, prof) {
    const pts = [], idx = []; let r = 0;
    for (let s = s0; s <= s1; s += 2, r++) { const a = p.at(s); for (const [o, dy] of prof) pts.push(a.x - a.tz * o, a.y + dy, a.z + a.tx * o); if (r) idx.push((r - 1) * 2, r * 2, (r - 1) * 2 + 1, (r - 1) * 2 + 1, r * 2, r * 2 + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setIndex(idx); g.computeVertexNormals(); return g.toNonIndexed();
  }

  // ---------- lot dressing: start line, painted bays, banner, string lights ----------
  const lotPaint = canvasTex(1024, 1024, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(236,230,214,.85)';
    // map: x -30..30 -> 0..1024, z -14..32 -> 0..1024 (lot plane is 60 x 46)
    const X = x => (x + 30) / 60 * w, Z = z => (32 - z) / 46 * h;
    for (let k = 0; k < 9; k++) { const x = -22 + k * 3.6; g.fillRect(X(x) - 3, Z(23), 6, Z(17) - Z(23)); }
    // start line across the exit, checkered
    const s0 = Z(-9.5); for (let i = 0; i < 24; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2 === 0) g.fillRect(X(-4.5) + i * (X(4.5) - X(-4.5)) / 24, s0 + j * 14, (X(4.5) - X(-4.5)) / 24, 14);
    g.font = '40px Anton, Impact, sans-serif'; g.textAlign = 'center'; g.save(); g.translate(X(0), Z(-6.5)); g.scale(1, -1); g.fillText('START', 0, 0); g.restore();
    g.globalAlpha = 0.18; g.fillStyle = '#000'; for (let i = 0; i < 40; i++) { g.beginPath(); g.ellipse(Math.random() * w, Math.random() * h, 10 + Math.random() * 40, 6 + Math.random() * 20, Math.random() * 3, 0, 7); g.fill(); }
  }, { srgb: true });
  lotPaint.flipY = false;
  const paint = new THREE.Mesh(new THREE.PlaneGeometry(60, 46), new THREE.MeshStandardMaterial({ map: lotPaint, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  paint.rotation.x = -Math.PI / 2; paint.position.set(0, y0 + 0.06, 9); paint.receiveShadow = true; scene.add(paint);
  // start gantry
  {
    const g = new THREE.Group(); g.position.set(0, y0, -9.5);
    for (const sx of [-5.6, 5.6]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 5.4, 0.3), M.metal); p.position.set(sx, 2.7, 0); p.castShadow = true; g.add(p); }
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 1.2), new THREE.MeshStandardMaterial({ map: signTex([['BAD FOX MC · STREET RACE · START', 0.46, '#f2ebdd']], { w: 1536, h: 170, bg: '#111', border: '#d9a441' }), side: THREE.DoubleSide, roughness: 0.6 }));
    banner.position.set(0, 4.9, 0); g.add(banner); scene.add(g);
    colliders.push({ x: -5.6, z: -9.5, r: 0.3 }, { x: 5.6, z: -9.5, r: 0.3 });
  }
  // job board + turf map on the clubhouse front wall
  const jobs = [['DELIVERY', 'Parts run to the waterfront', '$1,400'], ['CHASE', 'Catch the Gutter Rats courier', '$2,100'], ['GETAWAY', 'Lose the heat after the job', '$3,000'], ['RACE', 'Lot to the water, no rules', 'Pink slip']];
  const jobTex = canvasTex(1024, 640, (g, w, h) => {
    g.fillStyle = '#6b4a2e'; g.fillRect(0, 0, w, h); g.fillStyle = '#b48a5a'; g.fillRect(18, 18, w - 36, h - 36);
    for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(80,50,20,${Math.random() * 0.25})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    g.fillStyle = '#1b1714'; g.font = '64px Anton, Impact, sans-serif'; g.textAlign = 'left'; g.fillText('JOB BOARD', 46, 96);
    jobs.forEach(([k, t, p], i) => {
      const x = 46 + (i % 2) * 480, y = 130 + Math.floor(i / 2) * 240, rot = (Math.random() - 0.5) * 0.06;
      g.save(); g.translate(x + 210, y + 100); g.rotate(rot); g.fillStyle = ['#f4ecdc', '#f2e2a8', '#e9eef2', '#f4ecdc'][i]; g.fillRect(-210, -100, 420, 200);
      g.fillStyle = '#b8382a'; g.beginPath(); g.arc(0, -86, 9, 0, 7); g.fill();
      g.fillStyle = '#1b1714'; g.font = '46px Anton, Impact, sans-serif'; g.fillText(k, -186, -30); g.font = '27px Barlow, Arial, sans-serif'; g.fillText(t, -186, 16); g.font = '38px Anton, Impact, sans-serif'; g.fillStyle = '#2f6f3a'; g.fillText(p, -186, 72); g.restore();
    });
  });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.25), new THREE.MeshStandardMaterial({ map: jobTex, roughness: 0.85 }));
  board.rotation.y = Math.PI; board.position.set(club.x + 4.6, y0 + 2.6, club.z - club.d / 2 - 0.25); scene.add(board);
  const turf = canvasTex(800, 800, (g, w, h) => {
    g.fillStyle = '#e9e0cc'; g.fillRect(0, 0, w, h);
    const mx = x => (x + 260) / 520 * w, mz = z => (z + 660) / 720 * h;
    const crews = [['#b8382a', 'BAD FOX MC'], ['#2f5d8a', 'TIDE KINGS'], ['#4a7a3a', 'GUTTER RATS']];
    for (let i = 0; i < 9; i++) { const z0 = -i * 70; g.fillStyle = crews[i % 3][0] + '55'; g.fillRect(0, mz(z0 - 70), w, mz(z0) - mz(z0 - 70)); }
    g.strokeStyle = '#1b1714'; g.lineWidth = 10; g.beginPath(); for (let i = 0; i <= path.N; i += 4) { const x = mx(path.X[i]), y = mz(path.Z[i]); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
    g.fillStyle = '#2b6a8a'; g.fillRect(0, mz(-660), w, 40);
    g.font = '52px Anton, Impact, sans-serif'; g.fillStyle = '#1b1714'; g.fillText('TURF', 30, 70);
    crews.forEach(([c, n], i) => { g.fillStyle = c; g.fillRect(30, 110 + i * 46, 30, 30); g.fillStyle = '#1b1714'; g.font = '30px Anton, Impact, sans-serif'; g.fillText(n, 72, 136 + i * 46); });
  });
  turf.flipY = true;
  const map = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshStandardMaterial({ map: turf, roughness: 0.8 }));
  map.rotation.y = Math.PI; map.position.set(club.x + 8.6, y0 + 2.6, club.z - club.d / 2 - 0.25); scene.add(map);
  // brand badge over the garage door
  const badgeTex = await loadTex('assets/brand/badge.webp', true, false);
  const badge = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6 * badgeTex.image.height / badgeTex.image.width), new THREE.MeshStandardMaterial({ map: badgeTex, transparent: true, alphaTest: 0.1, metalness: 0.6, roughness: 0.35 }));
  badge.rotation.y = Math.PI; badge.position.set(-6.5, y0 + 5.95, club.z - club.d / 2 - 0.05); scene.add(badge);
  // clubhouse wall sign
  signs.push({ T: new THREE.Matrix4().makeRotationY(Math.PI).setPosition(club.x + 6.9, y0 + 3.6, club.z - club.d / 2 - 0.06), w: 4.4, h: 0.8, tex: signTex([['CLUBHOUSE', 0.62, '#ffd9a0']], { w: 1024, h: 186, bg: '#141210', glow: '#ff9a3a' }), lit: true });
  // string lights across the lot
  const bulbs = [];
  for (const [a, b] of [[[-22, 6.5, 25.6], [-18, 5.4, -4]], [[-4, 6.5, 25.6], [2, 5.4, -4]], [[14, 6.5, 25.6], [20, 5.4, -4]]]) {
    const A = new V3(...a), Bv = new V3(...b);
    for (let i = 0; i <= 22; i++) { const t = i / 22, p = new V3().lerpVectors(A, Bv, t); p.y += y0 - Math.sin(Math.PI * t) * 1.3; bulbs.push(p); }
  }
  const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd08a).multiplyScalar(cfg.lamps ? 5 : 2.2) }), bulbs.length);
  bulbs.forEach((p, i) => bulbMesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, p.z))); scene.add(bulbMesh);
  const cord = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(bulbs.flatMap((p, i) => (i % 23 === 22) ? [] : [p, bulbs[i + 1]])), new THREE.LineBasicMaterial({ color: 0x111111 })); scene.add(cord);
  for (const p of [[-18, -4], [2, -4], [20, -4]]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 5.6, 6), M.dark); pole.position.set(p[0], y0 + 2.8, p[1]); pole.castShadow = true; scene.add(pole); colliders.push({ x: p[0], z: p[1], r: 0.2 }); }

  // ---------- flush merged geometry ----------
  flush();
  const inst = (geo, mat, list, shadow = false) => { if (!list.length) return null; const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); return im; };
  { const gi = inst(winQuad, M.glass, W.glass); if (gi) { const c = new THREE.Color(); for (let i = 0; i < W.glass.length; i++) gi.setColorAt(i, c.setRGB(...(R() < 0.25 ? [1, 0.9, 0.75] : [1, 1, 1]).map(v => v * R.range(0.55, 1)))); } } inst(winQuad, M.lit, W.lit); inst(unitBox, M.paint, W.frame, true);
  if (W.shut.length) { const im = inst(unitBox, M.paint, W.shut); W.shutC.forEach((c, i) => im.setColorAt(i, new THREE.Color(c))); }
  for (const s of signs) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), s.lit ? new THREE.MeshBasicMaterial({ map: s.tex, color: new THREE.Color(1.6, 1.6, 1.6) }) : new THREE.MeshStandardMaterial({ map: s.tex, transparent: !!s.tex && s.tex.image && s.w > 0, roughness: 0.8, depthWrite: true }));
    m.applyMatrix4(s.T); scene.add(m);
  }
  inst(lampPole, M.dark, lampSpotsRoad, true); inst(lampHead, M.lamp, lampSpotsRoad);
  if (lampSpots.length) { inst(lampPole, M.dark, lampSpots.map(p => mat4(p[0], p[1], p[2], 0))); inst(lampHead, M.lamp, lampSpots.map(p => mat4(p[0], p[1], p[2], 0))); }

  // ---------- boats ----------
  const boatGroup = new THREE.Group(); scene.add(boatGroup);
  const hullGeo = (() => {
    const s = new THREE.Shape(); s.moveTo(-1.3, 0); s.quadraticCurveTo(-1.35, 4, 0, 7.5); s.quadraticCurveTo(1.35, 4, 1.3, 0); s.lineTo(-1.3, 0);
    const g = new THREE.ExtrudeGeometry(s, { depth: 1.2, bevelEnabled: true, bevelSize: 0.15, bevelThickness: 0.2, bevelSegments: 2, curveSegments: 10 }); g.rotateX(Math.PI / 2); g.translate(0, 0.9, -3.5); return g;
  })();
  const hullM = new THREE.MeshPhysicalMaterial({ color: 0xf2f0ea, roughness: 0.35, clearcoat: 0.6 }), deckM = new THREE.MeshStandardMaterial({ color: 0x9a7a54, roughness: 0.7 }), sailM = new THREE.MeshStandardMaterial({ color: 0xece6da, roughness: 0.9, side: THREE.DoubleSide });
  for (const b of boats) {
    const g = new THREE.Group(); g.position.set(b.x, 0, b.z); g.rotation.y = b.rot;
    const hull = new THREE.Mesh(hullGeo, hullM); hull.position.y = -0.3; hull.castShadow = true; g.add(hull);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.72, 0.12, 6.2), new THREE.MeshStandardMaterial({ color: R.pick([0x1f3a5a, 0xb8382a, 0x2f6f73]) })); stripe.position.set(0, 0.45, 0.2); g.add(stripe);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.08, 6), deckM); deck.position.set(0, 0.62, 0.3); g.add(deck);
    if (b.kind === 'sail') {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 10, 6), M.metal); mast.position.set(0, 5.6, 0.6); mast.castShadow = true; g.add(mast);
      const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.2, 6), M.metal); boom.rotation.x = Math.PI / 2; boom.position.set(0, 1.9, 2.2); g.add(boom);
      const cover = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 3, 8), new THREE.MeshStandardMaterial({ color: 0x1f3a5a, roughness: 0.8 })); cover.rotation.x = Math.PI / 2; cover.position.set(0, 2.1, 2.2); g.add(cover);
    } else {
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.2, 2.2), hullM); cab.position.set(0, 1.25, 0.6); cab.castShadow = true; g.add(cab);
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.45, 1.6), M.glass); win.position.set(0, 1.45, 0.4); g.add(win);
    }
    g.userData = b; boatGroup.add(g);
  }

  // ---------- props (Poly Haven models) ----------
  const glb = n => loadGLB(`assets/models/${n}.glb`);
  const [door, car, barrel, barrel3, tyre, trash, aircon, chest, cart, shelves, crate, bench, picnic, chalk, lifebuoy, buoy, ubox, slight, rock7, rock9, propane, boombox] = await Promise.all(
    ['rollershutter_door', 'covered_car', 'Barrel_01', 'barrel_03', 'old_tyre', 'metal_trash_can', 'exterior_aircon_unit', 'metal_tool_chest', 'tool_cart', 'steel_frame_shelves_01', 'wooden_crate_01', 'painted_wooden_bench', 'wooden_picnic_table', 'standing_chalkboard_01', 'lifebuoy', 'ocean_buoy', 'utility_box_01', 'security_light', 'rock_07', 'rock_09', 'propane_tank', 'boombox'].map(glb));
  const fit = (g, size) => { const b = new THREE.Box3().setFromObject(g.scene); const s = b.getSize(new V3()); return size / Math.max(s.x, s.y, s.z); };
  const ground = (x, z) => hAt(x, z);
  const P = (model, list, size, shadow = true) => scene.add(instanceModel(model, list, { scale: fit(model, size), shadow }));
  // garage door rolled up + garage contents
  { const s = fit(door, 1); const sz = new THREE.Box3().setFromObject(door.scene).getSize(new V3()); scene.add(instanceModel(door, [mat4(-6.5, y0 + 4.6 - 0.9, club.z - club.d / 2 + 0.25, 0, 1)].map(m => m.multiply(new THREE.Matrix4().makeScale(9 / sz.x, 1.2 / sz.y, 1))), {})); }
  P(chest, [mat4(-11.2, y0 + 0.1, club.z + 5.5, Math.PI / 2)], 1.2);
  P(cart, [mat4(-2.6, y0 + 0.1, club.z + 5.8, -0.4)], 1.1);
  P(shelves, [mat4(-3.2, y0 + 0.1, club.z + 7.2, Math.PI)], 2.2);
  P(car, [mat4(16.5, y0 + 0.05, 14.5, -0.35)], 4.6);
  P(picnic, [mat4(13, y0 + 0.05, 1.5, 0.3)], 2.2);
  P(boombox, [mat4(12.7, y0 + 0.83, 1.6, 0.6)], 0.55);
  P(chalk, [mat4(8.5, y0 + 0.05, 23.2, Math.PI + 0.3)], 1.6);
  P(barrel, [mat4(-15.5, y0, 23.5, 0), mat4(-14.6, y0, 24.2, 1), mat4(18.5, y0, 23.8, 2)], 1.0);
  P(barrel3, [mat4(-24, y0, 2, 0.5)], 1.0);
  P(tyre, [mat4(-16.6, y0, 22.4, 0, 1, Math.PI / 2), mat4(-16.6, y0 + 0.25, 22.4, 0.4, 1, Math.PI / 2), mat4(-16.6, y0 + 0.5, 22.4, 0.9, 1, Math.PI / 2)], 0.75);
  P(propane, [mat4(11.6, y0, 24.6, 0)], 1.2);
  P(slight, [mat4(-12.5, y0 + 6.2, club.z - club.d / 2 - 0.3, Math.PI), mat4(11, y0 + 6.2, club.z - club.d / 2 - 0.3, Math.PI)], 0.6);
  // street props
  const tr = [], bx = [], cr = [];
  for (let s = 40; s < cfg.zones.hood; s += 45) { const a = path.at(s), side = R() < 0.5 ? -1 : 1, o = side * (half + 2.9), x = a.x - a.tz * o, z = a.z + a.tx * o; if (!blocked(x, z, 0.3)) tr.push(mat4(x, a.y + 0.2, z, R() * 6)); }
  for (let s = 60; s < cfg.zones.hood; s += 70) { const a = path.at(s), o = (half + 3.1), x = a.x - a.tz * o, z = a.z + a.tx * o; if (!blocked(x, z, 0.4)) bx.push(mat4(x, a.y + 0.2, z, Math.atan2(a.tx, a.tz))); }
  P(trash, tr, 1.0); P(ubox, bx, 1.4);
  if (acSpots.length) P(aircon, acSpots, 1.2);
  // waterfront props
  const benches = [], bouys = [], crates = [];
  for (let k = -3; k <= 3; k++) benches.push(mat4(front.x + k * 7 + 3, front.y + 0.15, front.z - (cfg.front === 'marina' ? 17 : cfg.front === 'quay' ? 9.5 : 9), Math.PI));
  if (cfg.front === 'marina') for (let k = 0; k < 7; k++) bouys.push(mat4(front.x + R.range(-90, 120), -0.3, front.z - R.range(90, 220), R() * 6));
  for (let k = 0; k < 6; k++) crates.push(mat4(front.x + R.range(-20, 20), front.y + 0.15, front.z - R.range(2, 6), R() * 6));
  P(bench, benches, 1.8); P(crate, crates, 0.9);
  if (bouys.length) P(buoy, bouys, 2.2);
  if (cfg.front !== 'dam') P(lifebuoy, [mat4(front.x - 9, front.y + 1.2, front.z - (cfg.front === 'marina' ? 20.5 : 13.6), 0, 1, Math.PI / 2)], 0.8);
  // rocks in the woods and hills
  const rocks = [];
  for (let k = 0; k < (cfg.key === 'desert' ? 120 : 60); k++) { const s = R.range(cfg.zones.hood, path.L), a = path.at(s), side = R() < 0.5 ? -1 : 1, o = side * (half + R.range(6, 70)), x = a.x - a.tz * o, z = a.z + a.tx * o; if (!blocked(x, z, 2)) rocks.push(mat4(x, ground(x, z) - 0.3, z, R() * 6, R.range(1, cfg.key === 'desert' ? 4 : 2.2))); }
  const rk = [rocks.filter((_, i) => i % 2), rocks.filter((_, i) => !(i % 2))];
  const rockTint = (g, c) => { g.scene.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.set(c); } }); return g; };
  const rc = cfg.key === 'desert' ? 0xd49a7a : cfg.key === 'mill' ? 0xa8aaa0 : 0xd8ccb8;
  P(rockTint(rock7, rc), rk[0], 1.6); P(rockTint(rock9, rc), rk[1], 1.6);

  // ---------- garage interior lights + the 6,000 key tags ----------
  const garage = { pos: new V3(-6.2, y0 + 0.12, club.z + 1.5), wallX: -club.w / 2 + 0.45, z0: club.z - club.d / 2 + 0.9, z1: club.z + club.d / 2 - 0.9, y0: y0 + 0.75, y1: y0 + 4.55 };
  for (const z of [club.z - 4, club.z + 2]) {
    const tube = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 2.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xf4f1e8).multiplyScalar(4) })); tube.position.set(-6.3, y0 + club.h - 0.4, z); scene.add(tube);
  }
  const gl = new THREE.PointLight(0xfff1dc, 60, 16, 1.4); gl.position.set(-6.3, y0 + 5.6, club.z - 1); scene.add(gl);
  const spot = new THREE.SpotLight(0xffe8c8, 220, 18, 0.55, 0.6, 1.4); spot.position.set(-3.5, y0 + 6.3, club.z - 3); spot.target.position.copy(garage.pos); scene.add(spot, spot.target);
  const wallL = new THREE.PointLight(0xffe4c0, 24, 12, 1.6); wallL.position.set(-9.5, y0 + 4.5, club.z + 1); scene.add(wallL);
  // turntable
  const turn = new THREE.Group(); turn.position.copy(garage.pos); scene.add(turn);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.5, 0.16, 48), new THREE.MeshStandardMaterial({ color: 0x2a2826, metalness: 0.7, roughness: 0.3 })); disc.position.y = -0.04; disc.receiveShadow = true; turn.add(disc);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.025, 6, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb35a).multiplyScalar(3) })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.05; turn.add(ring);
  garage.turn = turn;
  colliders.push({ x: garage.pos.x, z: garage.pos.z, r: 2.5 });

  // lot crew slots: bikes angled in a row in front of the clubhouse
  const crewSlots = [];
  for (let k = 0; k < 6; k++) crewSlots.push({ x: -9.5 + k * 3.7, z: 15.2 - Math.abs(k - 2) * 0.7, rot: 0.42 - k * 0.2 });

  const update = (dt, t) => {
    for (const b of boatGroup.children) { const u = b.userData; b.position.y = Math.sin(t * 0.9 + u.ph) * 0.12; b.rotation.z = Math.sin(t * 0.7 + u.ph) * 0.03; b.rotation.x = Math.sin(t * 0.6 + u.ph * 1.3) * 0.02; }
    gl.intensity = 60 + Math.sin(t * 50) * (Math.random() < 0.02 ? 25 : 0);
  };
  return { blocked, update, club, garage, crewSlots, front, footprints };
}
