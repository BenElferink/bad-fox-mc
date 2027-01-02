// The body of a district's worker: `serveDistrict(world, layout)`, called from the district's own worker.ts.
// It works the layout out as soon as it starts, while the page still loads the materials and the models. Chunks and
// cells take turns, chunks first (they carry the solids), so the cells by the camera don't wait for the far chunks
// behind them; it yields between jobs so a newer request can replace the queue. With nothing to do it books the signs
// not shown yet, so the page paints them all at once instead of a few each time a street comes near.
import type { CountyWorld } from '../../engine/county/world';
import { DistrictBuilder, partBuffers } from './build';
import { toBuild, type CellWish, type FromDistrict, type ToDistrict } from './protocol';
import { resolve, type Resolved } from './resolve';
import type { Layout } from './types';

export function serveDistrict(world: CountyWorld, layout: Layout) {
  const post = (m: FromDistrict, transfer: ArrayBuffer[] = []) => postMessage(m, { transfer });
  let cells: CellWish[] = [], busy = false, turn = false, booking = true;
  /** the cell replies sent, those the page has said it got taken off the front */
  let sent: CellWish[] = [], counted = 0;
  const chunks: Extract<ToDistrict, { type: 'chunk' }>[] = [];
  let builder: DistrictBuilder | null = null, resolved: Resolved | null = null, broken = '';
  // (an error waits for `open`: until then nobody may be listening)
  try { resolved = resolve(world, layout); } catch (e) { broken = (e as Error).message; }

  function next() {
    const b = builder;
    busy = false;
    if (!b) return;
    turn = !turn;
    const c = turn || !cells.length ? chunks.shift() : undefined, w = c ? undefined : cells.shift();
    if (c) {
      try {
        const chunk = b.chunk(c.ix, c.iz);
        post({ type: 'chunk', chunk, signs: b.newSigns() }, [...chunk.items.map((i) => i.data.buffer as ArrayBuffer), ...chunk.models.flatMap((m) => m.lods.flatMap(partBuffers)), ...chunk.ridden.flatMap((r) => [r.position.buffer as ArrayBuffer, r.index.buffer as ArrayBuffer])]);
      } catch (e) {
        b.unsent();
        post({ type: 'error', message: `chunk ${c.key}: ${(e as Error).message}`, chunk: c.key });
      }
    } else if (w) {
      sent.push(w);
      try {
        const cell = b.cell(w.key, w.level);
        post({ type: 'cell', cell, signs: b.newSigns() }, [...partBuffers(cell.parts), ...cell.close.map((q) => q.items.buffer as ArrayBuffer)]);
      } catch (e) {
        post({ type: 'error', message: `cell ${w.key} at level ${w.level}: ${(e as Error).message}`, cell: w });
      }
    } else if (!booking || !book(b)) return;
    busy = true;
    setTimeout(next, 0);
  }
  /** one more model's signs; the last time round, sends what was booked */
  function book(b: DistrictBuilder) {
    try { booking = b.bookNext(); } catch (e) {
      booking = false; // (one that matters will say so when its cell is built)
      console.warn(`district: signs not painted ahead: ${(e as Error).message}`);
    }
    const signs = booking ? [] : b.newSigns();
    if (signs.length) post({ type: 'signs', signs });
    return booking;
  }

  self.addEventListener('message', (e: MessageEvent<ToDistrict>) => {
    if (e.data.type === 'open') open(e.data.models);
    else if (e.data.type === 'cells') {
      sent = sent.slice(e.data.got - counted);
      counted = e.data.got;
      cells = toBuild(e.data.want, sent);
    } else chunks.push(e.data);
    if (!busy) next();
  });
  function open(models: string[]) {
    try {
      if (!resolved) throw new Error(broken);
      const b = new DistrictBuilder(world, layout, new Set(models), resolved);
      post({ type: 'ready', cells: b.cellList(), dropped: resolved.dropped });
      builder = b;
    } catch (e) {
      post({ type: 'error', message: (e as Error).message });
    }
  }
}
