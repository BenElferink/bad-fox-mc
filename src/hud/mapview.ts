// The Burner's county map: where each label goes, and the window the desktop map pans in (#30).
// Pure: no DOM, so the sizes and the placement are tested. Sizes are in map units; the on-screen size is units x (map px / units shown).
import type { County } from './state';

export type Side = 'below' | 'above' | 'right' | 'left';
/** `two`: the name breaks at its first space onto two lines (`x`,`y` is the first line's baseline) */
export interface Place { x: number; y: number; anchor: 'start' | 'middle' | 'end'; side: Side; two?: boolean }
export interface Box { x0: number; y0: number; x1: number; y1: number }

/** label type size (map units) when the whole map is fitted to the card (phone), and when it is a pan window (desktop) */
export const LABEL_FIT = 26;
export const LABEL_PAN = 18;
/** the tap circle round a turf node (map units, radius) */
export const HIT_R = 52;
/** the pan window shows this many map units top to bottom, and is at least this many CSS px tall (so a label is never under MIN_LABEL_PX) */
export const PAN_UNITS_H = 420;
export const PAN_MIN_H_PX = 300;
export const MIN_LABEL_PX = 11;
export const MIN_TAP_PX = 44;
/** the node's drawn radius, for keeping labels off other nodes */
const DISC = 28;

const CHAR = 0.56;
/** line height of a two-line label, in font sizes */
export const LINE = 1.05;
/** the lines a label is drawn in */
export const linesOf = (p: Place, text: string): string[] => { const i = text.indexOf(' '); return p.two && i > 0 ? [text.slice(0, i), text.slice(i + 1)] : [text]; };
export const labelBox = (p: Place, text: string, font = LABEL_FIT): Box => {
  const lines = linesOf(p, text), w = Math.max(...lines.map((l) => l.length)) * font * CHAR;
  const x0 = p.anchor === 'middle' ? p.x - w / 2 : p.anchor === 'start' ? p.x : p.x - w;
  return { x0, x1: x0 + w, y0: p.y - font * 0.8, y1: p.y + (lines.length - 1) * LINE * font + font * 0.25 };
};

const cleaned = new WeakMap<County, County>();
/** the county as the map can draw it: a turf or a road that names a node the state does not carry is left out, and a county with no clubhouse gets one in the middle (the game's frame must not throw on one bad id) */
export function cleanCounty(C: County): County {
  let c = cleaned.get(C);
  if (!c) {
    const nodes = C.nodes.hq ? C.nodes : { ...C.nodes, hq: { x: C.size[0] / 2, y: C.size[1] / 2, name: 'Clubhouse', district: '' } };
    c = { ...C, nodes, turfs: C.turfs.filter((t) => nodes[t]), roads: C.roads.filter(([a, b]) => nodes[a] && nodes[b]) };
    cleaned.set(C, c);
  }
  return c;
}
/** the text drawn for a node: the clubhouse is labelled "Clubhouse", not its long name */
export const labelOf = (C: County, k: string): string => (k === 'hq' ? 'Clubhouse' : C.nodes[k]!.name);
/** distance from a node to a label box (0 inside it) */
export const boxDist = (n: { x: number; y: number }, r: Box): number => Math.hypot(Math.max(r.x0 - n.x, 0, n.x - r.x1), Math.max(r.y0 - n.y, 0, n.y - r.y1));

/** a label on the ring `r` map units from the node, at `deg` degrees (0 = right, 90 = below) */
const at = (n: { x: number; y: number }, deg: number, r: number, font: number, two = false): Place => {
  const c = Math.cos((deg * Math.PI) / 180), sn = Math.sin((deg * Math.PI) / 180);
  const anchor = c > 0.35 ? 'start' : c < -0.35 ? 'end' : 'middle';
  const lift = two ? (sn < -0.35 ? LINE * font : sn > 0.35 ? 0 : (LINE * font) / 2) : 0;
  const x = n.x + c * r, y = n.y + sn * r + (sn > 0.35 ? font * 0.8 : sn < -0.35 ? -6 : font * 0.3) - lift;
  const side: Side = Math.abs(sn) >= Math.abs(c) ? (sn > 0 ? 'below' : 'above') : c > 0 ? 'right' : 'left';
  return { x, y, anchor, side, ...(two ? { two } : {}) };
};

export const segHitsBox = (a: { x: number; y: number }, b: { x: number; y: number }, r: Box, pad = 3): boolean => {
  const x0 = r.x0 - pad, x1 = r.x1 + pad, y0 = r.y0 - pad, y1 = r.y1 + pad;
  let t0 = 0, t1 = 1;
  const dx = b.x - a.x, dy = b.y - a.y;
  for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
};
export const discHitsBox = (n: { x: number; y: number }, r: Box): boolean => {
  const cx = Math.max(r.x0, Math.min(n.x, r.x1)), cy = Math.max(r.y0, Math.min(n.y, r.y1));
  return (n.x - cx) ** 2 + (n.y - cy) ** 2 < (DISC + 2) ** 2;
};
const boxesHit = (a: Box, b: Box): boolean => a.x0 < b.x1 + 3 && b.x0 < a.x1 + 3 && a.y0 < b.y1 + 3 && b.y0 < a.y1 + 3;

/** where each label goes: on the side of its node with no road, no other node and no other label under it, and inside the map */
export function placeLabels(C: County, keys: string[], font = LABEL_FIT): Record<string, Place> {
  const out: Record<string, Place> = {}, boxes: Box[] = [];
  const bounds = contentBounds(C, 0);
  // beside the node first (below, above, right, left), then round the corners, then further out
  const angles = [90, 270, 0, 180, 45, 135, 315, 225, 60, 120, 300, 240, 30, 150, 330, 210];
  const order = [DISC + 4, DISC + 32].flatMap((r) => angles.map((deg) => [deg, r] as const));
  // the busiest crossroads choose first, so the quiet ends take what is left
  const busy = (k: string): number => C.roads.filter((r) => r.includes(k)).length;
  for (const k of [...keys].sort((a, b) => busy(b) - busy(a))) {
    const n = C.nodes[k]!;
    let best: { p: Place; cost: number } | null = null;
    // a name of two words may also break onto two lines (a small extra cost) when that keeps it off a road
    const tries = order.flatMap(([deg, r]) => [[deg, r, false] as const, ...(labelOf(C, k).includes(' ') ? [[deg, r, true] as const] : [])]);
    for (const [deg, r, two] of tries) {
      // a label near its node beats a clean one far away (it must stay readable as that node's name)
      const near = r > DISC + 4 ? 3 : 0;
      const p = at(n, deg, r, font, two), b = labelBox(p, labelOf(C, k), font);
      let cost = near + (two ? 2 : 0);
      for (const [x, y] of C.roads) if (segHitsBox(C.nodes[x]!, C.nodes[y]!, b)) cost += 10;
      for (const m of Object.values(C.nodes)) if (discHitsBox(m, b)) cost += 10;
      for (const o of boxes) if (boxesHit(o, b)) cost += 30;
      // a label must be nearer to its own node than to any other
      const own = boxDist(n, b);
      for (const [j, m] of Object.entries(C.nodes)) if (j !== k && boxDist(m, b) <= own) { cost += 40; break; }
      // the node's own pin (attack, route, fight) hangs at its upper right
      if (b.x1 > n.x + 8 && b.x0 < n.x + 38 && b.y1 > n.y - 40 && b.y0 < n.y - 6) cost += 10;
      if (b.x0 < bounds.x0 || b.x1 > bounds.x1 || b.y0 < bounds.y0 || b.y1 > bounds.y1) cost += 50;
      if (!best || cost < best.cost) best = { p, cost };
      if (cost === 0) break;
    }
    out[k] = best!.p; boxes.push(labelBox(best!.p, labelOf(C, k), font));
  }
  return out;
}

/** the nodes' own extent, padded: the walls labels must stay inside */
export function contentBounds(C: County, pad = 20): Box {
  const ns = Object.values(C.nodes);
  return { x0: Math.min(...ns.map((n) => n.x)) - 170 - pad, x1: Math.max(...ns.map((n) => n.x)) + 130 + pad, y0: Math.min(...ns.map((n) => n.y)) - 60 - pad, y1: Math.max(...ns.map((n) => n.y)) + 70 + pad };
}

/** the whole map, tight: nodes, their discs and every label */
export function fitBox(C: County, places: Record<string, Place>, font = LABEL_FIT): Box {
  const b: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const grow = (r: Box): void => { b.x0 = Math.min(b.x0, r.x0); b.y0 = Math.min(b.y0, r.y0); b.x1 = Math.max(b.x1, r.x1); b.y1 = Math.max(b.y1, r.y1); };
  for (const n of Object.values(C.nodes)) grow({ x0: n.x - DISC, x1: n.x + DISC, y0: n.y - DISC, y1: n.y + DISC });
  for (const [k, p] of Object.entries(places)) grow(labelBox(p, labelOf(C, k), font));
  const pad = 14;
  return { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad };
}

/** the pan window (a viewBox) centred on `centre`, `PAN_UNITS_H` high, kept inside `box`; a short axis is centred */
export function panWindow(centre: [number, number], aspect: number, box: Box, viewH = PAN_UNITS_H): { x: number; y: number; w: number; h: number; cx: number; cy: number } {
  const h = viewH, w = h * (aspect > 0 ? aspect : 1);
  const fit = (c: number, len: number, lo: number, hi: number): number => (hi - lo <= len ? (lo + hi) / 2 : Math.max(lo + len / 2, Math.min(hi - len / 2, c)));
  const cx = fit(centre[0], w, box.x0, box.x1), cy = fit(centre[1], h, box.y0, box.y1);
  return { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy };
}
export const viewBoxOf = (v: { x: number; y: number; w: number; h: number }): string => `${v.x.toFixed(1)} ${v.y.toFixed(1)} ${v.w.toFixed(1)} ${v.h.toFixed(1)}`;

/** on-screen CSS px of a map length, when `heightPx` of map shows `viewH` units */
export const onScreen = (units: number, heightPx: number, viewH = PAN_UNITS_H): number => (units * heightPx) / viewH;
