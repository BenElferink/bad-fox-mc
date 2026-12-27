// The chrome minimap's canvas: a dark ground so roads, turf and pins read at a glance over any daylight. It draws a
// `MinimapView` (world metres) and knows nothing of the engine. Colours are the A+B club kit.
import type { HudState } from './state';

const COLOR = {
  water: '#1f4a55', built: '#5c4838', road: '#efe2c8', branch: '#c9b896', crew: '#F2672A', dotStroke: '#141011',
  objective: '#efe2c8', alert: '#d8432f', me: '#F2672A', meStroke: '#ffffff',
};
export const MINI_SIZE = 440;

export interface MiniStyle { rival: string; mine: string; taken: boolean; forkNear: boolean; objective: boolean }

export function drawMinimap(ctx: CanvasRenderingContext2D, view: HudState['minimap'], st: MiniStyle, W = MINI_SIZE, H = MINI_SIZE, now = 0): void {
  ctx.clearRect(0, 0, W, H);
  if (!view) return;
  const S = view.scale, dy = 80, cx = view.me.x, cz = view.me.z;
  ctx.save();
  ctx.translate(W / 2, H / 2 + dy); ctx.rotate(view.heading); ctx.scale(S, S); ctx.translate(-cx, -cz);
  ctx.fillStyle = COLOR.water; for (const w of view.water) ctx.fillRect(w.x - w.s / 2, w.z - w.s / 2, w.s + 0.5, w.s + 0.5);
  ctx.fillStyle = COLOR.built;
  for (const b of view.buildings) { ctx.save(); ctx.translate(b.x, b.z); ctx.rotate(b.angle); ctx.fillRect(-b.hx, -b.hz, b.hx * 2, b.hz * 2); ctx.restore(); }
  const line = (pts: [number, number][]): void => { if (pts.length < 2) return; ctx.beginPath(); pts.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.stroke(); };
  // turf: a wide translucent band in the owner's colour
  ctx.strokeStyle = (st.taken ? st.mine : st.rival) + '99'; ctx.lineWidth = 96; ctx.lineCap = 'butt'; line(view.turfRoad);
  ctx.strokeStyle = COLOR.road; ctx.lineWidth = 26; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; line(view.road);
  if (st.forkNear) { ctx.strokeStyle = COLOR.branch; ctx.lineWidth = 21; for (const b of view.branches) line(b); }
  ctx.lineWidth = 10; ctx.strokeStyle = st.taken ? st.mine : st.rival;
  ctx.beginPath(); ctx.arc(view.ring.x, view.ring.z, view.ring.r, 0, Math.PI * 2); ctx.stroke();
  for (const u of view.units) { ctx.fillStyle = u.team === 'rival' ? st.rival : COLOR.crew; ctx.beginPath(); ctx.arc(u.x, u.z, 10, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = 2 / S; ctx.strokeStyle = COLOR.dotStroke; ctx.stroke(); }
  // the objective: a pin on the turf's corner, upright whatever the map's rotation
  if (st.objective && !st.taken) {
    const r = 13 / S; ctx.save(); ctx.translate(view.ring.x, view.ring.z); ctx.rotate(-view.heading);
    ctx.fillStyle = COLOR.objective; ctx.strokeStyle = COLOR.dotStroke; ctx.lineWidth = 2.5 / S;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, -r * 1.6, r, Math.PI * 0.75, Math.PI * 2.25); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = COLOR.dotStroke; ctx.beginPath(); ctx.arc(0, -r * 1.6, r * 0.38, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  ctx.restore();
  // an attack elsewhere in the county: a pulsing marker on the rim, pointing the way
  if (view.alertBearing !== undefined) {
    const rr = Math.min(W, H) / 2 - 24, px = W / 2 + Math.cos(view.alertBearing) * rr, py = H / 2 + Math.sin(view.alertBearing) * rr, pulse = 0.5 + 0.5 * Math.sin(now / 180);
    ctx.save(); ctx.translate(px, py);
    ctx.fillStyle = COLOR.alert; ctx.globalAlpha = 0.35 * pulse; ctx.beginPath(); ctx.arc(0, 0, 26, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.fillRect(-2, -9, 4, 11); ctx.fillRect(-2, 5, 4, 4); ctx.restore();
  }
  // you: a big arrow, always at the same spot, pointing up
  ctx.save(); ctx.translate(W / 2, H / 2 + dy); const k = 2.4; ctx.scale(k, k);
  ctx.fillStyle = COLOR.me; ctx.strokeStyle = COLOR.meStroke; ctx.lineWidth = (2 / k) * 1.4;
  ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath(); ctx.stroke(); ctx.fill(); ctx.restore();
}
