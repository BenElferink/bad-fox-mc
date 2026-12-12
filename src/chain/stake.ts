// Stake keys: a player is one stake key, whichever of its addresses a wallet hands us.
// Address header (CIP-19): high nibble = type, low nibble = network (1 = mainnet).
import { bech32Decode, bech32Encode } from './bech32.js';
import { CborError, decodeCbor, hexToBytes } from './cbor.js';

const MAINNET = 1;

/** The reward (stake) address bytes for an address: itself if it is one, the stake part of a base address, else null. */
export function stakeAddressBytes(addr: Uint8Array): Uint8Array | null {
  if (!addr.length) return null;
  const type = addr[0] >> 4;
  const net = addr[0] & 0x0f;
  // 14 = reward address, key credential; 15 = reward address, script credential
  if ((type === 14 || type === 15) && addr.length === 29) return addr;
  // 0..3 = base addresses: payment credential (28 bytes), then stake credential (28 bytes).
  // Bit 0 of the type marks a script payment credential, bit 1 a script stake credential:
  // 0 key/key, 1 script/key, 2 key/script, 3 script/script
  if (type <= 3 && addr.length === 57) {
    const out = new Uint8Array(29);
    out[0] = ((type & 2 ? 15 : 14) << 4) | net;
    out.set(addr.subarray(29, 57), 1);
    return out;
  }
  return null; // enterprise, pointer and Byron addresses carry no stake key
}

export function stakeKeyOfBytes(addr: Uint8Array): string | null {
  const s = stakeAddressBytes(addr);
  if (!s) return null;
  return bech32Encode((s[0] & 0x0f) === MAINNET ? 'stake' : 'stake_test', s);
}

/**
 * A CIP-30 wallet's address as it comes back from getRewardAddresses / getUsedAddresses: raw bytes as hex per the
 * spec, though some wallets CBOR-wrap them or hand back bech32. Returns the stake key, or null.
 */
export function stakeKeyOfWalletAddress(addr: string): string | null {
  if (!addr) return null;
  const asBech32 = bech32Decode(addr);
  if (asBech32) return stakeKeyOfBytes(asBech32.bytes);
  let bytes: Uint8Array;
  try {
    bytes = hexToBytes(addr);
  } catch {
    return null;
  }
  // a CBOR byte string (major type 2) of a plausible address length
  if (bytes.length > 2 && bytes[0] >> 5 === 2) {
    try {
      const inner = decodeCbor(bytes);
      if (inner instanceof Uint8Array) bytes = inner;
    } catch (e) {
      if (!(e instanceof CborError)) throw e;
    }
  }
  return stakeKeyOfBytes(bytes);
}

/** Validates a mainnet stake key (`stake1…`, key or script credential); returns it lowercased, or null. */
export function parseStakeKey(input: string | null | undefined): string | null {
  if (!input || input.length > 120) return null;
  const d = bech32Decode(input.trim());
  if (!d || d.hrp !== 'stake' || d.bytes.length !== 29) return null;
  if (d.bytes[0] !== 0xe1 && d.bytes[0] !== 0xf1) return null;
  return input.trim().toLowerCase();
}

/** `stake1u8…x9qa`: the display fallback when a stake key holds no ADA Handle. */
export const shortStakeKey = (stake: string) => (stake.length > 16 ? `${stake.slice(0, 9)}…${stake.slice(-4)}` : stake);
