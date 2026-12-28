// Sample HUD state: the county, clubs, objectives, chat and listings from the approved #18 mockup, typed. None of it is
// real; the county layout is a stand-in until #20's road graph feeds the HUD. Tests and the preview use it, and each
// game system replaces its slice of it when it exists.
import type { Branch, Club, County, CrewMember, HudState, Listing, MinimapView, Objective, ClubKey } from './state';

/** the sample time of day, read here only: bright daylight, to match the Sunlit scene. The engine feeds the real one. */
export const CLOCK = '13:20';

export const CLUBS: Record<ClubKey, Club> = {
  bf: { name: 'Bad Fox MC', short: 'Bad Fox', color: '#F2672A', me: true },
  dk: { name: 'Dockside Kings', short: 'Dockside', color: '#3b7bd6' },
  ic: { name: 'Ironworks Crows', short: 'Crows', color: '#5aa06a' },
  mv: { name: 'Mesa Vultures', short: 'Vultures', color: '#c9a227' },
};

export const COUNTY: County = {
  size: [1000, 640],
  districts: {
    salt: { name: 'Saltmarsh Point', kind: 'The coast', poly: [[0, 0], [372, 0], [352, 210], [384, 400], [336, 640], [0, 640]] },
    mill: { name: 'Millrace', kind: 'The mill town', poly: [[372, 0], [640, 0], [668, 260], [626, 452], [662, 640], [336, 640], [384, 400], [352, 210]] },
    dry: { name: 'Dry Wash', kind: 'The desert', poly: [[640, 0], [1000, 0], [1000, 640], [662, 640], [626, 452], [668, 260]] },
  },
  nodes: {
    hq: { x: 214, y: 318, name: 'The clubhouse', home: true, district: 'salt' },
    s2: { x: 148, y: 430, name: 'Gull Street', what: 'the corner store', district: 'salt' },
    s3: { x: 84, y: 548, name: 'The Marina', what: 'the fuel dock', district: 'salt' },
    s4: { x: 70, y: 262, name: 'Lighthouse Row', what: 'the lighthouse lot', district: 'salt' },
    s5: { x: 250, y: 150, name: 'Bluff Road', what: 'the lookout', district: 'salt' },
    s6: { x: 252, y: 540, name: 'The Boardwalk', what: 'the arcade', district: 'salt' },
    m1: { x: 448, y: 372, name: 'Kiln Street', what: 'the loading yard', district: 'mill' },
    m2: { x: 512, y: 218, name: 'Water Tower', what: 'the tower yard', district: 'mill' },
    m3: { x: 452, y: 508, name: 'Truss Bridge', what: 'the bridgehead', district: 'mill' },
    m4: { x: 574, y: 566, name: 'Old Quay', what: 'the fish market', district: 'mill' },
    m5: { x: 590, y: 352, name: 'Foundry Lane', what: 'the foundry gate', district: 'mill' },
    d1: { x: 742, y: 396, name: 'Route 9', what: 'the motel lot', district: 'dry' },
    d2: { x: 852, y: 546, name: 'Dam Road', what: 'the spillway', district: 'dry' },
    d3: { x: 796, y: 232, name: 'Mesa Junction', what: 'the truck stop', district: 'dry' },
    d4: { x: 920, y: 338, name: 'Rail Yard', what: 'the water tank', district: 'dry' },
    d5: { x: 702, y: 120, name: 'Swap Meet', what: 'the drive-in', district: 'dry' },
  },
  roads: [['hq', 's2'], ['s2', 's3'], ['s2', 's6'], ['hq', 's4'], ['hq', 's5'], ['s4', 's5'], ['s3', 's6'], ['s6', 'm3'], ['hq', 'm1'], ['s5', 'm2'], ['m1', 'm2'], ['m1', 'm3'], ['m3', 'm4'], ['m2', 'm5'], ['m5', 'm4'], ['m5', 'd1'], ['m2', 'd5'], ['d5', 'd3'], ['d3', 'd1'], ['d1', 'd2'], ['d3', 'd4'], ['d4', 'd2'], ['m4', 'd2']],
  turfs: ['s2', 's3', 's6', 'm4', 's4', 's5', 'm2', 'm1', 'm3', 'm5', 'd1', 'd2', 'd3', 'd4', 'd5'],
};

export const OWNERS: Record<string, ClubKey> = { s2: 'dk', s3: 'dk', s6: 'dk', m4: 'dk', s4: 'bf', s5: 'bf', m2: 'bf', m1: 'ic', m3: 'ic', m5: 'ic', d1: 'mv', d2: 'mv', d3: 'mv', d4: 'mv', d5: 'mv' };
export const INFLUENCE: Record<string, number> = { s2: 74, s3: 88, s6: 61, m4: 52, s4: 82, s5: 47, m2: 63, m1: 79, m3: 70, m5: 58, d1: 84, d2: 66, d3: 90, d4: 57, d5: 72 };

export const OBJECTIVES: Objective[] = [
  { id: 'war', kind: 'Turf War', icon: 'flag', title: 'Take {turf}', sub: '{club} hold it. Hop off in the ring and take the corner.', at: 'slice', reward: 'Turf + 120 pts', live: true },
  { id: 'def', kind: 'Defend', icon: 'shield', title: 'Hold Water Tower', sub: 'Ironworks Crows are hitting it. Get there before the clock runs out, or it flips.', at: 'm2', reward: 'Keep the turf', urgent: true },
  { id: 'race', kind: 'Race', icon: 'flagcheck', title: 'Bluff Road sprint', sub: '$redline (Low Tide) called you out: 2.4 km, coast road, first to the lookout.', at: 's5', reward: '+15 influence on Bluff Road' },
  { id: 'job', kind: 'Job', icon: 'crate', title: 'Parts run', sub: 'Pick up a crate of carbs at the Marina fuel dock and bring it to the clubhouse. Dockside riders patrol the pier.', at: 's3', reward: '+40 pts · +8 influence in Saltmarsh' },
  { id: 'enc', kind: 'Encounter', icon: 'alert', title: 'Checkpoint on Dam Road', sub: 'Mesa Vultures stop every bike on the spillway. Ride through it, or fight.', at: 'd2', reward: '+10 influence in Dry Wash' },
];

export const BRANCHES: Branch[] = [
  { dir: 'left', to: '{turf}', note: '{club} turf · Turf War', eta: '0.4 km', objective: 'war' },
  { dir: 'straight', to: 'Bluff Road', note: 'Race · $redline waiting', eta: '2.4 km', objective: 'race' },
  { dir: 'right', to: 'The Marina', note: 'Job · Parts run pickup', eta: '1.1 km', objective: 'job' },
  { dir: 'back', to: 'The clubhouse', note: 'Garage · crew', eta: '0.6 km' },
];

export const LISTINGS: Listing[] = [
  { n: 449, price: 1250, where: 's2', seller: 'tankslapper' },
  { n: 4921, price: 980, where: 'm4', seller: 'oilspot' },
  { n: 4460, price: 760, where: 'd5', seller: null },
  { n: 2177, price: 185, where: 's6', seller: 'kickstand' },
  { n: 3101, price: 160, where: 'm1', seller: 'crosswind' },
  { n: 812, price: 149, where: 'd1', seller: 'nightowl' },
];

export const CREW: CrewMember[] = [
  { n: 1203, kind: 'own', you: true, hp: 100, down: false, mounted: true, weapon: 'Crowbar' },
  { n: 3330, kind: 'own', you: false, hp: 86, down: false, mounted: true, weapon: 'Chain' },
  { n: 5132, kind: 'prospect', you: false, hp: 54, down: false, mounted: true, weapon: 'Wrench' },
  { n: 449, kind: 'prospect', you: false, hp: 0, down: true, mounted: false, weapon: 'Bat' },
];

/** a short stretch of road, local metres: x right, z down; the rider is at (0, 0) heading up (-z) after rotation */
const ROAD: [number, number][] = Array.from({ length: 24 }, (_, i) => [Math.sin(i / 5) * 18, 60 - i * 14] as [number, number]);

export const MINIMAP: MinimapView = {
  heading: 0,
  me: { x: 0, z: 0 },
  scale: 0.95,
  water: [{ x: -150, z: 40, s: 14 }, { x: -136, z: 40, s: 14 }, { x: -150, z: 54, s: 14 }, { x: -136, z: 54, s: 14 }, { x: -122, z: 54, s: 14 }, { x: -150, z: -30, s: 14 }, { x: -136, z: -30, s: 14 }],
  buildings: [{ x: 60, z: 10, hx: 12, hz: 16, angle: 0.1 }, { x: 70, z: -40, hx: 14, hz: 10, angle: 0 }, { x: -60, z: -80, hx: 10, hz: 12, angle: 0.3 }, { x: 64, z: -110, hx: 16, hz: 12, angle: -0.1 }],
  road: ROAD,
  turfRoad: ROAD.slice(14),
  branches: [[[8, -40], [-110, -46]], [[8, -40], [126, -34]]],
  ring: { x: 4, z: -250, r: 26 },
  units: [{ x: 10, z: -22, team: 'crew' }, { x: -8, z: 8, team: 'crew' }, { x: 6, z: -120, team: 'rival' }],
  alertBearing: -0.9,
};

/** the base fixture: riding in Saltmarsh Point towards Gull Street, nothing else going on */
export function sampleState(over: Partial<HudState> = {}): HudState {
  const base: HudState = {
    clock: CLOCK,
    week: { label: 'Week 50', day: 'Thu', ends: '2 days 9 h' },
    player: { handle: 'sidecar', club: 'bf' },
    clubs: CLUBS,
    county: COUNTY,
    speedKmh: 87,
    mounted: true,
    hp: 82,
    weapon: { label: 'Crowbar', reach: 3, speed: 4, damage: 2 },
    district: { key: 'salt', name: 'Saltmarsh Point' },
    phase: 'ride',
    turf: { key: 's2', name: 'Gull Street', what: 'the corner store', rival: 'dk', distM: 214, control: 0, inRing: { crew: 0, rival: 0 } },
    crew: CREW,
    owners: OWNERS,
    influence: INFLUENCE,
    attack: { turf: 'm2', club: 'ic', crew: 3, left: 72 },
    buzz: false,
    inbox: [
      { from: 'Crew chat', color: CLUBS.ic.color, time: 'now', title: 'Ironworks Crows are hitting Water Tower', text: '3 bikes at the tower yard. Hold it or it flips.', urgent: true },
      { from: '$redline', time: '4 min', text: 'Bluff Road. You and me. Now.' },
    ],
    junction: null,
    objectives: OBJECTIVES,
    chat: [{ from: '#3330', text: 'Crows rolled up on Water Tower. Three bikes.' }, { from: '#5132', text: 'Want us to peel off?' }, { from: 'you', text: 'Gull Street first. Then the tower.' }],
    listings: LISTINGS,
    floor: 145,
    market: { chips: ['Near you', 'Foxes', 'Wheels', 'Your listings'], note: 'Sample listings. Nothing is for sale or signed here.' },
    garage: { fox: { n: 1203, skin: 'Rust', back: 'Crowbar' }, foxes: [1203, 3330, 5132, 449, 812], bikes: ['Rattler 250', 'Dune Hawk', 'Gull Wing', 'Old Faithful'], bike: 0, note: 'Guest bikes until the 3,000-bike mint.' },
    here: 's2',
    markers: { heads: [] },
    minimap: MINIMAP,
  };
  return { ...base, ...over };
}

/** each road and Burner screen's own staging of the sample state, for tests, the preview and screenshots */
export function stagedState(screen: 'ride' | 'junction' | 'turf' | 'alert' | 'map' | 'jobs' | 'crew' | 'burner' | 'garage' | 'pause'): HudState {
  switch (screen) {
    case 'junction': return sampleState({ junction: { branches: BRANCHES }, turf: { ...sampleState().turf, distM: 96 }, markers: { junction: { x: 560, y: 250, on: true, scale: 1 }, heads: [] } });
    case 'turf': return sampleState({
      phase: 'fight', speedKmh: 0, mounted: false,
      turf: { ...sampleState().turf, distM: 0, control: 0.46, inRing: { crew: 3, rival: 2 } },
      markers: { flag: { x: 520, y: 230, on: true }, heads: [{ x: 470, y: 280, on: true, hp: 70, team: 'rival', ko: false }, { x: 590, y: 300, on: true, hp: 30, team: 'rival', ko: false }] },
    });
    case 'alert': return sampleState({ buzz: true });
    default: return sampleState({ markers: { objective: { x: 640, y: 210, on: true }, heads: [] } });
  }
}
