// Greybox HUD on a 2D canvas over the 3D view: where you are, junction choices, minimap, the clubs' war chests, your turf,
// counter-attack alerts, objectives and the full county map. A placeholder for the real HUD (#18), not its design.
import { fmt, PLAYER } from './sim.js';
import { dist } from './graph.js';

const F = { big: '34px Anton, Impact, sans-serif', mid: '22px Anton, Impact, sans-serif', b: '700 15px Barlow, sans-serif', r: '600 14px Barlow, sans-serif', s: '600 12.5px Barlow, sans-serif' };
const INK = '#f2ebdd', MUTE = '#c9bfae', GLASS = 'rgba(18,16,14,.74)';
const ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'];

export function createHud(canvas, G, sim) {
  const ctx = canvas.getContext('2d'), C = G.county, R = G.rules;
  let W = 0, H = 0, dpr = 1;
  const resize = () => { dpr = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; canvas.width = W * dpr; canvas.height = H * dpr; };
  addEventListener('resize', resize); resize();

  const panel = (x, y, w, h, r = 12) => { ctx.fillStyle = GLASS; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); ctx.strokeStyle = 'rgba(242,235,221,.14)'; ctx.lineWidth = 1; ctx.stroke(); };
  const text = (s, x, y, font, color = INK, align = 'left') => { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(s, x, y); };
  const bar = (x, y, w, h, v, color, back = 'rgba(242,235,221,.15)') => { ctx.fillStyle = back; ctx.fillRect(x, y, w, h); ctx.fillStyle = color; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, v)), h); };
  // text cut to a width with an ellipsis, so long road and turf names never run into the next card
  const fit = (s, w, font) => { ctx.font = font; if (ctx.measureText(s).width <= w) return s; while (s.length > 1 && ctx.measureText(s + '…').width > w) s = s.slice(0, -1); return s.trimEnd() + '…'; };
  const ownerColor = id => (id ? sim.color(id) : '#9a948a');

  // ---- county drawing, shared by the minimap and the full map -----------------------------------------------------------
  function drawCounty(v, { labels = false, full = false, P, route } = {}) {
    const X = x => v.ox + (x - v.cx) * v.k, Z = z => v.oy + (z - v.cz) * v.k;
    const path = pts => { ctx.beginPath(); pts.forEach(([x, z], i) => ctx[i ? 'lineTo' : 'moveTo'](X(x), Z(z))); };
    for (const d of C.districts) { path(d.polygon); ctx.closePath(); ctx.fillStyle = d.ground; ctx.globalAlpha = 0.55; ctx.fill(); ctx.globalAlpha = 1; }
    if (!full) { // past the county line: dimmed land, so riding the edge never shows a void
      const B = C.bounds; ctx.save(); ctx.beginPath(); ctx.rect(v.ox - 2000, v.oy - 2000, 4000, 4000); ctx.rect(X(B.minX), Z(B.minZ), (B.maxX - B.minX) * v.k, (B.maxZ - B.minZ) * v.k);
      ctx.fillStyle = 'rgba(90,76,62,.55)'; ctx.fill('evenodd'); ctx.restore();
      ctx.strokeStyle = 'rgba(242,235,221,.45)'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.strokeRect(X(B.minX), Z(B.minZ), (B.maxX - B.minX) * v.k, (B.maxZ - B.minZ) * v.k); ctx.setLineDash([]);
    }
    for (const w of C.water) {
      if (w.polygon) { path(w.polygon); ctx.closePath(); ctx.fillStyle = w.kind === 'marsh' ? '#6f7a52' : '#2c5870'; ctx.fill(); }
      else { path(w.line); ctx.strokeStyle = w.kind === 'wash' ? 'rgba(235,205,160,.55)' : '#2c5870'; ctx.lineWidth = Math.max(2, w.width * v.k); ctx.lineCap = 'round'; ctx.stroke(); }
    }
    const wk = { highway: 1.6, main: 1.25, street: 1, back: 1, dirt: 0.8, rail: 0.7 };
    for (const e of G.edges) {
      path(e.pts); ctx.lineCap = ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(full ? 2.5 : 2, e.cls.width * v.k * 1.1) * wk[e.class];
      ctx.strokeStyle = e.class === 'highway' ? '#f4e2b8' : e.class === 'dirt' ? '#a88c64' : e.class === 'rail' ? '#6b5a4c' : '#e2dccd';
      ctx.setLineDash(e.class === 'rail' ? [3, 3] : e.class === 'dirt' ? [6, 4] : []);
      if (sim.S.blocked.has(e.id)) ctx.strokeStyle = '#d0453a';
      ctx.stroke(); ctx.setLineDash([]);
    }
    if (route?.length) { path(route); ctx.strokeStyle = '#f2672a'; ctx.lineWidth = full ? 5 : 4; ctx.stroke(); }
    if (full) for (const n of G.nodes.values()) if (n.edges.length >= 3) { ctx.fillStyle = '#f4efe2'; ctx.beginPath(); ctx.arc(X(n.x), Z(n.z), 3, 0, 7); ctx.fill(); }
    // turfs
    for (const t of sim.S.turf.values()) {
      const x = X(t.x), y = Z(t.z), r = Math.max(full ? 9 : 6, t.radius * v.k);
      ctx.fillStyle = ownerColor(t.owner); ctx.globalAlpha = 0.35; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = ownerColor(t.owner); ctx.lineWidth = full ? 3.5 : 2.5; ctx.beginPath(); ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * t.hold) / 100); ctx.stroke();
      if (t.owner === PLAYER && !sim.S.linked.get(t.id)) { ctx.strokeStyle = '#f4efe2'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x, y, r + 4, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
      if (t.stationed) { ctx.fillStyle = '#f4efe2'; ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fill(); }
      if (labels) { text(t.name, x, y - r - 6, F.s, INK, 'center'); }
    }
    for (const c of C.clubs) if (c.home) { const n = G.nodes.get(c.home), x = X(n.x), y = Z(n.z), s = full ? 8 : 5; ctx.fillStyle = c.color; ctx.fillRect(x - s, y - s, s * 2, s * 2); ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.strokeRect(x - s, y - s, s * 2, s * 2); if (labels) text(c.player ? 'Clubhouse' : n.name, x, y + s + 14, F.s, MUTE, 'center'); }
    // objectives
    if (full || v.k > 0.08) for (const o of sim.S.objectives) {
      if (!(o.state === 'ready' || o.state === 'live')) continue;
      const g = { ambush: '!', roadblock: '✕', sprint: '⚑', delivery: '▣', stranded: '?', stash: '$', bounty: '☠' }[o.type];
      const x = X(o.x), y = Z(o.z); ctx.fillStyle = { ambush: '#a8322a', roadblock: '#a8322a', sprint: '#2a6aa8', delivery: '#2a8a5a', stranded: '#b8862a', stash: '#6a5aa8', bounty: '#3a3430' }[o.type];
      ctx.beginPath(); ctx.arc(x, y, full ? 8 : 6, 0, 7); ctx.fill(); text(g, x, y + (full ? 4.5 : 3.5), full ? F.s : '700 10px Barlow', INK, 'center');
    }
    // squads
    for (const q of sim.S.squads) {
      const x = X(q.x), y = Z(q.z), t = sim.S.turf.get(q.target);
      if (full && q.state !== 'siege') { ctx.strokeStyle = sim.color(q.club); ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(X(t.x), Z(t.z)); ctx.stroke(); ctx.setLineDash([]); }
      ctx.fillStyle = sim.color(q.club); ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, y - 7); ctx.lineTo(x + 6, y + 5); ctx.lineTo(x - 6, y + 5); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    if (P) { const x = X(P.x), y = Z(P.z); ctx.save(); ctx.translate(x, y); ctx.rotate(Math.PI - P.yaw); ctx.fillStyle = '#f2672a'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(7, 7); ctx.lineTo(0, 3); ctx.lineTo(-7, 7); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); }
    if (labels) for (const d of C.districts) { const c = d.polygon.reduce((a, [x, z]) => [a[0] + x / d.polygon.length, a[1] + z / d.polygon.length], [0, 0]); const at = { saltmarsh: [-1900, -1500], millrace: [600, -1750], drywash: [1500, 1650] }[d.id] || c; text(d.name.toUpperCase(), X(at[0]), Z(at[1]), F.mid, 'rgba(242,235,221,.9)', 'center'); }
  }

  // ---- junction chooser ------------------------------------------------------------------------------------------------
  // Desktop: one row of three-line cards between the minimap and the crew panel. Phone: a two-column grid of two-line
  // cards that sits above the touch pads. Returns the top of what it drew, so the prompt can sit above it.
  function junction(P, narrow, bottom) {
    const n = P.ahead; if (!n || P.aheadDist > 150) return bottom;
    const node = G.nodes.get(n);
    if (node.edges.length < 3 || P.speed < 2) return bottom;
    const exits = node.edges.map(l => {
      const [dx, dz] = G.exitDir(n, l), rel = Math.atan2(dz * P.hx - dx * P.hz, dx * P.hx + dz * P.hz); // + = right of heading
      const far = G.nodes.get(l.other), t = G.turfByNode.get(far.id), back = l.edge === P.road;
      return { l, rel, far, t, back };
    }).sort((a, b) => a.rel - b.rel);
    const cols = narrow ? 2 : exits.length, rows = Math.ceil(exits.length / cols), ch = narrow ? 50 : 74, gap = narrow ? 6 : 8;
    const cw = narrow ? (W - 24 - gap) / 2 : Math.min(210, (W - 520) / cols - gap);
    const y0 = bottom - rows * (ch + gap) + gap, x0 = W / 2 - (cols * (cw + gap) - gap) / 2;
    text(fit(`${node.name} · ${Math.round(P.aheadDist)} m`, W - 24, F.b), W / 2, y0 - 10, F.b, INK, 'center');
    exits.forEach((e, i) => {
      const x = x0 + (i % cols) * (cw + gap), y = y0 + Math.floor(i / cols) * (ch + gap), pick = P.nextEdge === e.l.edge;
      panel(x, y, cw, ch, 10);
      if (pick) { ctx.strokeStyle = '#f2672a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(x, y, cw, ch, 10); ctx.stroke(); }
      const a = e.back ? 4 : ((Math.round(((e.rel * 180) / Math.PI) / 45) % 8) + 8) % 8;
      const turf = e.t ? sim.S.turf.get(e.t.id) : null, km = `${(e.l.edge.length / 1000).toFixed(1)} km`, tx = x + (narrow ? 34 : 42), tw = cw - (tx - x) - 8;
      text(ARROWS[a], x + (narrow ? 17 : 22), y + (narrow ? 33 : 34), `700 ${narrow ? 24 : 30}px Barlow, sans-serif`, pick ? '#f2672a' : INK, 'center');
      text(fit(e.back ? 'Turn back' : e.l.edge.name, tw, F.b), tx, y + (narrow ? 21 : 24), F.b, INK);
      if (narrow) {
        let lx = tx;
        if (turf) { ctx.fillStyle = ownerColor(turf.owner); ctx.beginPath(); ctx.arc(lx + 4, y + 35, 4, 0, 7); ctx.fill(); lx += 12; }
        text(fit(`${e.far.name} · ${km}`, tw - (lx - tx), F.s), lx, y + 39, F.s, MUTE);
        return;
      }
      text(fit(`to ${e.far.name}`, tw, F.s), tx, y + 43, F.s, MUTE);
      if (turf) { ctx.fillStyle = ownerColor(turf.owner); ctx.beginPath(); ctx.arc(tx + 6, y + 59, 5, 0, 7); ctx.fill(); text(fit(`${turf.owner === PLAYER ? 'yours' : turf.owner ? sim.clubName(turf.owner).split(' ').pop() : 'neutral'} · ${km}`, tw - 16, F.s), tx + 16, y + 63, F.s, MUTE); }
      else text(fit(`${km} · ${e.l.edge.cls.label.toLowerCase()}`, tw, F.s), tx, y + 63, F.s, MUTE);
    });
    return y0 - 30;
  }

  function draw(P, { mapOpen, route, auto, pressure, fps }) {
    const S = sim.S;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    if (mapOpen) { drawFullMap(P, route); return; }
    const narrow = W < 700;
    // where you are
    panel(12, 12, narrow ? 200 : 260, 94);
    const d = G.districtAt(P.x, P.z);
    text(dist(P.x, P.z, G.nodes.get('forks').x, G.nodes.get('forks').z) < 180 || !d ? 'Three Forks' : d.name, 24, 46, F.big, INK);
    text(P.road && P.roadD < P.road.cls.width ? `${P.road.name} · ${P.road.cls.label}` : 'Off road', 24, 68, F.r, MUTE);
    text(`${Math.round(P.speed * 3.6)} km/h`, 24, 94, F.mid, INK);
    text(`${Math.round(S.points).toLocaleString()} pts`, narrow ? 200 : 248, 94, F.b, '#f2b48a', 'right');
    // clubs and their war chests
    if (!narrow) {
      const x = W - 262, y = 60; panel(x, y, 250, 30 + C.clubs.length * 30);
      text('Clubs · turf · war chest', x + 12, y + 22, F.s, MUTE);
      C.clubs.forEach((c, i) => {
        const cl = sim.S.clubs.get(c.id), n = [...S.turf.values()].filter(t => t.owner === c.id).length, yy = y + 44 + i * 30;
        ctx.fillStyle = c.color; ctx.fillRect(x + 12, yy - 10, 10, 10);
        text(c.name, x + 30, yy, F.r, INK); text(String(n), x + 168, yy, F.b, INK, 'right');
        if (!c.player) { const shaken = cl.shakenUntil > S.t; bar(x + 176, yy - 8, 62, 6, cl.warChest / R.counterAttack.threshold, shaken ? '#777' : c.color); if (shaken) text('shaken', x + 207, yy + 10, F.s, MUTE, 'center'); }
      });
    }
    // your turf
    const mine = [...S.turf.values()].filter(t => t.owner === PLAYER);
    if (mine.length && !narrow) {
      const x = W - 262, y = 100 + C.clubs.length * 30, rows = Math.min(mine.length, 9); panel(x, y, 250, 30 + rows * 34);
      text(`Your turf · ${mine.length}`, x + 12, y + 22, F.s, MUTE);
      mine.slice(0, rows).forEach((t, i) => {
        const yy = y + 44 + i * 34, att = S.squads.find(q => q.target === t.id);
        text(t.name, x + 12, yy, F.r, INK);
        bar(x + 12, yy + 6, 160, 5, t.hold / 100, att ? '#ff5544' : '#f2672a');
        text(att ? (att.state === 'siege' ? 'hit!' : fmt(att.eta)) : S.linked.get(t.id) ? 'linked' : 'cut off', x + 238, yy, F.s, att ? '#ff7a6a' : S.linked.get(t.id) ? MUTE : '#f0b060', 'right');
        if (t.stationed) text('guard', x + 238, yy + 13, F.s, INK, 'right');
      });
    }
    // alert, objective and feed stack down the left; on a phone they start below the minimap
    let ty = narrow ? 152 : 12;
    if (S.alert) {
      const { q, t } = S.alert, c = sim.color(q.club), w = Math.min(520, W - 24), x = W / 2 - w / 2, y = ty; ty += 60;
      ctx.fillStyle = c; ctx.globalAlpha = 0.92; ctx.beginPath(); ctx.roundRect(x, y, w, 54, 12); ctx.fill(); ctx.globalAlpha = 1;
      text(fit(`${sim.clubName(q.club).toUpperCase()} → ${t.name.toUpperCase()}`, w - 32, F.mid), x + 16, y + 24, F.mid, '#111');
      text(fit(q.state === 'siege' ? `Under attack · hold ${Math.round(t.hold)}` : q.state === 'muster' ? `Gathering · arriving in ${fmt(q.eta)}` : `Riding in · ${fmt(q.eta)} · ${Math.round(dist(P.x, P.z, t.x, t.z))} m from you`, w - 32, F.b), x + 16, y + 45, F.b, '#111');
    }
    // active objective
    if (S.active) {
      const A = S.active, w = 300, x = W / 2 - w / 2, y = ty; ty += 56; panel(x, y, w, 50);
      text(A.label, x + 14, y + 22, F.b, INK);
      text(A.kind === 'sprint' ? `Checkpoint ${A.next}/${A.ob.route.length - 1} · ${A.target.name}` : `To ${A.dest.name}`, x + 14, y + 40, F.s, MUTE);
      text(fmt(A.left), x + w - 14, y + 32, F.mid, A.left < 10 ? '#ff7a6a' : INK, 'right');
    }
    // feed
    let fy = narrow ? ty + 16 : 130;
    for (const f of S.feed) { const age = S.t - f.t; if (age > 14) continue; ctx.globalAlpha = Math.min(1, (14 - age) / 3); ctx.font = f.big ? F.b : F.r; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(14,12,10,.85)'; ctx.lineJoin = 'round'; ctx.strokeText(f.text, 16, fy); text(f.text, 16, fy, ctx.font, f.color); ctx.globalAlpha = 1; fy += 20; }
    // minimap
    // phone: top right, clear of the touch pads and the junction grid; desktop: bottom left
    const mr = narrow ? 56 : 108, mx = narrow ? W - 12 - mr : 16 + mr, my = narrow ? 12 + mr : H - 16 - mr;
    ctx.save(); ctx.beginPath(); ctx.arc(mx, my, mr, 0, 7); ctx.fillStyle = '#2a2622'; ctx.fill(); ctx.clip();
    drawCounty({ cx: P.x, cz: P.z, ox: mx, oy: my, k: mr / 650 }, { P, route });
    ctx.restore(); ctx.strokeStyle = 'rgba(242,235,221,.4)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(mx, my, mr, 0, 7); ctx.stroke();
    text('N', mx, my - mr + 14, F.s, INK, 'center');
    // crew and prompt
    if (!narrow) {
      const x = W - 262, y = H - 70; panel(x, y, 250, 58);
      text(`Crew · ${S.humans === 1 ? 'solo' : S.humans + ' riders'}`, x + 12, y + 20, F.s, MUTE);
      for (let i = 0; i < S.crew.seats; i++) { const kind = i === 0 ? 'you' : i <= S.crew.riding ? 'ride' : i <= S.crew.riding + S.crew.stationed ? 'guard' : 'empty'; ctx.fillStyle = { you: '#f2672a', ride: INK, guard: '#8a8378', empty: 'rgba(242,235,221,.15)' }[kind]; ctx.beginPath(); ctx.arc(x + 22 + i * 26, y + 38, 9, 0, 7); ctx.fill(); }
      text(`power ${sim.crewPower().toFixed(2)}${S.crew.stationed ? ` · ${S.crew.stationed} guarding` : ''}`, x + 238, y + 43, F.s, MUTE, 'right');
    }
    const zone = S.zone && S.turf.get(S.zone);
    let prompt = S.prompt;
    if (!prompt && zone) prompt = zone.owner === PLAYER ? `${zone.name} · yours · hold ${Math.round(zone.hold)}${zone.stationed ? ' · guarded' : ' · C: leave a guard'}` : P.speed > R.hold.captureMaxSpeed ? `${zone.name} · ${zone.owner ? sim.clubName(zone.owner) : 'neutral'} · slow down to take it` : `Taking ${zone.name} · ${zone.owner ? Math.round(zone.hold) : Math.round((zone.neutral / R.hold.neutralCaptureSec) * 100) + '%'}`;
    // bottom stack, from the bottom up: status line, junction choices, prompt. On a phone it all sits above the touch pads.
    const status = narrow ? H - 92 : H - 14;
    if (auto) text(fit(`AUTOPILOT${auto.goal ? ' · ' + auto.goal : ''}`, W - 24, F.b), W / 2, status, F.b, '#f2b48a', 'center');
    const top = junction(P, narrow, status - (auto ? 26 : 8));
    if (prompt) { const pw = Math.min(W - 24, (ctx.font = F.b, ctx.measureText(prompt).width + 28)), py = top === status - (auto ? 26 : 8) ? top - 32 : top - 8; panel(W / 2 - pw / 2, py - 24, pw, 32, 16); text(fit(prompt, pw - 24, F.b), W / 2, py - 3, F.b, INK, 'center'); }
    const meta = [pressure > 1 ? `Rival pressure ×${pressure}` : '', fps ? `${fps} fps` : ''].filter(Boolean).join(' · ');
    if (narrow && meta) { ctx.font = F.s; ctx.textAlign = 'right'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(14,12,10,.85)'; ctx.lineJoin = 'round'; ctx.strokeText(meta, W - 12, 12 + 2 * mr + 18); text(meta, W - 12, 12 + 2 * mr + 18, F.s, '#f0b060', 'right'); }
    if (!narrow) {
      if (pressure > 1) text(`Rival pressure ×${pressure}`, 16, H - 8, F.s, '#f0b060');
      if (fps) text(`${fps} fps`, W - 12, H - 8, F.s, MUTE, 'right');
    }
  }

  let mapView = null;
  function drawFullMap(P, route) {
    ctx.fillStyle = '#1c1915'; ctx.fillRect(0, 0, W, H);
    const B = C.bounds, k = Math.min((W - 40) / (B.maxX - B.minX), (H - 120) / (B.maxZ - B.minZ));
    mapView = { cx: (B.minX + B.maxX) / 2, cz: (B.minZ + B.maxZ) / 2, ox: W / 2, oy: H / 2 + 30, k };
    drawCounty(mapView, { labels: W > 700, full: true, P, route });
    text(`${C.name}`, 20, 46, F.big, INK);
    text('Click a turf or junction to set a route · M to close', 20, 70, F.r, MUTE);
  }
  function pickOnMap(sx, sy) {
    if (!mapView) return null;
    const x = mapView.cx + (sx - mapView.ox) / mapView.k, z = mapView.cz + (sy - mapView.oy) / mapView.k;
    let best = null; for (const n of G.nodes.values()) { const d = dist(x, z, n.x, n.z); if (d < 30 / mapView.k && (!best || d < best.d)) best = { id: n.id, d }; }
    return best?.id || null;
  }
  return { draw, pickOnMap, drawCounty, ctx };
}
