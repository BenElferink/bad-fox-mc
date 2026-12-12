// Which assets are Bad Foxes, and which one is the holder's ADA Handle.
import { bytesToHex, decodeCbor, hexToBytes, type Cbor } from './cbor.js';

export const FOX_POLICY = '8804474d85430846883b804375b26b17c563df2338ea9b46652c3164';
export const FOX_COUNT = 6000;
/** ADA Handle policy (handle.me). Names are either plain (CIP-25) or CIP-68 user tokens. */
export const HANDLE_POLICY = 'f0ff48bbb7bbe9d59a40f1ce90e9e9d0ff5002ec48f232b49ca0fb9a';
const CIP68_USER = '000de140'; // label 222: the token a holder owns
const HANDLE_NAME = /^[a-z0-9_.@-]{1,28}$/;

export interface Unit {
  /** policy id + asset name, hex */
  unit: string;
  quantity: string | number | bigint;
}

const positive = (q: Unit['quantity']) => {
  try {
    return BigInt(q) > 0n;
  } catch {
    return false;
  }
};

const ascii = (hex: string) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(hexToBytes(hex));
  } catch {
    return null;
  }
};

/** Fox number (1…6000) for an asset name in hex (`BadFox0042`), else null. */
export function foxIdOfAssetName(nameHex: string): number | null {
  const m = /^BadFox(\d{4})$/.exec(ascii(nameHex) ?? '');
  if (!m) return null;
  const n = Number(m[1]);
  return n >= 1 && n <= FOX_COUNT ? n : null;
}

/** Fox numbers held among the units, sorted and unique. */
export function foxesOfUnits(units: Unit[]): number[] {
  const ids = new Set<number>();
  for (const u of units) {
    if (!u.unit.toLowerCase().startsWith(FOX_POLICY) || !positive(u.quantity)) continue;
    const id = foxIdOfAssetName(u.unit.slice(FOX_POLICY.length));
    if (id) ids.add(id);
  }
  return [...ids].sort((a, b) => a - b);
}

/** The holder's ADA Handle (`$name`): the shortest one held, ties alphabetical, as ada-drop picks it. Else null. */
export function handleOfUnits(units: Unit[]): string | null {
  const names: string[] = [];
  for (const u of units) {
    const unit = u.unit.toLowerCase();
    if (!unit.startsWith(HANDLE_POLICY) || !positive(u.quantity)) continue;
    let name = unit.slice(HANDLE_POLICY.length);
    if (name.startsWith(CIP68_USER)) name = name.slice(CIP68_USER.length);
    const s = ascii(name);
    // CIP-68 reference tokens (label 100) and other labelled tokens don't decode to a valid handle name
    if (s && HANDLE_NAME.test(s)) names.push(s);
  }
  names.sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
  return names.length ? `$${names[0]}` : null;
}

/** Units in a decoded Value (`coin | [coin, {policy: {name: quantity}}]`). */
function unitsOfDecodedValue(v: Cbor): Unit[] {
  if (!Array.isArray(v) || !(v[1] instanceof Map)) return [];
  const out: Unit[] = [];
  for (const [policy, assets] of v[1]) {
    if (!(policy instanceof Uint8Array) || !(assets instanceof Map)) continue;
    for (const [name, qty] of assets) {
      if (!(name instanceof Uint8Array) || (typeof qty !== 'number' && typeof qty !== 'bigint')) continue;
      out.push({ unit: bytesToHex(policy) + bytesToHex(name), quantity: qty });
    }
  }
  return out;
}

/** Units in a CIP-30 Value, from its CBOR hex (`api.getBalance()`). */
export const unitsOfValue = (valueHex: string): Unit[] => unitsOfDecodedValue(decodeCbor(valueHex));

/**
 * The address and units of a transaction output, from its CBOR: a legacy array `[address, value, …]` or a
 * post-Alonzo map `{0: address, 1: value, …}`. Null if it is neither.
 */
export function readTxOut(bytes: Uint8Array): { address: Uint8Array; units: Unit[] } | null {
  const o = decodeCbor(bytes);
  const address = Array.isArray(o) ? o[0] : o instanceof Map ? o.get(0) : undefined;
  const value = Array.isArray(o) ? o[1] : o instanceof Map ? o.get(1) : undefined;
  if (!(address instanceof Uint8Array) || value === undefined) return null;
  return { address, units: unitsOfDecodedValue(value) };
}

/** Fox numbers in a CIP-30 wallet balance (`api.getBalance()`). */
export const foxesInValue = (valueHex: string) => foxesOfUnits(unitsOfValue(valueHex));
