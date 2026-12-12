// The holding rules, running live: turf hold, capture, decay, supply links, rival war chests, counter-attack squads that
// ride the roads, interception, stationed crew, stronghold raids, and the objectives along the roads.
// Every number comes from data/county/rules.json; docs/game/county.md explains them.
import { dist } from './graph.js';

export const PLAYER = 'badfox';

export function createSim(G, { humans = 1 } = {}) {
  const R = G.rules, C = G.county;
  const clubs = new Map(C.clubs.map(c => [c.id, { ...c, warChest: 0, shakenUntil: 0, grudge: new Map(), raid: 0 }]));
  const turf = new Map(G.turfs.map(t => [t.id, { ...t, owner: C.districts.find(d => d.id === t.district).club, hold: 70 + (t.value * 10), grace: 0, stationed: false, neutral: 0, repel: 0, capturedAt: -1 }]));
  const S = {
    t: 0, pressure: 1, points: 0, humans, crew: { riding: 3, stationed: 0, prospects: 0, seats: R.crew.seats },
    turf, clubs, squads: [], feed: [], alert: null, objectives: [], active: null, linked: new Map(), zone: null, prompt: '', blocked: new Set(),
  };
  let sqId = 0;
  const say = (text, color = '#f2ebdd', big = false) => { S.feed.unshift({ t: S.t, text, color, big }); S.feed.length = Math.min(S.feed.length, 8); };
  const clubName = id => clubs.get(id)?.name || 'Nobody';
  const color = id => clubs.get(id)?.color || '#9a948a';
  const homeNode = id => clubs.get(id)?.home;

  // supply links: a turf is linked when a chain of its owner's turfs, each within link distance, reaches the owner's home
  function computeLinks() {
    S.linked.clear();
    for (const c of clubs.values()) {
      if (!c.home) continue;
      const seen = new Set([c.home]), q = [c.home];
      while (q.length) for (const n of G.links.get(q.pop()) || []) {
        if (seen.has(n)) continue; const t = G.turfByNode.get(n);
        if (t && turf.get(t.id).owner === c.id) { seen.add(n); q.push(n); S.linked.set(t.id, true); }
      }
    }
  }

  const crewPower = () => R.crew.power.leader + S.crew.riding * R.crew.power.npcFox + (S.humans - 1) * R.crew.power.human;
  const playerTurfs = () => [...turf.values()].filter(t => t.owner === PLAYER);

  function capture(t, by) {
    const prev = t.owner;
    t.owner = by; t.hold = R.hold.onCapture; t.grace = R.hold.graceSec; t.repel = 0; t.neutral = 0; t.capturedAt = S.t;
    if (prev && prev !== by && clubs.has(prev)) clubs.get(prev).grudge.set(t.id, S.t + R.counterAttack.grudgeMin * 60);
    if (prev === PLAYER && t.stationed) { t.stationed = false; S.crew.stationed--; S.crew.riding = Math.min(S.crew.riding + 1, S.crew.seats - 1); say('Your guard rode home from ' + t.name, '#c9bfae'); }
    for (const q of S.squads) if (q.target === t.id && q.club === by) q.done = true;
    if (by === PLAYER) { S.points += R.scoring.capture; say(prev ? `Took ${t.name} from ${clubName(prev)}` : `Took neutral ${t.name}`, color(PLAYER), true); }
    else if (prev === PLAYER) say(`${clubName(by)} took ${t.name}`, color(by), true);
    else say(prev ? `${clubName(by)} took ${t.name} from ${clubName(prev)}` : `${clubName(by)} took neutral ${t.name}`, '#a39a8c');
    checkDistricts();
  }

  function checkDistricts() {
    for (const d of C.districts) {
      const mine = G.turfs.filter(t => t.district === d.id && turf.get(t.id).owner === PLAYER).length, all = G.turfs.filter(t => t.district === d.id).length;
      if (mine === all && !d._held) { d._held = true; say(`${d.name} is yours: district bonus ×${R.district.controlBonus}`, color(PLAYER), true); }
      if (mine < all) d._held = false;
    }
  }

  // --- counter-attacks -------------------------------------------------------------------------------------------
  function launch(c) {
    const W = R.counterAttack.weights, style = R.styles[c.style] || {}, sources = c.roaming ? c.spawns : [c.home, ...[...turf.values()].filter(t => t.owner === c.id).map(t => t.node)];
    const onPlayer = S.squads.filter(q => !q.done && turf.get(q.target).owner === PLAYER).length;
    const maxP = S.humans <= 1 ? R.counterAttack.maxActiveOnPlayer.solo : S.humans < 4 ? R.counterAttack.maxActiveOnPlayer.crew2 : R.counterAttack.maxActiveOnPlayer.crew4;
    let best = null;
    for (const t of turf.values()) {
      if (t.owner === c.id || t.grace > 0 || S.squads.some(q => !q.done && q.target === t.id)) continue;
      if (t.owner === PLAYER && onPlayer >= maxP) continue;
      if (!c.roaming && t.district !== c.district && !(c.grudge.get(t.id) > S.t)) {
        // home clubs reach outside their district only for turf next to their own
        if (![...G.links.get(t.node)].some(n => turf.get(G.turfByNode.get(n)?.id)?.owner === c.id)) continue;
      }
      let src = null;
      for (const s of sources) { const r = G.route(s, t.node); if (r && (!src || r.length < src.length)) src = { node: s, r }; }
      if (!src) continue;
      const score = W.openHold * (100 - t.hold) * (style.weakBias || 1) + W.value * t.value + (c.grudge.get(t.id) > S.t ? W.grudge : 0) + (t.owner === PLAYER ? W.playerTarget : 0) + W.perKm * (src.r.length / 1000);
      if (!best || score > best.score) best = { t, src, score };
    }
    if (!best) return false;
    const pts = G.routePoints(best.src.r), speed = R.counterAttack.squad.speed * (style.speed || 1), travel = best.src.r.length / speed;
    const warn = S.humans <= 1 ? R.counterAttack.warnSec.solo : R.counterAttack.warnSec.crew, wait = best.t.owner === PLAYER ? Math.max(0, warn - travel) : 0;
    const size = Math.max(R.counterAttack.squad.min, Math.min(R.counterAttack.squad.max, 4 + (style.squad || 0) + Math.floor(best.t.value / 2)));
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(...pts[i - 1], ...pts[i]));
    S.squads.push({ id: ++sqId, club: c.id, target: best.t.id, pts, cum, s: 0, speed, wait, size, state: wait > 0 ? 'muster' : 'riding', intercept: 0, done: false, eta: wait + travel });
    if (best.t.owner === PLAYER) say(`${c.name} are riding on ${best.t.name}`, c.color, true);
    else say(best.t.owner ? `${c.name} ride on ${clubName(best.t.owner)}' ${best.t.name}` : `${c.name} ride on neutral ${best.t.name}`, '#a39a8c');
    return true;
  }

  // a squad driven off or cut off costs its club half its war chest and buys that turf a minute before anyone rides on it again
  function beaten(q) {
    const c = clubs.get(q.club), t = turf.get(q.target);
    if (c) c.warChest *= 1 - R.counterAttack.beatenChestLoss;
    t.grace = Math.max(t.grace, R.counterAttack.beatenRespiteSec);
  }

  function squadPos(q) {
    let i = 0; while (i < q.cum.length - 2 && q.cum[i + 1] < q.s) i++;
    const a = q.pts[i], b = q.pts[i + 1] || a, L = q.cum[i + 1] - q.cum[i] || 1, u = Math.min(1, (q.s - q.cum[i]) / L);
    return { x: a[0] + (b[0] - a[0]) * u, z: a[1] + (b[1] - a[1]) * u, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) };
  }

  // --- objectives ---------------------------------------------------------------------------------------------------
  for (const o of C.objectives) {
    const ob = { ...o, state: 'ready', cool: 0 };
    if (o.road) { const e = G.roadById.get(o.road), p = G.pointAt(e, e.length * o.t); Object.assign(ob, { x: p.x, z: p.z, tx: p.tx, tz: p.tz }); }
    const anchor = o.start || o.pickup; if (anchor) { const n = G.nodes.get(anchor); Object.assign(ob, { x: n.x, z: n.z }); }
    if (o.type === 'bounty') { const r = o.loop.map((n, i) => G.route(n, o.loop[(i + 1) % o.loop.length])); ob.pts = r.flatMap((x, i) => (i ? G.routePoints(x).slice(1) : G.routePoints(x))); ob.cum = [0]; for (let i = 1; i < ob.pts.length; i++) ob.cum.push(ob.cum[i - 1] + dist(...ob.pts[i - 1], ...ob.pts[i])); ob.s = 0; }
    if (o.type === 'roadblock') S.blocked.add(o.road);
    S.objectives.push(ob);
  }
  const OT = R.objectiveTypes;
  const parTime = (a, b, f) => { const r = G.route(a, b, e => e.length / (e.cls.topSpeed * 0.8)); return r ? r.cost * f : 120; };

  function startActive(ob) {
    if (ob.type === 'sprint') {
      const par = ob.route.slice(1).reduce((a, n, i) => a + parTime(ob.route[i], n, OT.sprint.parFactor), 0);
      S.active = { ob, kind: 'sprint', next: 1, t0: S.t, par, label: ob.name };
      say(`${ob.name}: ${ob.route.length - 1} checkpoints, par ${fmt(par)}`, '#f2ebdd', true);
    } else if (ob.type === 'delivery') {
      const mine = playerTurfs().filter(t => t.node !== ob.pickup);
      let dest = null; for (const t of mine) { const r = G.route(ob.pickup, t.node); if (r && (!dest || r.length < dest.len)) dest = { node: t.node, name: t.name, len: r.length, turf: t }; }
      if (!dest) dest = { node: 'forks', name: 'the clubhouse', len: G.route(ob.pickup, 'forks').length };
      const par = parTime(ob.pickup, dest.node, OT.delivery.parFactor);
      S.active = { ob, kind: 'delivery', dest, t0: S.t, par, label: ob.name };
      say(`${ob.name}: to ${dest.name}, ${fmt(par)}`, '#f2ebdd', true);
    }
  }

  function updateObjectives(dt, P) {
    S.prompt = '';
    for (const ob of S.objectives) {
      if (ob.cool > 0) { ob.cool -= dt; if (ob.cool <= 0) { ob.state = 'ready'; if (ob.type === 'roadblock') S.blocked.add(ob.road); } continue; }
      if (ob.type === 'bounty') {
        if (ob.state !== 'ready') continue;
        ob.s = (ob.s + 20 * dt) % ob.cum[ob.cum.length - 1];
        let i = 0; while (i < ob.cum.length - 2 && ob.cum[i + 1] < ob.s) i++;
        const a = ob.pts[i], b = ob.pts[i + 1], u = (ob.s - ob.cum[i]) / (ob.cum[i + 1] - ob.cum[i] || 1);
        ob.x = a[0] + (b[0] - a[0]) * u; ob.z = a[1] + (b[1] - a[1]) * u; ob.yaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
        if (dist(P.x, P.z, ob.x, ob.z) < 12) { ob.state = 'done'; ob.cool = OT.bounty.respawnSec; const c = clubs.get(ob.club); c.warChest *= 1 - OT.bounty.warChestCut; S.points += OT.bounty.reward.points; say(`Caught the ${c.name} lieutenant: their war chest halves`, color(PLAYER), true); }
        continue;
      }
      if (ob.state !== 'ready' && ob.state !== 'live') continue;
      const d = dist(P.x, P.z, ob.x, ob.z);
      if (ob.type === 'stash' && d < 14) { ob.state = 'done'; ob.cool = 1e9; S.points += OT.stash.reward.points; say('Found a stash', '#f2ebdd'); }
      if (ob.type === 'stranded' && d < 18) {
        S.prompt = P.speed < 3 ? 'Helping the stranded fox…' : 'Stop beside the stranded fox';
        if (P.speed < 3) { ob.hold = (ob.hold || 0) + dt; if (ob.hold >= OT.stranded.stopSec) { ob.state = 'done'; ob.cool = OT.stranded.respawnSec; ob.hold = 0; S.points += OT.stranded.reward.points; if (S.crew.riding + S.crew.stationed < S.crew.seats - 1) { S.crew.riding++; S.crew.prospects++; say('A stranded fox joined your crew as a prospect', color(PLAYER), true); } else say('Got a stranded fox back on the road', '#f2ebdd'); } }
      }
      if (ob.type === 'ambush') {
        if (ob.state === 'ready' && d < 40) { ob.state = 'live'; ob.run = 0; ob.fight = 0; ob.lx = P.x; ob.lz = P.z; say(`Ambush: ${clubName(ob.club)} on the road`, color(ob.club), true); }
        if (ob.state === 'live') {
          const top = P.road ? P.road.cls.topSpeed : R.roadClasses.offroad.topSpeed, step = dist(P.x, P.z, ob.lx, ob.lz); ob.lx = P.x; ob.lz = P.z;
          if (P.speed >= OT.ambush.escapeSpeedShare * top) ob.run += step; else ob.run = Math.max(0, ob.run - step);
          if (d < 50 && P.speed < 4) { ob.fight += dt; S.prompt = 'Fighting off the ambush…'; } else if (d < 60) S.prompt = 'Keep your speed up, or stop and fight';
          if (ob.run >= OT.ambush.escapeDistance || ob.fight >= OT.ambush.fightSec) { ob.state = 'done'; ob.cool = OT.ambush.respawnSec; S.points += OT.ambush.reward.points; say(ob.fight >= OT.ambush.fightSec ? 'Beat the ambush' : 'Broke through the ambush', color(PLAYER)); }
          else if (d > 400) { ob.state = 'done'; ob.cool = OT.ambush.respawnSec; say('The ambush rode off', '#a39a8c'); }
        }
      }
      if (ob.type === 'roadblock' && d < 30) {
        S.prompt = 'Stop at the roadblock to clear it';
        if (P.speed < 3) { ob.hold = (ob.hold || 0) + dt; if (ob.hold >= OT.roadblock.clearSec) { ob.state = 'done'; ob.cool = OT.roadblock.respawnSec; ob.hold = 0; S.blocked.delete(ob.road); S.points += OT.roadblock.reward.points; say(`Cleared the ${clubName(ob.club)} roadblock`, color(PLAYER), true); } }
      }
      if ((ob.type === 'sprint' || ob.type === 'delivery') && d < 25 && !S.active) S.prompt = `E: start ${OT[ob.type].label.toLowerCase()} · ${ob.name}`;
    }
    const A = S.active;
    if (A) {
      const el = S.t - A.t0;
      if (A.kind === 'sprint') {
        const n = G.nodes.get(A.ob.route[A.next]);
        A.target = n; A.left = A.par - el;
        if (dist(P.x, P.z, n.x, n.z) < 28) {
          A.next++;
          if (A.next >= A.ob.route.length) {
            const ok = el <= A.par; S.active = null;
            if (ok) { S.points += OT.sprint.reward.points; const t = G.turfByNode.get(n.id); if (t && turf.get(t.id).owner === PLAYER) turf.get(t.id).hold = Math.min(100, turf.get(t.id).hold + OT.sprint.reward.holdBonus); }
            say(`${A.ob.name}: ${fmt(el)} ${ok ? '— under par' : `— over par by ${fmt(el - A.par)}`}`, ok ? color(PLAYER) : '#c9bfae', true);
          }
        }
      } else {
        const n = G.nodes.get(A.dest.node); A.target = n; A.left = A.par - el;
        if (dist(P.x, P.z, n.x, n.z) < 40) {
          S.active = null;
          if (el <= A.par) { S.points += OT.delivery.reward.points; if (A.dest.turf) { const t = turf.get(A.dest.turf.id); t.hold = Math.min(100, t.hold + OT.delivery.reward.hold); } say(`Delivered to ${A.dest.name}${A.dest.turf ? ': hold +' + OT.delivery.reward.hold : ''}`, color(PLAYER), true); }
          else say(`Delivered late to ${A.dest.name}`, '#c9bfae');
        } else if (el > A.par * 1.5) { S.active = null; say('The run fell through: too late', '#c9bfae'); }
      }
    }
  }

  function interact(P) {
    if (S.active) return;
    let best = null;
    for (const ob of S.objectives) if ((ob.type === 'sprint' || ob.type === 'delivery') && dist(P.x, P.z, ob.x, ob.z) < 25) best = ob;
    if (best) startActive(best);
  }

  function station() {
    const z = S.zone && turf.get(S.zone);
    if (!z || z.owner !== PLAYER) { say('Leave a guard only in turf you hold', '#c9bfae'); return; }
    if (z.stationed) { z.stationed = false; S.crew.stationed--; S.crew.riding++; say(`Picked up the guard at ${z.name}`, '#f2ebdd'); }
    else if (S.crew.riding > 0) { z.stationed = true; S.crew.stationed++; S.crew.riding--; say(`Left a crew fox guarding ${z.name}`, color(PLAYER)); }
    else say('No crew fox riding with you to leave', '#c9bfae');
  }

  // --- the tick --------------------------------------------------------------------------------------------------------
  let linkTimer = 0;
  function update(dt, P) {
    S.t += dt;
    linkTimer -= dt; if (linkTimer <= 0) { computeLinks(); linkTimer = 1; }
    const pdt = dt * S.pressure;
    // player in a zone
    S.zone = null;
    for (const t of turf.values()) if (dist(P.x, P.z, t.x, t.z) <= t.radius) S.zone = t.id;
    for (const c of clubs.values()) if (c.home && !c.player) { const n = G.nodes.get(c.home); c.inRaid = dist(P.x, P.z, n.x, n.z) < 60; }

    for (const t of turf.values()) {
      t.grace = Math.max(0, t.grace - dt);
      const here = S.zone === t.id, slow = P.speed <= R.hold.captureMaxSpeed;
      const siege = S.squads.filter(q => !q.done && q.target === t.id && q.state === 'siege');
      if (here && t.owner === PLAYER) {
        if (siege.length) { t.repel += dt; if (t.repel >= R.counterAttack.repelSec) { for (const q of siege) { q.done = true; beaten(q); } t.repel = 0; S.points += R.scoring.repel; say(`Drove ${clubName(siege[0].club)} off ${t.name}`, color(PLAYER), true); } }
        else t.hold = Math.min(R.hold.max, t.hold + R.hold.fortifyPerSec * dt);
      } else if (here && slow) {
        if (!t.owner) { t.neutral += dt; if (t.neutral >= R.hold.neutralCaptureSec) capture(t, PLAYER); }
        else { t.hold -= (R.hold.captureDrainPerSec * crewPower()) / t.defense * dt; if (t.hold <= 0) capture(t, PLAYER); }
        continue;
      } else { t.repel = Math.max(0, t.repel - dt); t.neutral = 0; }
      if (siege.length && !(here && t.owner === PLAYER)) {
        const sz = siege.reduce((a, q) => a + q.size, 0) / 4, guard = t.owner === PLAYER && t.stationed ? R.crew.stationDrainFactor : 1, ai = t.owner !== PLAYER ? 0.6 : 1, chain = S.linked.get(t.id) ? R.counterAttack.linkedDrainFactor : 1;
        t.hold -= R.counterAttack.siegeDrainPerSec * sz * guard * ai * chain * dt;
        if (t.hold <= 0) capture(t, siege[0].club);
        continue;
      }
      if (!t.owner || here) continue;
      const linked = S.linked.get(t.id);
      if (t.owner === PLAYER) t.hold += ((t.stationed ? R.decay.stationedRegenPerMin : 0) - (linked ? R.decay.linkedPerMin : R.decay.isolatedPerMin)) / 60 * pdt;
      else t.hold += (linked ? R.decay.aiLinkedRegenPerMin : -R.decay.isolatedPerMin) / 60 * pdt;
      t.hold = Math.min(R.hold.max, t.hold);
      if (t.hold <= 0) { const was = t.owner; t.owner = null; t.hold = 0; if (t.stationed) { t.stationed = false; S.crew.stationed--; S.crew.riding++; } say(`${t.name} slipped to neutral`, was === PLAYER ? '#e0a050' : '#a39a8c', was === PLAYER); }
    }

    // war chests
    const mineValue = playerTurfs().length;
    for (const c of clubs.values()) {
      if (c.player) continue;
      if (c.shakenUntil > S.t) { c.warChest = 0; continue; }
      const style = R.styles[c.style] || {}, value = [...turf.values()].filter(t => t.owner === c.id).reduce((a, t) => a + t.value, 0);
      const dHeld = c.district && C.districts.find(d => d.id === c.district)._held ? R.district.homeClubSlow : 1;
      const rate = (R.counterAttack.warChestPerSec + R.counterAttack.warChestPerTurfValuePerSec * value) * (style.warChest || 1) * (1 + R.counterAttack.playerTurfScaling * mineValue) * (1 + R.crew.humansAggression * (S.humans - 1)) * dHeld;
      c.warChest += rate * pdt;
      if (c.warChest >= R.counterAttack.threshold && launch(c)) c.warChest -= R.counterAttack.threshold;
      c.warChest = Math.min(c.warChest, R.counterAttack.threshold * 1.2);
      // stronghold raid
      if (c.home && c.inRaid && P.speed < 4) {
        const owned = G.turfs.filter(t => t.district === c.district && turf.get(t.id).owner === PLAYER).length;
        if (owned >= R.stronghold.unlockTurfs) { c.raid += dt; S.prompt = `Raiding ${c.name}… ${Math.ceil(R.stronghold.raidSec - c.raid)} s`; if (c.raid >= R.stronghold.raidSec) { c.raid = 0; c.shakenUntil = S.t + R.stronghold.shakenMin * 60; for (const q of S.squads) if (q.club === c.id) q.done = true; say(`Raided ${c.name}: shaken for ${R.stronghold.shakenMin} min`, color(PLAYER), true); } }
        else S.prompt = `Hold ${R.stronghold.unlockTurfs} turfs in their district to raid ${c.name} (${owned} now)`;
      } else c.raid = 0;
    }

    // squads
    for (const q of S.squads) {
      if (q.done) continue;
      const t = turf.get(q.target);
      if (t.owner === q.club) { q.done = true; continue; }
      if (q.state === 'muster') { q.wait -= dt; q.eta = q.wait + (q.cum[q.cum.length - 1] - q.s) / q.speed; if (q.wait <= 0) q.state = 'riding'; }
      else if (q.state === 'riding') {
        q.s += q.speed * dt; q.eta = (q.cum[q.cum.length - 1] - q.s) / q.speed;
        if (q.s >= q.cum[q.cum.length - 1]) { q.s = q.cum[q.cum.length - 1]; q.state = 'siege'; q.eta = 0; if (t.owner === PLAYER) say(`${clubName(q.club)} hit ${t.name}`, color(q.club), true); }
      }
      const p = squadPos(q); Object.assign(q, p);
      if (q.state === 'riding' && dist(P.x, P.z, q.x, q.z) < R.counterAttack.interceptRadius) { q.intercept += dt; if (q.intercept >= R.counterAttack.interceptSec) { q.done = true; beaten(q); S.points += R.scoring.repel; say(`Cut off ${clubName(q.club)} on the road`, color(PLAYER), true); } }
      else q.intercept = Math.max(0, q.intercept - dt * 0.5);
    }
    S.squads = S.squads.filter(q => !q.done);

    // the most urgent attack on the player's turf
    const onMe = S.squads.filter(q => turf.get(q.target).owner === PLAYER).sort((a, b) => a.eta - b.eta);
    S.alert = onMe[0] ? { q: onMe[0], t: turf.get(onMe[0].target) } : null;

    // points for turf held
    for (const t of playerTurfs()) S.points += (R.scoring.pointsPerValueMinute * t.value * (C.districts.find(d => d.id === t.district)._held ? R.district.controlBonus : 1)) / 60 * dt;
    updateObjectives(dt, P);
  }

  computeLinks();
  return { S, G, update, interact, station, crewPower, clubName, color, homeNode };
}

export const fmt = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
