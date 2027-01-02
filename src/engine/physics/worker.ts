// The physics worker: runs the simulation (physics/sim.ts) on its own clock and posts a snapshot per tick.
import { handle, snapshot, snapshotBuffers, startSim, step } from './sim';
import { STEP, type FromPhysics, type ToPhysics } from './protocol';

const post = (m: FromPhysics, transfer: Transferable[] = []) => postMessage(m, { transfer });

// ---- the clock: steps as they come due (at most four at once, so a stall never spirals), one snapshot per tick
let due = 0;
function tick() {
  const now = performance.now();
  let n = 0;
  while (due <= now && n < 4) { step(); due += STEP * 1000; n++; }
  if (due < now) due = now; // dropped the backlog
  if (n) {
    const s = snapshot();
    post(s, snapshotBuffers(s));
  }
  setTimeout(tick, Math.max(0, due - performance.now()));
}

// ---- messages: queued until Rapier is loaded
const queue: ToPhysics[] = [];
let started = false;

onmessage = (e: MessageEvent<ToPhysics>) => {
  if (started) {
    try { handle(e.data); } catch (err) { post({ type: 'error', message: (err as Error).message }); }
    return;
  }
  queue.push(e.data);
  if (e.data.type !== 'init') return;
  void startSim(e.data.gravity).then(() => {
    started = true;
    for (const m of queue.splice(0)) handle(m);
    post({ type: 'ready' });
    due = performance.now();
    tick();
  }, (err: Error) => post({ type: 'error', message: `Rapier did not load: ${err.message}` }));
};
