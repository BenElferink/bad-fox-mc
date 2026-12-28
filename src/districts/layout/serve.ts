// The body of a district's worker: `serveDistrict(world, layout)`, called from the district's own worker.ts.
// Chunks and cells take turns, chunks first (they carry the solids), so the cells by the camera don't wait for the far
// chunks behind them; it yields between jobs so a newer request can replace the queue.
import type { CountyWorld } from '../../engine/county/world';
import { DistrictBuilder, partBuffers, type Level } from './build';
import type { FromDistrict, ToDistrict } from './protocol';
import type { Layout } from './types';

export function serveDistrict(world: CountyWorld, layout: Layout) {
  const post = (m: FromDistrict, transfer: ArrayBuffer[] = []) => postMessage(m, { transfer });
  let cells: { key: string; level: Level }[] = [], busy = false, turn = false;
  const chunks: Extract<ToDistrict, { type: 'chunk' }>[] = [];
  let builder: DistrictBuilder | null = null;

  function next() {
    turn = !turn;
    const c = turn || !cells.length ? chunks.shift() : undefined, w = c ? undefined : cells.shift();
    busy = !!(c || w);
    if (!busy || !builder) return;
    try {
      if (c) {
        const chunk = builder.chunk(c.ix, c.iz);
        post({ type: 'chunk', chunk, signs: builder.newSigns() }, [...chunk.items.map((i) => i.data.buffer as ArrayBuffer), ...chunk.models.flatMap((m) => m.lods.flatMap(partBuffers))]);
      } else if (w) {
        const cell = builder.cell(w.key, w.level);
        post({ type: 'cell', cell, signs: builder.newSigns() }, [...partBuffers(cell.parts), ...cell.close.map((c) => c.items.buffer as ArrayBuffer)]);
      }
    } catch (e) {
      post({ type: 'error', message: `${c?.key ?? w?.key}: ${(e as Error).message}` });
    }
    setTimeout(next, 0);
  }

  self.addEventListener('message', (e: MessageEvent<ToDistrict>) => {
    if (e.data.type === 'open') return open(e.data.models);
    if (e.data.type === 'cells') cells = e.data.want.slice(); else chunks.push(e.data);
    if (!busy) next();
  });
  function open(models: string[]) {
    try {
      builder = new DistrictBuilder(world, layout, new Set(models));
      post({ type: 'ready', cells: builder.cellList(), dropped: builder.resolved.dropped });
    } catch (e) {
      post({ type: 'error', message: (e as Error).message });
    }
  }
}
