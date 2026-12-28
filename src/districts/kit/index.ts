// Every kit there is, by id: what a layout's `kit` names. A district adds its own by registering them here.
import { BUILDINGS } from './buildings';
import { HARBOUR } from './harbour';
import { THINGS } from './gear';
import type { Kit } from './kit';
import { PLANTS } from './plants';
import { STREET } from './street';
import { VEHICLES } from './vehicles';

export const KITS: ReadonlyMap<string, Kit> = new Map([...BUILDINGS, ...HARBOUR, ...STREET, ...PLANTS, ...VEHICLES, ...THINGS].map((k) => [k.id, k]));
export function kitOf(id: string): Kit {
  const k = KITS.get(id);
  if (!k) throw new Error(`no kit "${id}": ${[...KITS.keys()].join(', ')}`);
  return k;
}
