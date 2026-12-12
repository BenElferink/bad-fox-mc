// The county as a graph: nodes, smoothed road polylines, nearest-road lookups, routing and turf neighbours.
// Pure data code: no DOM, no three.js, so the greybox, the map renderer and the check script share it.

export const dist = (ax, az, bx, bz) => Math.hypot(bx - ax, bz - az);

export function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// Centripetal Catmull-Rom through the control points, sampled about every `step` metres.
export function smooth(ctrl, step = 6) {
  if (ctrl.length < 3) return densify(ctrl, step);
  const P = [ctrl[0], ...ctrl, ctrl[ctrl.length - 1]], out = [];
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    const t01 = Math.max(1e-3, Math.sqrt(dist(...p0, ...p1))), t12 = Math.sqrt(dist(...p1, ...p2)), t23 = Math.max(1e-3, Math.sqrt(dist(...p2, ...p3)));
    const n = Math.max(2, Math.ceil(dist(...p1, ...p2) / step));
    for (let k = 0; k < n; k++) {
      const u = k / n, m = [0, 1].map(c => {
        const m1 = p2[c] - p1[c] + t12 * ((p1[c] - p0[c]) / t01 - (p2[c] - p0[c]) / (t01 + t12));
        const m2 = p2[c] - p1[c] + t12 * ((p3[c] - p2[c]) / t23 - (p3[c] - p1[c]) / (t12 + t23));
        const a = 2 * (p1[c] - p2[c]) + m1 + m2, b = -3 * (p1[c] - p2[c]) - 2 * m1 - m2;
        return a * u ** 3 + b * u ** 2 + m1 * u + p1[c];
      });
      out.push(m);
    }
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}

function densify(ctrl, step) {
  const out = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const [a, b] = [ctrl[i], ctrl[i + 1]], n = Math.max(1, Math.ceil(dist(...a, ...b) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  out.push(ctrl[ctrl.length - 1]);
  return out;
}

export function buildCounty(county, rules) {
  const nodes = new Map(county.nodes.map(n => [n.id, { ...n, edges: [] }]));
  const classes = rules.roadClasses;
  const edges = county.roads.map((r, idx) => {
    const a = nodes.get(r.from), b = nodes.get(r.to);
    if (!a || !b) throw new Error(`road ${r.id}: unknown node ${!a ? r.from : r.to}`);
    const pts = smooth([[a.x, a.z], ...(r.via || []), [b.x, b.z]]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(...pts[i - 1], ...pts[i]));
    const e = { ...r, idx, pts, cum, length: cum[cum.length - 1], cls: classes[r.class] };
    a.edges.push({ edge: e, dir: 1, other: b.id });
    b.edges.push({ edge: e, dir: -1, other: a.id });
    return e;
  });
  const roadById = new Map(edges.map(e => [e.id, e]));

  // Spatial hash of road segments for nearest-road lookups.
  const CELL = 80, grid = new Map(), key = (i, j) => i * 100003 + j;
  for (const e of edges) for (let i = 0; i < e.pts.length - 1; i++) {
    const [x0, z0] = e.pts[i], [x1, z1] = e.pts[i + 1];
    for (let gi = Math.floor(Math.min(x0, x1) / CELL); gi <= Math.floor(Math.max(x0, x1) / CELL); gi++)
      for (let gj = Math.floor(Math.min(z0, z1) / CELL); gj <= Math.floor(Math.max(z0, z1) / CELL); gj++) {
        const k = key(gi, gj); if (!grid.has(k)) grid.set(k, []); grid.get(k).push([e, i]);
      }
  }

  // Nearest point on any road: { edge, s (metres along), d (distance), x, z, tx, tz (unit tangent along the road's from->to) }.
  function nearestRoad(x, z, maxD = 160) {
    let best = null;
    const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), r = Math.ceil(maxD / CELL);
    for (let gi = ci - r; gi <= ci + r; gi++) for (let gj = cj - r; gj <= cj + r; gj++) {
      const list = grid.get(key(gi, gj)); if (!list) continue;
      for (const [e, i] of list) {
        const [x0, z0] = e.pts[i], [x1, z1] = e.pts[i + 1], dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1;
        const u = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / L2)), px = x0 + u * dx, pz = z0 + u * dz, d = dist(x, z, px, pz);
        if (d <= maxD && (!best || d < best.d)) { const L = Math.sqrt(L2); best = { edge: e, i, s: e.cum[i] + u * L, d, x: px, z: pz, tx: dx / L, tz: dz / L }; }
      }
    }
    return best;
  }

  // Position and tangent at s metres along an edge (from -> to).
  function pointAt(e, s) {
    s = Math.max(0, Math.min(e.length, s));
    let lo = 0, hi = e.cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (e.cum[m] <= s) lo = m; else hi = m; }
    const [x0, z0] = e.pts[lo], [x1, z1] = e.pts[hi], L = e.cum[hi] - e.cum[lo] || 1, u = (s - e.cum[lo]) / L;
    return { x: x0 + (x1 - x0) * u, z: z0 + (z1 - z0) * u, tx: (x1 - x0) / L, tz: (z1 - z0) / L };
  }

  // Unit direction of an edge leaving a node, measured ~30 m out so the curve's first bend counts.
  function exitDir(nodeId, link) {
    const e = link.edge, n = nodes.get(nodeId), s = link.dir === 1 ? Math.min(30, e.length) : Math.max(0, e.length - 30), p = pointAt(e, s);
    const dx = p.x - n.x, dz = p.z - n.z, L = Math.hypot(dx, dz) || 1;
    return [dx / L, dz / L];
  }

  // Dijkstra over nodes. cost(edge) may return Infinity to close a road (roadblocks).
  function route(from, to, cost = e => e.length) {
    const D = new Map([[from, 0]]), prev = new Map(), done = new Set(), open = [[0, from]];
    while (open.length) {
      open.sort((a, b) => a[0] - b[0]);
      const [d, u] = open.shift();
      if (done.has(u)) continue; done.add(u);
      if (u === to) break;
      for (const l of nodes.get(u).edges) {
        const c = cost(l.edge); if (!isFinite(c)) continue;
        const nd = d + c;
        if (nd < (D.get(l.other) ?? Infinity)) { D.set(l.other, nd); prev.set(l.other, { from: u, link: l }); open.push([nd, l.other]); }
      }
    }
    if (!D.has(to)) return null;
    const steps = []; let v = to;
    while (v !== from) { const p = prev.get(v); steps.unshift({ from: p.from, to: v, edge: p.link.edge, dir: p.link.dir }); v = p.from; }
    return { cost: D.get(to), steps, length: steps.reduce((a, s) => a + s.edge.length, 0) };
  }

  // A route's polyline as [x, z] points, in travel order.
  function routePoints(r) {
    const out = [];
    for (const st of r.steps) { const p = st.dir === 1 ? st.edge.pts : [...st.edge.pts].reverse(); out.push(...(out.length ? p.slice(1) : p)); }
    return out;
  }

  const districtAt = (x, z) => county.districts.find(d => pointInPoly(x, z, d.polygon)) || null;

  // Turfs, anchored on nodes. Neighbours: turfs (and homes) reachable by road without passing through another anchor.
  const turfs = county.turfs.map(t => { const n = nodes.get(t.node); if (!n) throw new Error(`turf ${t.id}: unknown node ${t.node}`); return { ...t, x: n.x, z: n.z }; });
  const turfByNode = new Map(turfs.map(t => [t.node, t]));
  const homes = new Map(county.clubs.filter(c => c.home).map(c => [c.home, c.id]));
  const isAnchor = id => turfByNode.has(id) || homes.has(id);
  function anchorNeighbours(start) {
    const found = new Map(), seen = new Set([start]), q = [[start, 0]];
    while (q.length) {
      q.sort((a, b) => a[1] - b[1]);
      const [u, d] = q.shift();
      for (const l of nodes.get(u).edges) {
        if (seen.has(l.other)) continue;
        const nd = d + l.edge.length;
        if (isAnchor(l.other)) { if (!found.has(l.other) || found.get(l.other) > nd) found.set(l.other, nd); continue; }
        seen.add(l.other); q.push([l.other, nd]);
      }
    }
    return found; // node id -> metres by road
  }
  const neighbours = new Map();
  for (const id of [...turfByNode.keys(), ...homes.keys()]) neighbours.set(id, anchorNeighbours(id));
  // Links: neighbours close enough by road to carry supply (rules.decay.linkMaxMetres). A turf is "linked" when a chain of
  // links through its owner's turfs reaches the owner's home.
  const maxLink = rules.decay?.linkMaxMetres ?? 1450, links = new Map();
  for (const [id, ns] of neighbours) links.set(id, new Set([...ns].filter(([, m]) => m <= maxLink).map(([n]) => n)));
  for (const [id, ls] of links) for (const n of ls) links.get(n)?.add(id);

  return { county, rules, nodes, edges, roadById, nearestRoad, pointAt, exitDir, route, routePoints, districtAt, turfs, turfByNode, homes, neighbours, links };
}
