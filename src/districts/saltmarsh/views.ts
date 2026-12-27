// Where to look at Saltmarsh Point from: a rider's eye along its streets, and wider shots of each place. For /play's
// view buttons and the proof screenshots; positions come from the county's roads and ground.
import type { CountyWorld } from '../../engine/county/world';
import { along } from '../layout/resolve';

export interface View { name: string; pos: [number, number, number]; look: [number, number, number]; fov: number }

/** seen from `s` metres along a road at height `h`, `off` metres right of its middle, looking `ahead` metres on (negative: back) */
function ride(w: CountyWorld, name: string, road: string, s: number, ahead: number, h = 1.7, off = 1.5, up = 1.6, fov = 62): View {
  const r = w.roads.find((q) => q.id === road)!, a = along(r, s), b = along(r, Math.max(0, Math.min(r.length, s + ahead))), x = a.x - a.tz * off, z = a.z + a.tx * off;
  return { name, pos: [x, w.ground(x, z).y + h, z], look: [b.x, w.ground(b.x, b.z).y + up, b.z], fov };
}
/** from (x, z), `h` above the ground (or the sea) */
const from = (w: CountyWorld, name: string, x: number, z: number, h: number, look: [number, number, number], fov = 55): View => ({ name, pos: [x, Math.max(0, w.ground(x, z).y) + h, z], look, fov });

export const saltmarshViews = (w: CountyWorld): Record<string, View> => ({
  sm_gull: ride(w, 'Gull Street', 'gull_st', 90, 70),
  sm_harbor: ride(w, 'Harbor Way', 'harbor_way', 70, 80),
  sm_promenade: ride(w, 'Promenade', 'promenade_s', 60, 90),
  sm_market: from(w, 'Fish Market', -2052, 226, 3.2, [-2110, 4, 247]),
  sm_docks: from(w, 'Docks', -2145, 60, 16, [-2245, 14, -70], 60),
  sm_quay: from(w, 'Quayside', -2262, 30, 3.4, [-2262, 14, -110], 65),
  sm_fishquay: from(w, 'Fish Quay', -2232, 292, 3, [-2262, 2, 236], 58),
  sm_boathouse: from(w, 'Boathouse', -2248, 492, 6, [-2186, 7, 455], 52),
  sm_pier: from(w, 'Gull Pier', -2236, 640, 9, [-2300, 2, 578], 58),
  sm_boatyard: from(w, 'Boatyard', -2140, 1088, 3, [-2205, 4, 1106]),
  sm_bait: from(w, 'Bait & Fuel', -1738, -284, 2.4, [-1760, 3, -235], 58),
  sm_causeway: ride(w, 'Causeway', 'causeway', 70, 90, 2),
  sm_beach: from(w, 'North Beach', -2158, -655, 2.4, [-2128, 2.5, -740], 58),
  sm_light: from(w, 'Lighthouse', -2412, 1462, 3, [-2470, 15, 1500], 62),
  sm_fort: from(w, 'Old Fort', -2112, -1352, 4, [-2160, 5, -1400], 58),
  sm_sign: ride(w, 'Harbor Circle', 'r9_w', 610, 60, 1.8),
  sm_over: from(w, 'Harbour town', -2330, 640, 130, [-2010, 0, 330], 50),
});
