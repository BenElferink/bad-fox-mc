// Every place the lab can show: the three district corners, then the county tour.
import { DISTRICTS, type District, type DistrictId } from './corners';
import { SCENES, type SceneId } from './scenes';

export type PlaceId = DistrictId | SceneId;
export const PLACES: Record<PlaceId, District> = { ...DISTRICTS, ...SCENES };
export const CORNER_IDS = Object.keys(DISTRICTS) as DistrictId[];
export const SCENE_IDS = Object.keys(SCENES) as SceneId[];
