// Sample data for the HUD mockup: the county (three districts, a road graph with junctions, 15 turfs), the clubs,
// objectives along the roads, Burner listings and the input bindings. None of it is real; the county layout is a
// stand-in until #20 settles it.

export const ME = { handle: 'sidecar', club: 'Bad Fox MC', color: '#F2672A' };

export const CLUBS = {
  bf: { name: 'Bad Fox MC', short: 'Bad Fox', color: '#F2672A', me: true },
  dk: { name: 'Dockside Kings', short: 'Dockside', color: '#3b7bd6' },
  ic: { name: 'Ironworks Crows', short: 'Crows', color: '#5aa06a' },
  mv: { name: 'Mesa Vultures', short: 'Vultures', color: '#c9a227' },
};
// the world-slice direction key -> the rival club you fight there, and the district it is in
export const SLICE = { harbor: { club: 'dk', turf: 's2', district: 'salt' }, mill: { club: 'ic', turf: 'm1', district: 'mill' }, desert: { club: 'mv', turf: 'd1', district: 'dry' } };

// map space: 1000 x 640, west coast on the left, the desert on the right
export const DISTRICTS = {
  salt: { name: 'Saltmarsh Point', kind: 'The coast', poly: [[0, 0], [372, 0], [352, 210], [384, 400], [336, 640], [0, 640]] },
  mill: { name: 'Millrace', kind: 'The mill town', poly: [[372, 0], [640, 0], [668, 260], [626, 452], [662, 640], [336, 640], [384, 400], [352, 210]] },
  dry: { name: 'Dry Wash', kind: 'The desert', poly: [[640, 0], [1000, 0], [1000, 640], [662, 640], [626, 452], [668, 260]] },
};
// road nodes: junctions, and the turf (if any) that sits on each
export const NODES = {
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
};
export const ROADS = [['hq', 's2'], ['s2', 's3'], ['s2', 's6'], ['hq', 's4'], ['hq', 's5'], ['s4', 's5'], ['s3', 's6'], ['s6', 'm3'], ['hq', 'm1'], ['s5', 'm2'], ['m1', 'm2'], ['m1', 'm3'], ['m3', 'm4'], ['m2', 'm5'], ['m5', 'm4'], ['m5', 'd1'], ['m2', 'd5'], ['d5', 'd3'], ['d3', 'd1'], ['d1', 'd2'], ['d3', 'd4'], ['d4', 'd2'], ['m4', 'd2']];

// who holds what at the start (Gull Street, Kiln Street or Route 9 flips when you take it in the slice)
export const OWNER = { s2: 'dk', s3: 'dk', s6: 'dk', m4: 'dk', s4: 'bf', s5: 'bf', m2: 'bf', m1: 'ic', m3: 'ic', m5: 'ic', d1: 'mv', d2: 'mv', d3: 'mv', d4: 'mv', d5: 'mv' };
// influence 0..100 on each turf (held turf decays; it can be lost while you ride elsewhere)
export const INFLUENCE = { s2: 74, s3: 88, s6: 61, m4: 52, s4: 82, s5: 47, m2: 63, m1: 79, m3: 70, m5: 58, d1: 84, d2: 66, d3: 90, d4: 57, d5: 72 };
export const turfIds = Object.keys(OWNER);

// the live counter-attack: a rival club hitting a turf you hold
export const ATTACK = { turf: 'm2', club: 'ic', hold: 72, crew: 3 };

// objectives along the roads (jobs, races, encounters), and the turf fight itself
export const OBJECTIVES = [
  { id: 'war', kind: 'Turf War', icon: 'flag', title: 'Take {turf}', sub: '{club} hold it. Hop off in the ring and take the corner.', at: 'slice', reward: 'Turf + 120 pts', live: true },
  { id: 'def', kind: 'Defend', icon: 'shield', title: 'Hold Water Tower', sub: 'Ironworks Crows are hitting it. Get there before the clock runs out, or it flips.', at: 'm2', reward: 'Keep the turf', urgent: true },
  { id: 'race', kind: 'Race', icon: 'flagcheck', title: 'Bluff Road sprint', sub: '$redline (Low Tide) called you out: 2.4 km, coast road, first to the lookout.', at: 's5', reward: '+15 influence on Bluff Road', from: 'hq' },
  { id: 'job', kind: 'Job', icon: 'crate', title: 'Parts run', sub: 'Pick up a crate of carbs at the Marina fuel dock and bring it to the clubhouse. Dockside riders patrol the pier.', at: 's3', reward: '+40 pts · +8 influence in Saltmarsh', from: 's3' },
  { id: 'enc', kind: 'Encounter', icon: 'alert', title: 'Checkpoint on Dam Road', sub: 'Mesa Vultures stop every bike on the spillway. Ride through it, or fight.', at: 'd2', reward: '+10 influence in Dry Wash' },
];
// the junction staged on the slice road (the slice has one road; #20 builds the real road graph)
export const JUNCTION = {
  s: 72, // metres along the slice road
  branches: [
    { dir: 'left', to: '{turf}', note: '{club} turf · Turf War', obj: 'war', eta: '0.4 km' },
    { dir: 'straight', to: 'Bluff Road', note: 'Race · $redline waiting', obj: 'race', eta: '2.4 km' },
    { dir: 'right', to: 'The Marina', note: 'Job · Parts run pickup', obj: 'job', eta: '1.1 km' },
    { dir: 'back', to: 'The clubhouse', note: 'Garage · crew', eta: '0.6 km' },
  ],
};

export const WEEK = { label: 'Week 50', day: 'Thu', ends: '2 days 9 h' };

// the Burner's market app (decision C on #7: same listings as the website Store). Sample prices, nothing for sale.
export const LISTINGS = [
  { n: 449, price: 1250, where: 's2', seller: 'tankslapper' },
  { n: 4921, price: 980, where: 'm4', seller: 'oilspot' },
  { n: 4460, price: 760, where: 'd5', seller: null },
  { n: 2177, price: 185, where: 's6', seller: 'kickstand' },
  { n: 3101, price: 160, where: 'm1', seller: 'crosswind' },
  { n: 812, price: 149, where: 'd1', seller: 'nightowl' },
];
export const FLOOR = 145;

// crew chat on the Burner (sample)
export const CHAT = [
  { from: '#3330', text: 'Crows rolled up on Water Tower. Three bikes.' },
  { from: '#5132', text: 'Want us to peel off?' },
  { from: 'you', text: 'Gull Street first. Then the tower.' },
];

// input bindings: keyboard, gamepad (generic: buttons by position, no console names) and touch
export const ACTIONS = {
  gas: { label: 'Throttle', key: ['W'], pad: ['RT'], touch: 'Right thumb up' },
  brake: { label: 'Brake', key: ['S'], pad: ['LT'], touch: 'Right thumb down' },
  steer: { label: 'Steer', key: ['A', 'D'], pad: ['LS'], touch: 'Left thumb' },
  boost: { label: 'Boost', key: ['Shift'], pad: ['LB'], touch: 'Boost' },
  hop: { label: 'Hop on / off', key: ['E'], pad: ['north'], touch: 'Hop' },
  swing: { label: 'Swing', key: ['Space'], pad: ['west'], touch: 'Swing' },
  confirm: { label: 'Select', key: ['Enter'], pad: ['south'], touch: 'Tap' },
  back: { label: 'Back', key: ['Esc'], pad: ['east'], touch: 'Back' },
  map: { label: 'Map', key: ['M'], pad: ['view'], touch: 'Map' },
  phone: { label: 'Burner', key: ['P'], pad: ['DU'], touch: 'Phone' },
  crew: { label: 'Crew', key: ['C'], pad: ['DL'], touch: 'Crew' },
  jobs: { label: 'Objectives', key: ['O'], pad: ['DR'], touch: 'Jobs' },
  garage: { label: 'Garage', key: ['G'], pad: ['DD'], touch: 'Garage' },
  call: { label: 'Rally the crew', key: ['Q'], pad: ['RB'], touch: 'Rally' },
  pause: { label: 'Pause', key: ['Esc'], pad: ['menu'], touch: 'Pause' },
  left: { label: 'Take the left', key: ['A'], pad: ['LS←'], touch: 'Steer left' },
  right: { label: 'Take the right', key: ['D'], pad: ['LS→'], touch: 'Steer right' },
  straight: { label: 'Go straight', key: ['W'], pad: ['LS↑'], touch: 'Hold straight' },
  turnback: { label: 'Turn back', key: ['S'], pad: ['LS↓'], touch: 'Brake and turn' },
  tabL: { label: 'Previous tab', key: ['Q'], pad: ['LB'], touch: 'Swipe' },
  tabR: { label: 'Next tab', key: ['E'], pad: ['RB'], touch: 'Swipe' },
};
