// Saltmarsh Point (#23): the Dockside Kings' harbour town, from data/county/saltmarsh/layout.json.
import type { PlayContext } from '../../play/plug';
import { attachDistrict, DISTRICT_TIERS } from '../layout/attach';

export const attachSaltmarsh = (ctx: Pick<PlayContext, 'streamer' | 'instances' | 'scene' | 'tier' | 'physics'>) =>
  attachDistrict({
    id: 'saltmarsh', streamer: ctx.streamer, instances: ctx.instances, parent: ctx.scene, tier: DISTRICT_TIERS[ctx.tier], physics: () => ctx.physics(),
    worker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }),
  });
