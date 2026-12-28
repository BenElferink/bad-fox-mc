// Every sign in a district shares one texture: each sign books a rectangle on it (a pure shelf packing, so the worker
// and the tests know its UVs), and materials.ts paints them all on one canvas. One draw for every sign in a chunk.
export interface SignSpec {
  text: string;
  sub?: string;
  /** width over height */
  aspect: number;
  bg: string;
  fg: string;
  border?: string;
  /** boards: painted wood; road: a county road sign (left-aligned, with an arrow); plate: small enamel */
  style?: 'board' | 'road' | 'plate' | 'stop' | 'poster';
  /** an arrow at one end, in quarter turns: 0 ahead, 1 right, 2 back, 3 left */
  arrow?: 0 | 1 | 2 | 3;
  /** pixels high; default 128 */
  px?: number;
}
export interface SignRect { x: number; y: number; w: number; h: number }
export interface Booked { spec: SignSpec; rect: SignRect }

const PAD = 4;
export class SignSheet {
  readonly width: number;
  readonly height: number;
  /** what to paint and where, in booking order */
  readonly booked: Booked[] = [];
  private byKey = new Map<string, SignRect>();
  private shelves: { y: number; h: number; x: number }[] = [];
  private bottom = 0;

  constructor(width = 4096, height = 4096) {
    this.width = width;
    this.height = height;
  }

  /** how far down the sheet is taken, pixels */
  get used() { return this.bottom; }

  /** the sign's rectangle in pixels (the same sign is only painted once) */
  book(spec: SignSpec): SignRect {
    const key = JSON.stringify(spec), had = this.byKey.get(key);
    if (had) return had;
    const h = spec.px ?? 128, w = Math.min(this.width - PAD * 2, Math.round(h * spec.aspect));
    let shelf = this.shelves.find((s) => s.h === h && s.x + w + PAD * 2 <= this.width);
    if (!shelf) {
      if (this.bottom + h + PAD * 2 > this.height) throw new Error(`the sign sheet is full at "${spec.text}" (${this.booked.length} signs)`);
      this.shelves.push((shelf = { y: this.bottom, h, x: 0 }));
      this.bottom += h + PAD * 2;
    }
    const rect = { x: shelf.x + PAD, y: shelf.y + PAD, w, h };
    shelf.x += w + PAD * 2;
    this.byKey.set(key, rect);
    this.booked.push({ spec, rect });
    return rect;
  }

  /** corner UVs (a, b, c, d anticlockwise from bottom left) of a sign on the sheet */
  uvs(spec: SignSpec): [[number, number], [number, number], [number, number], [number, number]] {
    const r = this.book(spec), W = this.width, H = this.height, u0 = r.x / W, u1 = (r.x + r.w) / W, v1 = 1 - r.y / H, v0 = 1 - (r.y + r.h) / H;
    return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  }
}
