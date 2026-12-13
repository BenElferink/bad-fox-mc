// Redtail County, the first county (#20), from its data: data/county/*.json and the surface table data/surfaces.json.
// More counties (#37) load the same way from their own files.
import countyJson from '../../../data/county/county.json';
import rulesJson from '../../../data/county/rules.json';
import surfacesJson from '../../../data/surfaces.json';
import assetsJson from '../assets.json';
import { checkCounty } from './load';
import type { County, Rules, SurfaceTable } from './types';
import { buildWorld, type CountyWorld } from './world';

/** texture ids the art manifest has, for checking the surface table against it */
export const artTextures = () =>
  new Set(Object.keys((assetsJson as { files: Record<string, unknown> }).files).filter((k) => k.startsWith('tex/')).map((k) => k.split('/')[1]));

let world: CountyWorld | null = null;
export function redtail(): CountyWorld {
  if (world) return world;
  const county = countyJson as unknown as County, rules = rulesJson as unknown as Rules, surfaces = surfacesJson as unknown as SurfaceTable;
  return (world = buildWorld(checkCounty(county, rules, surfaces, artTextures()), rules, surfaces));
}
