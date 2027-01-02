// The club's own drawing kit from the Chrome badge: rockers (text on an arc), wings, stitched patches, icons and the
// county map. All plain SVG strings; every piece takes the same tokens from hud.css.
import { esc } from './input';
import type { HudState } from './state';
import { HIT_R, LINE, cleanCounty, fitBox, linesOf, placeLabels, viewBoxOf } from './mapview';

/** the map's geometry: where every label goes, the tight box round it all, and where the player is */
const placed = new WeakMap<object, { places: ReturnType<typeof placeLabels>; box: ReturnType<typeof fitBox> }>();
export function mapGeometry(s: HudState) {
  // (the county is fixed, so where its labels go is worked out once; this runs on every pan step)
  const C = cleanCounty(s.county);
  let got = placed.get(C);
  if (!got) { const places = placeLabels(C, [...C.turfs, 'hq']); got = { places, box: fitBox(C, places) }; placed.set(C, got); }
  const { places, box } = got;
  const hq = C.nodes.hq!, at = C.nodes[s.here] ?? hq;
  return { places, box, here: [at.x + (hq.x - at.x) * 0.22, at.y + (hq.y - at.y) * 0.22] as [number, number] };
}

let uid = 0;
/** text on an arc: a rocker. top = arched up (top rocker), else curved down (bottom rocker) */
export function rocker(text: string, { w = 400, top = true, cls = '', t = 0.15 }: { w?: number; top?: boolean; cls?: string; t?: number } = {}): string {
  const id = 'hud-rk' + ++uid, R = w * 0.8, th = w * t, Ri = R - th, half = w / 2 - 4, sn = half / R, cs = Math.sqrt(1 - sn * sn);
  const cy = R + 3, H = Math.ceil(cy - Ri * cs + 4), fs = th * 0.62, cap = fs * 0.7;
  const y = (v: number) => (top ? v : H - v);
  const P = (r: number, side: number) => `${(w / 2 + side * r * sn).toFixed(1)} ${y(cy - r * cs).toFixed(1)}`;
  const sw = top ? 1 : 0, sw2 = top ? 0 : 1;
  const band = `M ${P(R, -1)} A ${R} ${R} 0 0 ${sw} ${P(R, 1)} L ${P(Ri, 1)} A ${Ri} ${Ri} 0 0 ${sw2} ${P(Ri, -1)} Z`;
  const Rt = top ? Ri + (th - cap) / 2 : R - (th - cap) / 2, s2 = Math.min(0.999, (half + 40) / Rt), c2 = Math.sqrt(1 - s2 * s2);
  const tp = `M ${(w / 2 - Rt * s2).toFixed(1)} ${y(cy - Rt * c2).toFixed(1)} A ${Rt} ${Rt} 0 0 ${sw} ${(w / 2 + Rt * s2).toFixed(1)} ${y(cy - Rt * c2).toFixed(1)}`;
  const safe = esc(text);
  return `<svg class="rocker ${cls}" viewBox="-6 -6 ${w + 12} ${H + 12}" role="img" aria-label="${safe}"><path class="rk-band" d="${band}"/><path class="rk-stitch" d="${band}"/><path id="${id}" d="${tp}" fill="none"/><text class="rk-t" font-size="${fs.toFixed(1)}" aria-hidden="true"><textPath href="#${id}" startOffset="50%" text-anchor="middle">${safe}</textPath></text></svg>`;
}

/** the badge's chrome wings: six blades a side, behind the minimap */
export function wings(w = 220, h = 150): string {
  const cx = w / 2, cy = h * 0.42;
  const blade = (side: number, i: number): string => {
    const a = ((24 - i * 11) * Math.PI) / 180, L = 92 - i * 9, t = 9 - i * 0.6, x0 = cx + side * 54, y0 = cy - 30 + i * 15;
    const dx = Math.cos(a) * side, dy = -Math.sin(a), nx = -dy, ny = dx * side * side;
    const tip = [x0 + dx * L, y0 + dy * L] as const;
    return `<path d="M${x0} ${y0} L${(x0 + nx * t * side).toFixed(1)} ${(y0 + ny * t).toFixed(1)} L${(tip[0] + nx * t * 0.5 * side).toFixed(1)} ${(tip[1] + ny * t * 0.5).toFixed(1)} L${(tip[0] + dx * 10).toFixed(1)} ${(tip[1] + dy * 10).toFixed(1)} Z"/>`;
  };
  return `<svg class="wings" viewBox="0 0 ${w} ${h}" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map((i) => blade(-1, i) + blade(1, i)).join('')}</svg>`;
}

/** a crew patch: a round stitched ring (health), the fox portrait, and a label. `key` links the ring to its crew slot. */
export function patch(n: number, key: string | number, extra = '', label = ''): string {
  return `<div class="pt" data-pt="${esc(key)}" role="group" aria-label="${esc(label || 'Bad Fox ' + n)}"><svg viewBox="0 0 100 100" class="pt-ring" aria-hidden="true"><circle cx="50" cy="50" r="46" class="st"/><circle cx="50" cy="50" r="46" class="hpc" pathLength="100" data-ph="${esc(key)}"/></svg><img data-fox="${n}" alt="">${extra}</div>`;
}

export const icon = (d: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const ICON = {
  signal: 'M2 18h3v3H2zM7 14h3v7H7zM12 10h3v11h-3zM17 6h3v15h-3z',
  battery: 'M2 8h18v9H2zM20 11h2v3h-2z',
  phone: 'M7 2h10v20H7zM10 18h4',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  up: 'M12 5v14M6 11l6-6 6 6',
  down: 'M12 19V5M6 13l6 6 6-6',
  arrow: { left: 'M19 12H5M11 6l-6 6 6 6', right: 'M5 12h14M13 6l6 6-6 6', straight: 'M12 20V4M6 10l6-6 6 6', back: 'M12 4v16M6 14l6 6 6-6' },
} as const;

/** the Burner's dock, in order */
export const APPS: readonly { id: 'map' | 'jobs' | 'crew' | 'burner' | 'garage' | 'pause'; label: string; d: string }[] = [
  { id: 'map', label: 'Map', d: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14' },
  { id: 'jobs', label: 'Jobs', d: 'M4 7h16v12H4zM9 7V4h6v3' },
  { id: 'crew', label: 'Crew', d: 'M4 5h16v11H9l-5 4z' },
  { id: 'burner', label: 'Backlot', d: 'M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0' },
  { id: 'garage', label: 'Garage', d: 'M3 10l9-6 9 6v10H3zM7 20v-6h10v6' },
  { id: 'pause', label: 'Settings', d: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v3M12 19v3M2 12h3M19 12h3' },
];

const OBJ_ICON: Record<string, string> = {
  flag: 'M-5 6V-7h9l-2 3 2 3h-7', shield: 'M0-7 6-4v4c0 4-3 6-6 7-3-1-6-3-6-7v-4z', flagcheck: 'M-6 7V-7h11v8H-4', crate: 'M-6-5h12v10h-12zM-6-1h12', alert: 'M0-7 7 6h-14zM0-2v3',
};

/** The county map. Every part is a class (.d district, .rd road, .t turf with data-o its owner, .hq) so one stylesheet skins it. */
export function countySVG(s: HudState, { labels = true, here = true, objectives = true, id = 'county', view = null as string | null } = {}): string {
  const C = cleanCounty(s.county), poly = (p: [number, number][]) => p.map((q) => q.join(',')).join(' ');
  const node = (k: string) => C.nodes[k]!;
  const hq = node('hq');
  const G = mapGeometry(s), [hereX, hereY] = G.here, lab = (k: string, n: { x: number; y: number; name: string }) => {
    const p = G.places[k]!, x = (p.x - n.x).toFixed(1), y = (p.y - n.y).toFixed(1), L = linesOf(p, n.name);
    return `<text class="tl" x="${x}" y="${y}" text-anchor="${p.anchor}">${L.length > 1 ? L.map((t, i) => `<tspan x="${x}"${i ? ` dy="${LINE}em"` : ''}>${esc(t)}</tspan>`).join('') : esc(n.name)}</text>`;
  };
  const label = `County map: ${Object.values(C.districts).map((d) => d.name).join(', ')}, and who holds each turf`;
  return `<svg class="county" id="${id}" viewBox="${view ?? viewBoxOf({ x: G.box.x0, y: G.box.y0, w: G.box.x1 - G.box.x0, h: G.box.y1 - G.box.y0 })}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="${esc(label)}">
    <path class="sea" d="M0 0h70c-20 90 10 170-26 260s30 200-4 380H0z"/>
    <path class="river" d="M470 0c-20 80 40 140 10 220s-60 140-20 230 40 120 30 190"/>
    ${Object.entries(C.districts).map(([k, d]) => `<polygon class="d d-${esc(k)}${k === s.district.key ? ' here' : ''}" points="${poly(d.poly)}"/>`).join('')}
    ${C.roads.map(([a, b]) => `<line class="rd" x1="${node(a).x}" y1="${node(a).y}" x2="${node(b).x}" y2="${node(b).y}"/>`).join('')}
    ${labels ? Object.values(C.districts).map((d) => { const cx = d.poly.reduce((t, p) => t + p[0] / d.poly.length, 0); return `<text class="dl" x="${cx}" y="40" text-anchor="middle">${esc(d.name)}</text>`; }).join('') : ''}
    ${C.turfs.map((t) => {
      const n = node(t), o = s.owners[t] ?? '', att = s.attack?.turf === t, col = s.clubs[o]?.color ?? '#888';
      return `<g class="t${att ? ' att' : ''}${t === s.turf.key ? ' cur' : ''}" data-o="${esc(o)}" style="--c:${esc(col)}" transform="translate(${n.x} ${n.y})">
        ${att ? '<circle class="pulse" r="30"/>' : ''}<circle class="area" r="22"/><circle class="infl" r="22" pathLength="100" stroke-dasharray="${s.influence[t] ?? 0} 100" transform="rotate(-90)"/><circle class="core" r="7"/><circle class="hit" r="${HIT_R}" data-cmd="route" data-turf="${esc(t)}" role="button" tabindex="0" aria-label="Route to ${esc(n.name)}"/>
        ${labels ? lab(t, n) : ''}</g>`;
    }).join('')}
    <g class="hq" transform="translate(${hq.x} ${hq.y})"><rect x="-11" y="-11" width="22" height="22" rx="4" transform="rotate(45)"/>${labels ? lab('hq', { ...hq, name: 'Clubhouse' }) : ''}</g>
    ${objectives ? s.objectives.filter((o) => o.at !== 'slice' && o.id !== 'def').map((o) => { const n = C.nodes[o.at]; if (!n) return ''; return `<g class="ob ob-${esc(o.kind.toLowerCase().replace(' ', ''))}" transform="translate(${n.x + 24} ${n.y - 26})"><circle r="12"/><path d="${OBJ_ICON[o.icon] ?? ''}"/></g>`; }).join('') : ''}
    ${here ? `<g class="you" transform="translate(${hereX} ${hereY})"><circle r="16" class="halo"/><path d="M0-9 7 7 0 3-7 7z"/></g>` : ''}
  </svg>`;
}
