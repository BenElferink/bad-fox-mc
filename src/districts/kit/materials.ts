// The kits' materials on the page: the palette's entries as Surfaces in the game's look (Sunlit), the vertex colours
// laid over them, and the drawn textures (leaves, net, awning cloth, lit rooms, and every sign on one sheet).
import * as THREE from 'three/webgpu';
import { prepareSunlit, sunlitMaterial } from '../../engine/look/sunlit';
import type { Surface } from '../../engine/look/surface';
import { DOWNLOAD_LIMIT, within } from './limit';
import { MATERIALS, type MatId, type MatSpec } from './palette';
import { Random } from './shape';
import type { Booked } from './signs';

type Ctx = CanvasRenderingContext2D;

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d', { willReadFrequently: true })! };
}

/**
 * A cut-out as a texture whose clear pixels carry the drawing's own colour: a canvas gives them black, which mipmaps
 * would bleed into a dark rim round every leaf.
 */
function cutout(w: number, h: number, draw: (g: Ctx, w: number, h: number) => void): THREE.Texture {
  const { g } = canvas(w, h);
  draw(g, w, h);
  const px = g.getImageData(0, 0, w, h).data, out = new Uint8Array(w * h * 4), sum = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128) { n++; for (let k = 0; k < 3; k++) sum[k] += px[i + k]; }
  const mean = sum.map((v) => v / (n || 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = (y * w + x) * 4, b = ((h - 1 - y) * w + x) * 4, k = px[a + 3] / 255; // (bottom row first: v runs up)
    for (let c = 0; c < 3; c++) out[b + c] = px[a + c] * k + mean[c] * (1 - k);
    out[b + 3] = px[a + 3];
  }
  const t = new THREE.DataTexture(out, w, h);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

const hsl = (h: number, s: number, l: number) => `hsl(${h} ${s}% ${l}%)`;

/** a tapering leaf from (x, y) at `angle` (radians, 0 = up) curling by `bend` */
function blade(g: Ctx, x: number, y: number, L: number, w: number, angle: number, bend: number, fill: string) {
  const dir = (a: number) => [Math.sin(a), -Math.cos(a)] as const, [ax, ay] = dir(angle), [bx, by] = dir(angle + bend);
  const mx = x + ax * L * 0.5, my = y + ay * L * 0.5, tx = mx + bx * L * 0.5, ty = my + by * L * 0.5, nx = -ay * w / 2, ny = ax * w / 2;
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(x - nx * 0.6, y - ny * 0.6);
  g.quadraticCurveTo(mx - nx, my - ny, tx, ty);
  g.quadraticCurveTo(mx + nx, my + ny, x + nx * 0.6, y + ny * 0.6);
  g.fill();
}

/** a palm frond: leaflets either side of the rib (u = 0.5), base at v = 0 */
const frond = (dead: boolean) => cutout(256, 1024, (g, w, h) => {
  const r = new Random(dead ? 5 : 3), hue = dead ? 34 : 82;
  for (let i = 0; i < 74; i++) {
    const t = i / 74, y = h * (0.985 - t * 0.95), L = w * 0.62 * Math.sin(Math.PI * Math.min(1, 0.2 + t * 0.78)) ** 0.6;
    for (const s of [-1, 1]) {
      if (r.chance(dead ? 0.3 : 0.03)) continue;
      blade(g, w / 2, y, L * r.range(0.85, 1.1), dead ? 9 : 13, s * (1.15 - t * 0.55 + r.range(-0.06, 0.06)), s * r.range(-0.1, 0.35), hsl(hue + r.range(-8, 8), dead ? 34 : 46, (dead ? 46 : 33) + r.range(-7, 9)));
    }
  }
  g.fillStyle = hsl(dead ? 32 : 66, 38, 50);
  g.beginPath();
  g.moveTo(w / 2 - 7, h); g.lineTo(w / 2 - 1.5, h * 0.03); g.lineTo(w / 2 + 1.5, h * 0.03); g.lineTo(w / 2 + 7, h);
  g.fill();
});

/** upright blades from the foot of the card; reeds carry seed heads */
const blades = (kind: 'reeds' | 'dunegrass') => cutout(512, 512, (g, w, h) => {
  const r = new Random(kind === 'reeds' ? 11 : 17), reed = kind === 'reeds';
  for (let i = 0; i < (reed ? 88 : 150); i++) {
    const back = i / (reed ? 88 : 150), x = w * (0.5 + (r.next() - 0.5) * (reed ? 0.86 : 0.62)), lean = (x / w - 0.5) * (reed ? 0.35 : 1.3) + r.range(-0.12, 0.12);
    const L = h * r.range(0.5, 0.97) * (1 - Math.abs(x / w - 0.5) * 0.45), dry = r.chance(reed ? 0.42 : 0.5);
    blade(g, x, h, L, reed ? r.range(6, 11) : r.range(4, 6.5), lean, lean * r.range(0.2, 1.1), hsl(dry ? r.range(42, 50) : r.range(66, 82), dry ? 38 : 34, (dry ? 60 : 38) * (0.68 + back * 0.4)));
  }
  if (reed) for (let i = 0; i < 13; i++) {
    const x = w * r.range(0.12, 0.88), y = h * r.range(0.04, 0.26);
    g.strokeStyle = hsl(46, 32, 52);
    g.lineWidth = 3.5;
    g.beginPath(); g.moveTo(x + r.range(-12, 12), h); g.lineTo(x, y); g.stroke();
    for (let k = 0; k < 16; k++) blade(g, x, y + k * 4, 26, 5, r.range(-0.9, 0.9), 0.2, hsl(r.range(26, 36), 34, r.range(38, 56)));
  }
});

/** a spray of small leaves on twigs, ragged at its rim */
const leaves = () => cutout(512, 512, (g, w, h) => {
  const r = new Random(23);
  g.strokeStyle = hsl(32, 24, 32);
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * Math.PI * 2 + r.range(-0.2, 0.2), L = w * r.range(0.3, 0.45);
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(w / 2, h / 2); g.lineTo(w / 2 + Math.sin(a) * L, h / 2 - Math.cos(a) * L); g.stroke();
  }
  for (let i = 0; i < 430; i++) {
    const t = i / 430, a = r.range(0, Math.PI * 2), R = Math.sqrt(r.next()) * w * 0.41;
    blade(g, w / 2 + Math.cos(a) * R, h / 2 + Math.sin(a) * R, r.range(28, 48), r.range(15, 23), r.range(0, 6.28), r.range(-0.4, 0.4), hsl(r.range(74, 96), r.range(30, 44), 24 + t * 26 + r.range(-4, 4)));
  }
});

/** diamond mesh: knotted net (thick, soft) or chain link (wire) */
const mesh = (px: number, cells: number, line: number, light: number) => cutout(px, px, (g, w) => {
  const s = w / cells;
  for (const [o, c] of [[1.5, light * 0.55], [0, light]]) {
    g.strokeStyle = hsl(80, 2, c);
    g.lineWidth = line;
    g.beginPath();
    for (let k = -cells; k <= cells * 2; k++) { g.moveTo(k * s, o); g.lineTo(k * s + w, w + o); g.moveTo(k * s, o); g.lineTo(k * s - w, w + o); }
    g.stroke();
  }
});

function opaque(w: number, h: number, draw: (g: Ctx, w: number, h: number) => void) {
  const { c, g } = canvas(w, h);
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** awning cloth: faded broad stripes (one light, one deep per repeat) with a weave and sun-bleached folds */
const stripes = () => opaque(256, 256, (g, w, h) => {
  const r = new Random(31);
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#a9a9a9'; g.fillRect(w / 2, 0, w / 2, h);
  for (let y = 0; y < h; y += 2) { g.fillStyle = `rgba(60,50,40,${0.03 + r.next() * 0.05})`; g.fillRect(0, y, w, 1); }
  for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(120,105,80,${r.next() * 0.06})`; g.fillRect(r.range(0, w), 0, r.range(2, 14), h); }
});

/** what you see through a shop or house window by day: a dim room, a bright far wall, shelves, a lamp, a curtain */
const interior = () => opaque(256, 256, (g, w, h) => {
  const r = new Random(41), wall = g.createLinearGradient(0, 0, 0, h);
  wall.addColorStop(0, '#6b5a45'); wall.addColorStop(0.6, '#4d4236'); wall.addColorStop(1, '#241f1b');
  g.fillStyle = wall; g.fillRect(0, 0, w, h);
  for (let row = 0; row < 3; row++) {
    const y = 78 + row * 42;
    for (let x = 34; x < w - 34;) { const b = r.range(6, 17), t = r.range(12, 30); g.fillStyle = hsl(r.pick([18, 34, 48, 190, 210, 350]), 34, r.range(30, 56)); g.fillRect(x, y - t, b, t); x += b + r.range(1, 6); }
    g.fillStyle = '#2b2119'; g.fillRect(28, y, w - 56, 5);
  }
  const lamp = g.createRadialGradient(150, 34, 2, 150, 34, 74);
  lamp.addColorStop(0, 'rgba(255,226,166,.95)'); lamp.addColorStop(0.16, 'rgba(255,205,130,.45)'); lamp.addColorStop(1, 'rgba(255,190,110,0)');
  g.fillStyle = lamp; g.fillRect(0, 0, w, h);
  for (const [x, s] of [[0, 1], [w, -1]]) for (let k = 0; k < 4; k++) { g.fillStyle = hsl(40, 16, 58 - k * 7); g.fillRect(s > 0 ? x + k * 7 : x - (k + 1) * 7, 0, 7, h); }
  // the street's reflection over the upper pane
  const sky = g.createLinearGradient(0, 0, w * 0.6, h);
  sky.addColorStop(0, 'rgba(176,206,230,.42)'); sky.addColorStop(0.5, 'rgba(150,182,206,.08)'); sky.addColorStop(1, 'rgba(150,182,206,0)');
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
});

/** the one texture every sign is painted on, as they are booked (kit/signs.ts) */
export class SignPainter {
  readonly texture: THREE.CanvasTexture;
  private g: Ctx;
  private k: number;
  private stale = false;
  private sentAt = 0;

  /** `scale` < 1 paints a smaller sheet (phones): the UVs are shares of it, so they stay true */
  constructor(scale = 1, width = 4096, height = 4096) {
    const { c, g } = canvas(width * scale, height * scale);
    this.g = g;
    this.k = scale;
    g.fillStyle = '#d9d3c4';
    g.fillRect(0, 0, c.width, c.height);
    this.texture = new THREE.CanvasTexture(c);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  paint(list: Booked[]) {
    for (const b of list) this.one(b);
    if (list.length) this.stale = true;
  }

  /** sends new signs to the GPU: the whole sheet goes each time, so at most once a second while a district streams in */
  flush(now = false) {
    const t = performance.now();
    if (!this.stale || (!now && t - this.sentAt < 1000)) return;
    this.stale = false;
    this.sentAt = t;
    this.texture.needsUpdate = true;
  }

  private one({ spec: s, rect: r }: Booked) {
    const g = this.g, H = r.h, W = r.w, style = s.style ?? 'board', rnd = new Random(s.text.length * 97 + W);
    g.save();
    g.scale(this.k, this.k);
    g.translate(r.x, r.y);
    // a few pixels past its edge, so the smaller mips don't pick up its neighbours
    g.fillStyle = s.bg;
    g.fillRect(-4, -4, W + 8, H + 8);
    if (s.border) { g.strokeStyle = s.border; g.lineWidth = H * 0.035; g.strokeRect(H * 0.055, H * 0.055, W - H * 0.11, H - H * 0.11); }
    const painted = style === 'board' || style === 'poster', face = painted ? 'Anton, Impact, "Arial Narrow", sans-serif' : '"Arial Narrow", "Helvetica Neue", Arial, sans-serif', weight = painted ? '400' : '700';
    g.fillStyle = s.fg;
    g.textBaseline = 'middle';
    /** text as large as `size`, narrowed to fit `room` */
    const text = (t: string, x: number, y: number, size: number, room: number, align: CanvasTextAlign) => {
      g.font = `${weight} ${size}px ${face}`;
      g.textAlign = align;
      const wide = g.measureText(t).width;
      if (wide > room * 1.25) g.font = `${weight} ${(size * room * 1.25) / wide}px ${face}`;
      g.fillText(t, x, y, room);
    };
    let left = H * 0.18, room = W - H * 0.36;
    if (s.arrow !== undefined) {
      const right = s.arrow !== 3, cx = right ? W - H * 0.42 : H * 0.42;
      g.save();
      g.translate(cx, H / 2);
      g.rotate((s.arrow * Math.PI) / 2);
      g.beginPath();
      for (const [x, y] of [[0, -0.3], [0.24, -0.02], [0.09, -0.02], [0.09, 0.3], [-0.09, 0.3], [-0.09, -0.02], [-0.24, -0.02]]) g.lineTo(x * H, y * H);
      g.fill();
      g.restore();
      room -= H * 0.6;
      if (!right) left += H * 0.6;
    }
    const road = style === 'road', x = road ? left : W / 2, align: CanvasTextAlign = road ? 'left' : 'center';
    const lines = s.aspect < 1.2 && !s.sub ? s.text.split(' ') : [s.text];
    if (s.sub) { text(s.text, x, H * 0.38, H * (s.aspect < 1.2 ? 0.34 : 0.5), room, align); g.globalAlpha *= 0.92; text(s.sub, x, H * 0.78, H * 0.21, room, align); }
    else lines.forEach((t, i) => text(t, x, (H * (i + 0.5)) / lines.length + H * 0.02, (H * 0.66) / lines.length, room, align));
    // salt and sun: fine scratches, a few flakes down to the primer, grime gathering at the foot
    g.globalAlpha = 1;
    if (painted) {
      for (let k = 0; k < W * 0.05; k++) { g.fillStyle = `rgba(${rnd.chance(0.5) ? '235,228,212' : '70,58,46'},${rnd.range(0.05, 0.22)})`; g.fillRect(rnd.range(0, W), rnd.range(0, H), rnd.range(1, 9), rnd.range(1, 2.5)); }
    }
    const grime = g.createLinearGradient(0, H * 0.55, 0, H);
    grime.addColorStop(0, 'rgba(70,58,44,0)'); grime.addColorStop(1, 'rgba(70,58,44,.24)');
    g.fillStyle = grime; g.fillRect(0, 0, W, H);
    g.restore();
  }
}

const DRAWN: Record<Exclude<NonNullable<MatSpec['canvas']>, 'signs'>, () => THREE.Texture> = {
  frond: () => frond(false), deadfrond: () => frond(true), reeds: () => blades('reeds'), dunegrass: () => blades('dunegrass'), leaves,
  net: () => { const t = mesh(256, 8, 7, 78); t.repeat.set(2.5, 2.5); return t; },
  chainlink: () => { const t = mesh(256, 4, 5, 82); t.repeat.set(4, 4); return t; }, // 25 cm a repeat: 6 cm diamonds
  stripes, interior,
};

/** a palette entry as the look's own Surface */
export function surfaceOf(id: MatId, map?: THREE.Texture): Surface {
  const { canvas: _drawn, painted, ...s } = MATERIALS[id] as MatSpec;
  return { ...s, key: `kit-${id}`, ...(painted ? { grain: true } : {}), ...(map ? { map } : {}) };
}

export interface KitMaterials {
  /** by a part's `mat` */
  by: Map<string, THREE.Material>;
  /** the textures drawn here (the scanned ones are the engine's, shared with the ground) */
  drawn: THREE.Texture[];
}

/** loads the kits' textures and makes their materials; one whose texture fails or is late is plain in its own colour */
export async function kitMaterials(signs: THREE.Texture): Promise<KitMaterials> {
  const ids = Object.keys(MATERIALS) as MatId[], out = new Map<string, THREE.Material>(), drawn: THREE.Texture[] = [];
  // Anton (the page's own font) must be in before a sign is painted with it
  await Promise.all([
    ...ids.map((id) => within(prepareSunlit([surfaceOf(id)]), DOWNLOAD_LIMIT).catch((e: Error) => console.error(`kit material ${id} has no texture: ${e.message}`))),
    within(Promise.resolve(document.fonts?.load('64px Anton')), 10).catch(() => null),
  ]);
  for (const id of ids) {
    const spec = MATERIALS[id] as MatSpec, map = spec.canvas === 'signs' ? signs : spec.canvas ? DRAWN[spec.canvas]() : undefined;
    if (map && map !== signs) drawn.push(map);
    const m = sunlitMaterial(surfaceOf(id, map)) as THREE.MeshStandardNodeMaterial;
    m.name = `kit ${id}`;
    // paint, dirt and wear are in the geometry
    m.vertexColors = true;
    if (spec.cut) m.alphaTest = 0.38; // (leaf cards thin out in the small mips; a lower cut keeps far plants full)
    else if (map) { m.transparent = false; m.alphaTest = 0; }
    if (spec.canvas === 'stripes') m.side = THREE.DoubleSide;
    out.set(id, m);
  }
  return { by: out, drawn };
}
