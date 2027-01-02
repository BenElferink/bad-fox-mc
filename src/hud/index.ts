// The HUD's public face (#30): one mount function and one typed state. `/play` imports from here and nothing else.
export { mountHud } from './mount';
export type { HudCommand, HudControl, HudHandle, HudOptions } from './mount';
export type {
  AttackState, Branch, ChatLine, Club, ClubKey, County, CountyNode, CrewKind, CrewMember, Direction, District, GarageState, HeadBar,
  HudState, InputMode, JunctionState, Listing, Markers, MinimapView, Objective, ObjectiveIcon, ObjectiveKind, Phase, Pin, Screen,
} from './state';
export { SCREENS } from './state';
/** sample data: stands in for any game system that does not exist yet, and feeds tests and the preview harness */
export { sampleState, stagedState } from './fixture';
