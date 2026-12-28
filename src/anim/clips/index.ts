// Every hand-keyed clip, and which baked set it ships in. Retargeted clips (idle, walk, run, hits, knockdowns) come
// from tools/anim/src/sources.json; tools/anim bakes both kinds into the same sets (docs/animations.md).
import type { KeyedClip } from '../keyed';
import { FIGHT_CLIPS, WEAPON_CLASSES, type WeaponClass } from './fight';
import { RIDE_CLIPS } from './ride';

export { FIGHT_CLIPS, RIDE_CLIPS };
export { STYLE_OF_CLASS, type RideStyle } from './ride';
export { WEAPON_CLASSES, TWO_HANDED, SUPPORT_HOLD, classClips, type WeaponClass } from './fight';

/** Baked sets: one GLB per set and gender, loaded when needed (`core` first, a weapon set when a fox draws one). */
export type SetName = 'core' | 'ride' | `weapon_${Exclude<WeaponClass, 'unarmed'>}`;
export const SETS: SetName[] = ['core', 'ride', ...WEAPON_CLASSES.filter((c) => c !== 'unarmed').map((c) => `weapon_${c}` as SetName)];

/** The set a keyed clip ships in: unarmed fighting and the get-ups are core, every weapon class its own set. */
export function setOf(clip: KeyedClip): SetName {
  if (RIDE_CLIPS.includes(clip)) return 'ride';
  const cls = clip.name.split('_')[0] as WeaponClass;
  return WEAPON_CLASSES.includes(cls) && cls !== 'unarmed' ? (`weapon_${cls}` as SetName) : 'core';
}

export const KEYED_CLIPS: KeyedClip[] = [...RIDE_CLIPS, ...FIGHT_CLIPS];
