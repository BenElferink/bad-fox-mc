// Saltmarsh Point (#23): the Dockside Kings' harbour town, from data/county/saltmarsh/layout.json.
import { attachDistrict, type DistrictOptions } from '../layout/attach';

export const attachSaltmarsh = (o: Omit<DistrictOptions, 'worker'>) =>
  attachDistrict({ ...o, worker: () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) });
