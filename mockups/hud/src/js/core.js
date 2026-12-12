// Shared by the three HUD directions: the live model read from the game every frame, input glyphs, fox portraits
// rendered from the trait library, the local minimap, the county map and screen projection.
import * as THREE from 'three';
import { game } from './game.js';
import { CLUBS, SLICE, NODES, ROADS, DISTRICTS, OWNER, INFLUENCE, ATTACK, OBJECTIVES, JUNCTION, ACTIONS, turfIds } from './data.js';

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const pad4 = n => '#' + String(n).padStart(4, '0');
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const fill = (s, m) => s.replace('{turf}', m.turfName).replace('{club}', m.rival.name);
export const CAP_S = 150, TURF_S = 92, JUNCTION_S = JUNCTION.s;

// ---------- input glyphs ----------
// Gamepad glyphs are generic: face buttons by position (south, east, west, north), no console names or colours.
const FACE = { south: [0, 1], east: [1, 0], west: [-1, 0], north: [0, -1] };
function padSVG(b) {
  if (FACE[b]) {
    const [fx, fy] = FACE[b];
    const dots = Object.values(FACE).map(([x, y]) => `<circle cx="${12 + x * 6.5}" cy="${12 + y * 6.5}" r="${x === fx && y === fy ? 4.6 : 3}" class="${x === fx && y === fy ? 'on' : ''}"/>`).join('');
    return `<svg viewBox="0 0 24 24" class="pad-face" aria-hidden="true">${dots}</svg>`;
  }
  if (/^D[ULRD]$/.test(b)) {
    const on = { DU: 'M9 2h6v7H9z', DD: 'M9 15h6v7H9z', DL: 'M2 9h7v6H2z', DR: 'M15 9h7v6h-7z' }[b];
    return `<svg viewBox="0 0 24 24" class="pad-dpad" aria-hidden="true"><path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" class="base"/><path d="${on}" class="on"/></svg>`;
  }
  if (b === 'view') return '<svg viewBox="0 0 24 24" class="pad-sys" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="6" class="base"/><rect x="7.5" y="9.5" width="5" height="5" rx="1" class="on"/><rect x="11.5" y="9.5" width="5" height="5" rx="1" class="on" opacity=".6"/></svg>';
  if (b === 'menu') return '<svg viewBox="0 0 24 24" class="pad-sys" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="6" class="base"/><path d="M8 10h8M8 12h8M8 14h8" class="ln"/></svg>';
  const m = /^(LS|RS)(.)?$/.exec(b);
  if (m) return `<span class="pad-stick">${m[1][0]}${m[2] ? `<i>${m[2]}</i>` : ''}</span>`;
  return `<span class="pad-trig">${esc(b)}</span>`;
}
const NAMES = { south: 'bottom button', east: 'right button', west: 'left button', north: 'top button', DU: 'D-pad up', DL: 'D-pad left', DR: 'D-pad right', DD: 'D-pad down', view: 'View', menu: 'Menu' };
/** The prompt for an action in the current input mode: keycaps, a generic gamepad glyph, or the touch control's name. */
export function glyph(action, input) {
  const a = ACTIONS[action]; if (!a) return '';
  if (input === 'pad') return `<span class="g g-pad" title="${esc(a.pad.map(p => NAMES[p] || p).join(' '))}">${a.pad.map(padSVG).join('')}</span>`;
  if (input === 'touch') return `<span class="g g-touch">${esc(a.touch)}</span>`;
  return `<span class="g g-key">${a.key.map(k => `<kbd>${esc(k)}</kbd>`).join('')}</span>`;
}
export const prompt = (action, input, label = ACTIONS[action].label) => `<span class="prompt">${glyph(action, input)}<span>${esc(label)}</span></span>`;

// ---------- fox portraits, rendered from the trait library ----------
let pr = null; const portraits = new Map();
export function portrait(n) {
  if (portraits.has(n)) return portraits.get(n);
  const p = (async () => {
    if (!pr) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 320;
      const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
      renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xfff1e0, 0x3a2c22, 1.4));
      const key = new THREE.DirectionalLight(0xffe2c4, 3.2); key.position.set(1.2, 1.6, 2); scene.add(key);
      const rim = new THREE.DirectionalLight(0xff9a5a, 2.6); rim.position.set(-1.6, 0.8, -1.4); scene.add(rim);
      const cam = new THREE.PerspectiveCamera(24, 1, 0.05, 20);
      pr = { renderer, scene, cam, q: Promise.resolve() };
    }
    const fox = await game.F.composeFox(n);
    // one portrait at a time through the shared renderer
    return (pr.q = pr.q.then(() => {
      game.F.pose(fox, game.F.POSES.stand); pr.scene.add(fox); fox.updateMatrixWorld(true);
      const head = fox.userData.bones.Head.getWorldPosition(new THREE.Vector3());
      pr.cam.position.set(head.x + 0.28, head.y + 0.06, head.z + 1.55); pr.cam.lookAt(head.x, head.y - 0.04, head.z);
      pr.renderer.render(pr.scene, pr.cam); const url = pr.renderer.domElement.toDataURL('image/png');
      pr.scene.remove(fox); return url;
    }));
  })();
  portraits.set(n, p); return p;
}
/** Fills every <img data-fox="n"> under root with its portrait. */
export function fillPortraits(root) {
  root.querySelectorAll('img[data-fox]:not([src])').forEach(img => portrait(+img.dataset.fox).then(u => { img.src = u; }).catch(() => {}));
}

// ---------- the live model ----------
const atkStart = performance.now();
export function model() {
  const s = game.state, sp = game.spot, slice = SLICE[s.dir], rival = { ...CLUBS[slice.club], key: slice.club }, turf = NODES[slice.turf];
  const st = sp?.st, units = sp?.st ? sp.units : [], me = units[0];
  const crew = units.filter(u => u.team === 'crew').map(u => ({
    n: u.info.n, kind: u.info.kind, you: u.player, hp: Math.round(u.hp / u.max * 100), down: !!u.ko, mounted: u.mounted,
    label: u.player ? 'You' : pad4(u.info.n), state: u.ko ? 'Down' : u.mounted ? 'Riding' : 'On foot', weapon: u.w?.label,
  }));
  const fallback = game.crewOf().map((c, i) => ({ n: c.n, kind: c.kind, you: !i, hp: 100, down: false, mounted: true, label: i ? pad4(c.n) : 'You', state: 'Riding', weapon: '' }));
  const owners = { ...OWNER }; if (st?.taken) owners[slice.turf] = 'bf';
  const standings = Object.keys(CLUBS).map(k => ({ key: k, ...CLUBS[k], n: turfIds.filter(t => owners[t] === k).length })).sort((a, b) => b.n - a.n || (a.me ? -1 : 1));
  const cap = sp?.CAP, px = me ? (me.mounted ? st.x : me.x) : 0, pz = me ? (me.mounted ? st.z : me.z) : 0;
  const distCap = cap ? Math.max(0, Math.round(Math.hypot(cap.x - px, cap.z - pz) - cap.r)) : 0;
  const ring = u => u && !u.ko && !u.gone && !u.mounted && cap && Math.hypot(u.x - cap.x, u.z - cap.z) < cap.r;
  const left = Math.max(0, ATTACK.hold - ((performance.now() - atkStart) / 1000) % (ATTACK.hold + 8));
  const w = me?.w || { label: '', reach: 1, time: 0.6, dmg: 20 };
  const phase = !st ? 'ride' : st.taken ? 'taken' : st.fight ? 'fight' : st.s > TURF_S ? 'turf' : 'ride';
  return {
    dir: s.dir, district: DISTRICTS[slice.district], districtKey: slice.district, rival, turfKey: slice.turf, turfName: turf.name, turfWhat: turf.what,
    speed: st && me?.mounted ? Math.round(Math.abs(st.v) * 3.6) : 0, mounted: me ? me.mounted : true, hp: me ? Math.round(me.hp / me.max * 100) : 100,
    weapon: w.label, bars: game.bars(w), ctl: st ? (st.taken ? 1 : st.ctl) : 0, phase, distCap, s: st?.s ?? 0, heading: st?.th ?? 0,
    inRing: { crew: units.filter(u => u.team === 'crew' && ring(u)).length, rival: units.filter(u => u.team === 'rival' && ring(u)).length },
    rivalsLeft: units.filter(u => u.team === 'rival' && !u.gone && !u.ko).length,
    crew: crew.length ? crew : fallback, owners, standings, influence: { ...INFLUENCE, [slice.turf]: st?.taken ? Math.round(30 + 70 * (st.ctl || 1)) : Math.round(INFLUENCE[slice.turf] * (1 - (st?.ctl || 0))) },
    attack: { ...ATTACK, left, turfName: NODES[ATTACK.turf].name, clubName: CLUBS[ATTACK.club].name, color: CLUBS[ATTACK.club].color },
    junctionIn: st ? Math.round(JUNCTION.s - st.s) : 99, fox: game.state.fox, bike: game.BIKES[game.state.bike],
  };
}
export const objectiveTitle = (m) => m.phase === 'taken' ? `${m.turfName} is Bad Fox turf` : m.phase === 'fight' ? `Take ${m.turfName}` : `Ride to ${m.turfName}`;
export const objectiveSub = (m) => m.phase === 'taken' ? 'Ride on. Water Tower needs you next.' : m.phase === 'fight' ? `${m.inRing.crew} of yours vs ${m.inRing.rival} of theirs in the ring` : `${m.rival.name} hold ${m.turfWhat} · ${m.distCap} m`;

// ---------- projection: a world point to stage pixels ----------
const v = new THREE.Vector3();
export function project(x, y, z) {
  v.set(x, y, z).project(game.camera); const r = game.stage.getBoundingClientRect();
  return { x: (v.x + 1) / 2 * r.width, y: (1 - v.y) / 2 * r.height, on: v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2 };
}
/** a point on the slice road s metres along, `side` metres to the right of the centre line */
export function roadPoint(s, side = 0) {
  const w = game.world; if (!w) return null; const a = w.path.at(clamp(s, 0, w.path.L));
  return { x: a.x - a.tz * side, y: w.path.rh(s) + 0.1, z: a.z + a.tx * side, tx: a.tx, tz: a.tz };
}

// ---------- local minimap: the real world around you ----------
// style: { water, built, road, roadW, turf, me, crew, rival, scale, rotate }
export function drawMini(ctx, W, H, style = {}) {
  const sp = game.spot, w = game.world; if (!sp?.st || !w) return;
  const st = sp.st, me = sp.units[0], P = w.path, cfg = w.cfg, CAP = sp.CAP, rv = CLUBS[SLICE[game.state.dir].club].color;
  const S = style.scale ?? 0.4, rot = style.rotate !== false;
  const cx = me && !me.mounted ? me.x : st.x, cz = me && !me.mounted ? me.z : st.z;
  ctx.clearRect(0, 0, W, H); ctx.save(); ctx.translate(W / 2, H / 2 + (style.dy || 0)); if (rot) ctx.rotate(st.th); ctx.scale(S, S); ctx.translate(-cx, -cz);
  const R = Math.max(W, H) / S;
  if (style.water) { ctx.fillStyle = style.water; for (let x = cx - R; x < cx + R; x += 14) for (let z = cz - R; z < cz + R; z += 14) if (cfg.water.mask.call(cfg.water, x, z) > 0.5) ctx.fillRect(x - 7, z - 7, 14.5, 14.5); }
  if (style.built) { ctx.fillStyle = style.built; for (const f of w.town.footprints) { ctx.save(); ctx.translate(f.x, f.z); ctx.rotate(Math.atan2(f.s, f.c)); ctx.fillRect(-f.hx, -f.hz, f.hx * 2, f.hz * 2); ctx.restore(); } }
  const line = (a, b, step = 3) => { ctx.beginPath(); for (let i = Math.round(a / P.ds); i <= Math.round(b / P.ds); i += step) { if (i === Math.round(a / P.ds)) ctx.moveTo(P.X[i], P.Z[i]); else ctx.lineTo(P.X[i], P.Z[i]); } ctx.stroke(); };
  if (style.turf !== false) { ctx.strokeStyle = (st.taken ? '#F2672A' : rv) + (style.turfAlpha || '55'); ctx.lineWidth = style.turfW || 46; ctx.lineCap = 'butt'; line(TURF_S, cfg.zones.hood); }
  ctx.strokeStyle = style.road || '#f2ebdd'; ctx.lineWidth = style.roadW || 9; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; line(0, P.L);
  // the junction's side roads (staged: the slice has one road)
  if (style.branches) {
    const j = P.at(JUNCTION.s); ctx.strokeStyle = style.branchRoad || style.road || '#f2ebdd'; ctx.lineWidth = (style.roadW || 9) * 0.8;
    for (const sgn of [-1, 1]) { ctx.beginPath(); ctx.moveTo(j.x, j.z); ctx.lineTo(j.x - j.tz * sgn * 120 + j.tx * 20, j.z + j.tx * sgn * 120 + j.tz * 20); ctx.stroke(); }
  }
  if (style.route) { ctx.strokeStyle = style.route; ctx.lineWidth = (style.roadW || 9) * 0.45; ctx.setLineDash(style.routeDash || []); line(clamp(st.s, 0, P.L), st.taken ? P.L : CAP_S); ctx.setLineDash([]); }
  ctx.lineWidth = style.ringW || 4; ctx.strokeStyle = st.taken ? '#F2672A' : rv; ctx.beginPath(); ctx.arc(CAP.x, CAP.z, CAP.r, 0, Math.PI * 2); ctx.stroke();
  for (const u of sp.units) { if (u.player || u.ko || u.gone) continue; const x = u.mounted ? u.g.position.x : u.x, z = u.mounted ? u.g.position.z : u.z; ctx.fillStyle = u.team === 'rival' ? rv : (style.crew || '#F2672A'); ctx.beginPath(); ctx.arc(x, z, style.dot || 4.5, 0, Math.PI * 2); ctx.fill(); if (style.dotStroke) { ctx.lineWidth = 2 / S; ctx.strokeStyle = style.dotStroke; ctx.stroke(); } }
  // the objective: a pin on the turf's corner, upright whatever the map's rotation
  if (style.objective && !st.taken) {
    const r = 13 / S; ctx.save(); ctx.translate(CAP.x, CAP.z); if (rot) ctx.rotate(-st.th);
    ctx.fillStyle = style.objective; ctx.strokeStyle = style.pinStroke || '#fff'; ctx.lineWidth = 2.5 / S;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, -r * 1.6, r, Math.PI * 0.75, Math.PI * 2.25); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = style.pinStroke || '#fff'; ctx.beginPath(); ctx.arc(0, -r * 1.6, r * 0.38, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  ctx.restore();
  // an attack elsewhere in the county: a pulsing marker on the rim, pointing the way (county map bearing)
  if (style.alert) {
    const a = NODES[SLICE[game.state.dir].turf], b = NODES[ATTACK.turf];
    if (a !== b) {
      let dx = b.x - a.x, dz = b.y - a.y; if (rot) { const c = Math.cos(st.th), n = Math.sin(st.th); [dx, dz] = [dx * c - dz * n, dx * n + dz * c]; }
      const ang = Math.atan2(dz, dx), rr = Math.min(W, H) / 2 - 24, px = W / 2 + Math.cos(ang) * rr, py = H / 2 + Math.sin(ang) * rr, pulse = 0.5 + 0.5 * Math.sin(performance.now() / 180);
      ctx.save(); ctx.translate(px, py);
      ctx.fillStyle = style.alert; ctx.globalAlpha = 0.35 * pulse; ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.fillRect(-2, -9, 4, 11); ctx.fillRect(-2, 5, 4, 4); ctx.restore();
    }
  }
  if (style.me !== false) {
    ctx.save(); ctx.translate(W / 2, H / 2 + (style.dy || 0)); if (!rot) ctx.rotate(-st.th);
    const k = style.meSize || 1; ctx.scale(k, k); ctx.fillStyle = style.me || '#F2672A'; ctx.strokeStyle = style.meStroke || '#15120f'; ctx.lineWidth = 2 / k * 1.4; ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath(); ctx.stroke(); ctx.fill(); ctx.restore();
  }
}

// ---------- county map (SVG) ----------
// Every direction styles the same geometry through classes: .d (district), .rd (road), .t (turf, data-o = owner), .hq.
export function countySVG(m, { labels = true, here = true, objectives = true, id = 'county', view = null, fit = 'slice' } = {}) {
  const poly = p => p.map(q => q.join(',')).join(' ');
  const here0 = NODES[m.turfKey];
  const iconFor = { flag: 'M-5 6V-7h9l-2 3 2 3h-7', shield: 'M0-7 6-4v4c0 4-3 6-6 7-3-1-6-3-6-7v-4z', flagcheck: 'M-6 7V-7h11v8H-4', crate: 'M-6-5h12v10h-12zM-6-1h12', alert: 'M0-7 7 6h-14zM0-2v3' };
  return `<svg class="county" id="${id}" viewBox="${view || '0 0 1000 640'}" preserveAspectRatio="xMidYMid ${fit}" role="img" aria-label="County map: Saltmarsh Point, Millrace and Dry Wash, and who holds each turf">
    <defs><pattern id="${id}-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0v8" class="hatch"/></pattern></defs>
    <path class="sea" d="M0 0h70c-20 90 10 170-26 260s30 200-4 380H0z"/>
    <path class="river" d="M470 0c-20 80 40 140 10 220s-60 140-20 230 40 120 30 190"/>
    ${Object.entries(DISTRICTS).map(([k, d]) => `<polygon class="d d-${k}${k === m.districtKey ? ' here' : ''}" points="${poly(d.poly)}"/>`).join('')}
    ${ROADS.map(([a, b]) => `<line class="rd" x1="${NODES[a].x}" y1="${NODES[a].y}" x2="${NODES[b].x}" y2="${NODES[b].y}"/>`).join('')}
    ${labels ? Object.entries(DISTRICTS).map(([k, d]) => { const c = d.poly.reduce((s, p) => [s[0] + p[0] / d.poly.length, s[1] + p[1] / d.poly.length], [0, 0]); return `<text class="dl" x="${c[0]}" y="${k === 'salt' ? 40 : 40}" text-anchor="middle">${esc(d.name)}</text>`; }).join('') : ''}
    ${turfIds.map(t => { const n = NODES[t], o = m.owners[t], att = t === ATTACK.turf; return `<g class="t${att ? ' att' : ''}${t === m.turfKey ? ' cur' : ''}" data-o="${o}" style="--c:${CLUBS[o].color}" transform="translate(${n.x} ${n.y})">
      ${att ? '<circle class="pulse" r="30"/>' : ''}<circle class="area" r="22"/><circle class="infl" r="22" pathLength="100" stroke-dasharray="${m.influence[t]} 100" transform="rotate(-90)"/><circle class="core" r="7"/>
      ${labels ? `<text class="tl" y="38" text-anchor="middle">${esc(n.name)}</text>` : ''}</g>`; }).join('')}
    <g class="hq" transform="translate(${NODES.hq.x} ${NODES.hq.y})"><rect x="-11" y="-11" width="22" height="22" rx="4" transform="rotate(45)"/>${labels ? '<text class="tl" y="34" text-anchor="middle">Clubhouse</text>' : ''}</g>
    ${objectives ? OBJECTIVES.filter(o => o.at !== 'slice' && o.id !== 'def').map(o => { const n = NODES[o.at]; return `<g class="ob ob-${o.kind.toLowerCase()}" transform="translate(${n.x + 24} ${n.y - 26})"><circle r="12"/><path d="${iconFor[o.icon]}"/></g>`; }).join('') : ''}
    ${here ? `<g class="you" transform="translate(${here0.x + (NODES.hq.x - here0.x) * 0.22} ${here0.y + (NODES.hq.y - here0.y) * 0.22})"><circle r="16" class="halo"/><path d="M0-9 7 7 0 3-7 7z"/></g>` : ''}
  </svg>`;
}
