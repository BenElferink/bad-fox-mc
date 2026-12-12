// The rider: arcade bike physics, where the bike is on the road network, routing, and the autopilot bot that plays the
// holding rules. No DOM or three.js, so tools/simulate.mjs can run it headless.
import { dist } from './graph.js';
import { PLAYER } from './sim.js';

export function createRider(G, sim, start, { isWater = () => false, collide = () => false } = {}) {
  const rules = G.rules;
  const P = { x: start.x, z: start.z, yaw: start.yaw, speed: 0, lean: 0, hx: 0, hz: 1, road: null, roadD: 0, ahead: null, aheadDist: 1e9, nextEdge: null };

  function locate() {
    const n = G.nearestRoad(P.x, P.z, 160);
    P.hx = Math.sin(P.yaw); P.hz = Math.cos(P.yaw);
    if (!n) { P.road = null; P.roadD = 1e9; P.ahead = null; return; }
    P.road = n.edge; P.roadD = n.d; P.seg = n.i;
    const fwd = n.tx * P.hx + n.tz * P.hz >= 0;
    P.ahead = fwd ? n.edge.to : n.edge.from; P.aheadDist = fwd ? n.edge.length - n.s : n.s;
  }

  // ride physics: top speed by surface, grip-limited turning, water and solid blocks stop you
  function step(dt, { throttle = 0, brake = 0, steer = 0 }) {
    const onRoad = P.road && P.roadD < P.road.cls.width / 2 + 1.5, top = onRoad ? P.road.cls.topSpeed : rules.roadClasses.offroad.topSpeed;
    if (throttle && P.speed >= 0) P.speed += (P.speed < top ? 3 + 9 * Math.sqrt(Math.max(0, 1 - P.speed / top)) : -4) * dt;
    else if (brake) P.speed = P.speed > 0.5 ? P.speed - 22 * dt : Math.max(-5, P.speed - 4 * dt);
    else P.speed -= Math.sign(P.speed) * Math.min(Math.abs(P.speed), (1 + 0.0025 * P.speed * P.speed) * dt);
    if (P.speed > top && !throttle) P.speed -= 5 * dt;
    const rate = Math.min(1.7, 7.5 / Math.max(Math.abs(P.speed), 1)) * Math.min(1, Math.abs(P.speed) / 3) * Math.sign(P.speed || 1);
    P.yaw += steer * rate * dt;
    const ox = P.x, oz = P.z;
    P.x += Math.sin(P.yaw) * P.speed * dt; P.z += Math.cos(P.yaw) * P.speed * dt;
    if (isWater(P.x, P.z) && !(G.nearestRoad(P.x, P.z, 20)?.d < 8)) { P.x = ox; P.z = oz; P.speed *= 0.3; }
    if (collide(P, 1)) P.speed *= 1 - Math.min(1, 4 * dt);
    const B = G.county.bounds; P.x = Math.max(B.minX + 5, Math.min(B.maxX - 5, P.x)); P.z = Math.max(B.minZ + 5, Math.min(B.maxZ - 5, P.z));
    P.lean += (-steer * Math.min(1, Math.abs(P.speed) / 14) * 0.45 - P.lean) * Math.min(1, dt * 6);
    locate();
  }

  // a plan: finish the road you're on to the node ahead, then the quickest route (roadblocks cost a detour's worth)
  const cost = e => (sim.S.blocked.has(e.id) ? e.length + 3000 : e.length / (e.cls.topSpeed * 0.85));
  function planTo(target) {
    if (!P.ahead) return null;
    const r = G.route(P.ahead, target, cost); if (!r) return null;
    const e = P.road, pts = [[P.x, P.z]];
    if (P.ahead === e.to) for (let i = P.seg + 1; i < e.pts.length; i++) pts.push(e.pts[i]); else for (let i = P.seg; i >= 0; i--) pts.push(e.pts[i]);
    pts.push(...G.routePoints(r).slice(1));
    return { target, pts, steps: r.steps, i: 0 };
  }
  const nextEdgeOf = plan => { const k = plan?.steps.findIndex(x => x.from === P.ahead); return plan && k >= 0 ? plan.steps[k].edge : null; };

  // ---- the bot ----------------------------------------------------------------------------------------------------------
  function think() {
    const S = sim.S, here = S.zone && S.turf.get(S.zone);
    const rideSec = node => { const r = P.ahead && G.route(P.ahead, node, cost); return r ? r.cost + P.aheadDist / 25 : 1e9; };
    if (S.alert) { // defend, if we can get there before it falls
      const { q, t } = S.alert, need = rideSec(t.node), left = q.eta + t.hold / (rules.counterAttack.siegeDrainPerSec * 1.2);
      if (need < left + 10 || (here && here.id === t.id)) return { node: t.node, goal: `defend ${t.name}`, turf: t.id, mode: 'defend' };
    }
    if (here && here.owner !== PLAYER && P.speed < 14) return { node: here.node, goal: `take ${here.name}`, turf: here.id, mode: 'take' };
    if (here && here.owner === PLAYER && here.hold < 75 && S.t - here.capturedAt < 40) return { node: here.node, goal: `hold ${here.name}`, turf: here.id, mode: 'hold' };
    const mine = new Set(['forks', ...[...S.turf.values()].filter(t => t.owner === PLAYER).map(t => t.node)]);
    let best = null; // next: a turf linked to what we hold, quickest to reach
    for (const t of S.turf.values()) {
      if (t.owner === PLAYER || S.squads.some(q => q.target === t.id && q.state === 'siege')) continue;
      const linked = [...G.links.get(t.node)].some(n => mine.has(n));
      const c = rideSec(t.node) + (linked ? 0 : 90) - t.value * 6 - (t.owner ? 0 : 20);
      if (!best || c < best.c) best = { c, t };
    }
    return best ? { node: best.t.node, goal: `ride to ${best.t.name}`, turf: best.t.id, mode: 'go' } : null;
  }

  function follow(plan) {
    let bestD = 1e9;
    for (let k = plan.i; k < Math.min(plan.pts.length, plan.i + 60); k++) { const d = dist(P.x, P.z, ...plan.pts[k]); if (d < bestD) { bestD = d; plan.i = k; } }
    const look = 8 + Math.abs(P.speed) * 0.55; let j = plan.i, acc = 0;
    while (j < plan.pts.length - 1 && acc < look) { acc += dist(...plan.pts[j], ...plan.pts[j + 1]); j++; }
    const [tx, tz] = plan.pts[j]; let da = Math.atan2(tx - P.x, tz - P.z) - P.yaw; da = Math.atan2(Math.sin(da), Math.cos(da));
    let k = plan.i, a = 0, turn = 0, prev = null; // tightest bend in the braking distance ahead
    while (k < plan.pts.length - 2 && a < 30 + P.speed * 2.2) {
      const [x0, z0] = plan.pts[k], [x1, z1] = plan.pts[k + 1], h = Math.atan2(x1 - x0, z1 - z0);
      if (prev != null) { let d = h - prev; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) > 0.02) turn = Math.max(turn, Math.abs(d) / Math.max(4, dist(x0, z0, x1, z1))); }
      prev = h; a += dist(x0, z0, x1, z1); k++;
    }
    const top = P.road && P.roadD < P.road.cls.width ? P.road.cls.topSpeed : rules.roadClasses.offroad.topSpeed;
    return { steer: Math.max(-1, Math.min(1, da * 2.4)), vmax: Math.min(top * 0.92, turn > 0 ? Math.sqrt(6.5 / turn) : 99), end: plan.pts.length - 1 - plan.i < 3, off: bestD };
  }

  const bot = { goal: '', g: null, plan: null, t: 0, replan: 0 };
  function botInput(dt) {
    bot.t -= dt;
    if (bot.t <= 0) {
      bot.t = 0.5; const g = think(); bot.g = g; bot.goal = g?.goal || '';
      if (g && (!bot.plan || bot.plan.target !== g.node || --bot.replan <= 0 || bot.off > 25)) { bot.plan = planTo(g.node); bot.replan = 6; }
    }
    if (!bot.plan) return { throttle: 0, brake: 1, steer: 0 };
    const S = sim.S, g = bot.g, here = S.zone && S.turf.get(S.zone), s = follow(bot.plan); bot.off = s.off;
    const sieged = here && S.squads.some(q => q.target === here.id && q.state === 'siege');
    let vt = s.vmax;
    if (g && here && here.id === g.turf && (g.mode === 'take' || g.mode === 'hold' || (g.mode === 'defend' && sieged))) vt = 0;
    if (g && g.mode === 'defend' && here && here.id === g.turf && !sieged) vt = Math.min(vt, 4);
    // leave a guard on valuable turf once it's fortified, keeping at least one fox riding along
    if (g && g.mode === 'hold' && here && here.id === g.turf && here.hold >= 74 && here.value >= 2 && !here.stationed && S.crew.riding >= 2) sim.station(P);
    if (/roadblock|stranded/i.test(S.prompt)) vt = 0;
    if (s.end) vt = Math.min(vt, 3);
    P.nextEdge = nextEdgeOf(bot.plan);
    return { throttle: P.speed < vt - 0.5 ? 1 : 0, brake: P.speed > vt + 1.5 ? 1 : 0, steer: s.steer, route: bot.plan.pts.slice(bot.plan.i) };
  }

  locate();
  return { P, step, locate, planTo, nextEdgeOf, botInput, bot };
}
