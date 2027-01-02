// The one typed state the HUD reads (#30). The game (engine, turf, combat, objectives) fills it every frame; the HUD
// only draws it. Until a system exists, `fixture.ts` stands in for it, so each can plug in on its own.

export type ClubKey = string;
export interface Club { name: string; short: string; color: string; me?: boolean }

/** every screen of the Club Burner direction: four on the road, six on the Burner or the pause patch */
export type Screen = 'ride' | 'junction' | 'turf' | 'alert' | 'map' | 'jobs' | 'crew' | 'burner' | 'garage' | 'pause';
export const SCREENS: readonly Screen[] = ['ride', 'junction', 'turf', 'alert', 'map', 'jobs', 'crew', 'burner', 'garage', 'pause'];
export const ROAD_SCREENS: readonly Screen[] = ['ride', 'junction', 'turf', 'alert'];
/** the Burner's own apps, in dock order (pause is the Settings app) */
export const BURNER_APPS: readonly Screen[] = ['map', 'jobs', 'crew', 'burner', 'garage', 'pause'];

export type InputMode = 'kb' | 'pad' | 'touch';
export type Phase = 'ride' | 'turf' | 'fight' | 'taken';
export type Direction = 'left' | 'straight' | 'right' | 'back';

// ---------- the county (static geometry for the Burner's map) ----------
export interface District { name: string; kind: string; poly: [number, number][] }
export interface CountyNode { x: number; y: number; name: string; what?: string; home?: boolean; district: string }
export interface County {
  /** map space, e.g. 1000 x 640 */
  size: [number, number];
  districts: Record<string, District>;
  nodes: Record<string, CountyNode>;
  roads: [string, string][];
  /** the turfs, in map order */
  turfs: string[];
}

// ---------- the crew ----------
export type CrewKind = 'own' | 'prospect' | 'guest';
export interface CrewMember {
  /** the fox's token number */
  n: number;
  kind: CrewKind;
  you: boolean;
  /** 0..100 */
  hp: number;
  down: boolean;
  mounted: boolean;
  weapon?: string;
}

// ---------- objectives, alerts, junctions ----------
export type ObjectiveKind = 'Turf War' | 'Defend' | 'Race' | 'Job' | 'Encounter';
export type ObjectiveIcon = 'flag' | 'shield' | 'flagcheck' | 'crate' | 'alert';
export interface Objective {
  id: string;
  kind: ObjectiveKind;
  icon: ObjectiveIcon;
  /** text may carry {turf} and {club}, filled from the live turf and rival */
  title: string;
  sub: string;
  /** the county node it sits on, or 'slice' for the fight in front of you */
  at: string;
  reward: string;
  live?: boolean;
  urgent?: boolean;
}
export interface Branch { dir: Direction; to: string; note: string; eta: string; objective?: string }
export interface JunctionState { branches: Branch[] }
export interface AttackState { turf: string; club: ClubKey; crew: number; /** seconds left to hold */ left: number }
export interface ChatLine { from: string; text: string }
/** a lock-screen note on the Burner when it buzzes. The game writes the words; the HUD only lays them out. */
export interface Note {
  from: string;
  /** a swatch beside the sender (a club colour) */
  color?: string;
  time: string;
  title?: string;
  text: string;
  /** the attack note: it carries the live "hold for" clock */
  urgent?: boolean;
}
export interface Listing { n: number; price: number; where: string; seller: string | null }

// ---------- garage ----------
export interface GarageState {
  fox: { n: number; skin: string; /** the back weapon's name, or what to say for none */ back: string };
  foxes: number[];
  bikes: string[];
  bike: number;
  /** a line under the bikes (for example that guest bikes stand in until the mint); null for none */
  note: string | null;
  /** the bike in use can swap its traits on the move (the Champ), so the controls list shows the swap */
  traitSwap?: boolean;
}

// ---------- the world, projected for the HUD ----------
/** a world point already projected to HUD pixels (stage space); `on` is false when it is off screen */
export interface Pin { x: number; y: number; on: boolean }
export interface HeadBar { x: number; y: number; on: boolean; hp: number; team: 'crew' | 'rival'; ko: boolean }
export interface Markers {
  /** the pin over the turf you are riding to */
  objective?: Pin;
  /** the control ring over the corner in a fight */
  flag?: Pin;
  /** the road sign at the fork, with a scale from the camera distance */
  junction?: Pin & { scale: number };
  heads: HeadBar[];
}

/** what the minimap draws, all in world metres (x right, z down); heading rotates the map so you ride up */
export interface MinimapView {
  heading: number;
  me: { x: number; z: number };
  /** px per metre */
  scale: number;
  water: { x: number; z: number; s: number }[];
  buildings: { x: number; z: number; hx: number; hz: number; angle: number }[];
  /** the road you ride, as a polyline */
  road: [number, number][];
  /** the stretch of road that is the turf */
  turfRoad: [number, number][];
  /** side roads at the next fork, each a segment */
  branches: [[number, number], [number, number]][];
  ring: { x: number; z: number; r: number };
  units: { x: number; z: number; team: 'crew' | 'rival' }[];
  /** compass bearing (map space) towards an attack elsewhere in the county */
  alertBearing?: number;
}

export interface HudState {
  clock: string;
  week: { label: string; day: string; ends: string };
  player: { handle: string; club: ClubKey };
  clubs: Record<ClubKey, Club>;
  county: County;

  // riding
  speedKmh: number;
  mounted: boolean;
  /** 0..100 */
  hp: number;
  weapon: { label: string; /** 0..5 */ reach: number; speed: number; damage: number };
  district: { key: string; name: string };
  phase: Phase;
  turf: { key: string; name: string; what: string; rival: ClubKey; distM: number; /** 0..1 */ control: number; inRing: { crew: number; rival: number } };
  crew: CrewMember[];
  owners: Record<string, ClubKey>;
  /** 0..100 per turf */
  influence: Record<string, number>;
  /** a rival is hitting a turf you hold; the map keeps showing it while it lasts */
  attack: AttackState | null;
  /** the Burner is buzzing about the attack right now (it settles after a few seconds) */
  buzz: boolean;
  /** what the Burner shows while it buzzes, newest first */
  inbox: Note[];
  junction: JunctionState | null;
  objectives: Objective[];
  chat: ChatLine[];
  listings: Listing[];
  floor: number;
  /** the Backlot's filter chips and the line under the listings (null for none) */
  market: { chips: string[]; note: string | null };
  garage: GarageState;
  /** the node the map's "you are here" arrow sits on */
  here: string;
  markers: Markers;
  minimap: MinimapView | null;
}

// ---------- helpers every view shares ----------
export interface Standing extends Club { key: ClubKey; n: number }
export function standings(s: HudState): Standing[] {
  const count: Record<string, number> = {};
  for (const t of s.county.turfs) { const o = s.owners[t]; if (o) count[o] = (count[o] ?? 0) + 1; }
  return Object.entries(s.clubs)
    .map(([key, c]) => ({ key, ...c, n: count[key] ?? 0 }))
    .sort((a, b) => b.n - a.n || (a.me ? -1 : b.me ? 1 : 0));
}
export const myClub = (s: HudState): ClubKey => s.player.club;
/** a club the state names but does not carry draws without a name, not with a throw inside the game's frame */
const NO_CLUB: Club = { name: '', short: '', color: '#888' };
export const clubOf = (s: HudState, k: ClubKey): Club => s.clubs[k] ?? NO_CLUB;
/** a county node's name, or nothing for a node the state does not carry */
export const nodeName = (s: HudState, k: string): string => s.county.nodes[k]?.name ?? '';
export const rival = (s: HudState): Club => clubOf(s, s.turf.rival);
export const pad4 = (n: number): string => '#' + String(n).padStart(4, '0');
export const mmss = (sec: number): string => `${Math.floor(Math.max(0, sec) / 60)}:${String(Math.floor(Math.max(0, sec) % 60)).padStart(2, '0')}`;
export const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
/** fills {turf} and {club} in objective and branch text */
export const fill = (text: string, s: HudState): string => text.replaceAll('{turf}', () => s.turf.name).replaceAll('{club}', () => rival(s).name);
export const crewLabel = (u: CrewMember): string => (u.you ? 'You' : pad4(u.n));
export const crewState = (u: CrewMember): string => (u.down ? 'Down' : u.mounted ? 'Riding' : 'On foot');

/** which road screen the game is on right now, when nothing from the Burner is open */
export function roadScreen(s: HudState): Screen {
  if (s.attack && s.buzz && s.phase !== 'fight') return 'alert';
  if (s.junction) return 'junction';
  if (s.phase === 'fight' || s.phase === 'taken') return 'turf';
  return 'ride';
}
