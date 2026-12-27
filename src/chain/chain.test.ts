import { describe, expect, it } from 'bun:test';
import { FOX_POLICY, HANDLE_POLICY, foxIdOfAssetName, foxesInValue, foxesOfUnits, handleOfUnits, unitsOfValue } from './assets';
import { bech32Decode, bech32Encode } from './bech32';
import { CborError, bytesToHex, decodeCbor } from './cbor';
import { parseStakeKey, shortStakeKey, stakeKeyOfWalletAddress } from './stake';

const hexAscii = (s: string) => bytesToHex(new TextEncoder().encode(s));
const fox = (n: number) => hexAscii(`BadFox${String(n).padStart(4, '0')}`);

// --- tiny CBOR writer for building wallet balances ---
const head = (mt: number, n: number) => {
  if (n < 24) return [(mt << 5) | n];
  if (n < 256) return [(mt << 5) | 24, n];
  if (n < 65536) return [(mt << 5) | 25, n >> 8, n & 255];
  return [(mt << 5) | 26, (n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const bstr = (hex: string) => [...head(2, hex.length / 2), ...hex.match(/../g)!.map((x) => parseInt(x, 16))];
const uint = (n: number) => head(0, n);
const toHex = (a: number[]) => bytesToHex(Uint8Array.from(a));

/** [coin, {policy: {name: qty}}], definite or indefinite maps (some wallets write indefinite ones) */
function value(coin: number, assets: Record<string, Record<string, number[]>>, indefinite = false) {
  const out = [...head(4, 2), ...uint(coin)];
  const pols = Object.entries(assets);
  out.push(...(indefinite ? [0xbf] : head(5, pols.length)));
  for (const [pol, names] of pols) {
    out.push(...bstr(pol));
    const entries = Object.entries(names);
    out.push(...(indefinite ? [0xbf] : head(5, entries.length)));
    for (const [name, qty] of entries) out.push(...bstr(name), ...qty);
    if (indefinite) out.push(0xff);
  }
  if (indefinite) out.push(0xff);
  return toHex(out);
}

const OTHER_POLICY = 'ab'.repeat(28);

describe('CBOR', () => {
  it('reads integers, strings, arrays and maps', () => {
    expect(decodeCbor('1903e8')).toBe(1000);
    expect(decodeCbor('3863')).toBe(-100);
    expect(decodeCbor('6449455446')).toBe('IETF');
    expect(decodeCbor('83010203')).toEqual([1, 2, 3]);
    expect(decodeCbor('a201020304')).toEqual(new Map([[1, 2], [3, 4]]));
    expect(decodeCbor('f5')).toBe(true);
    expect(decodeCbor('f6')).toBe(null);
  });

  it('keeps 64-bit integers exact as bigint', () => {
    expect(decodeCbor('1bffffffffffffffff')).toBe(18446744073709551615n);
    expect(decodeCbor('1b000000e8d4a51000')).toBe(1_000_000_000_000);
    expect(decodeCbor('c249010000000000000000')).toBe(18446744073709551616n); // tag 2 bignum
  });

  it('reads indefinite-length byte strings, arrays and maps', () => {
    expect(decodeCbor('5f42010243030405ff')).toEqual(Uint8Array.from([1, 2, 3, 4, 5]));
    expect(decodeCbor('9f0102ff')).toEqual([1, 2]);
    expect(decodeCbor('bf616101616202ff')).toEqual(new Map([['a', 1], ['b', 2]]));
  });

  it('unwraps Cardano set tags (258) to arrays', () => {
    expect(decodeCbor('d90102820102')).toEqual([1, 2]);
  });

  it('rejects truncated, trailing and malformed input', () => {
    for (const bad of ['', '1903', '8301', '0102', '5affffffff', 'zz', '1c', 'ff']) {
      expect(() => decodeCbor(bad), bad).toThrow(CborError);
    }
  });

  it('refuses absurd nesting', () => {
    expect(() => decodeCbor('81'.repeat(200) + '01')).toThrow(CborError);
  });
});

describe('fox and handle assets', () => {
  it('maps asset names to fox numbers', () => {
    expect(foxIdOfAssetName(fox(1))).toBe(1);
    expect(foxIdOfAssetName(fox(6000))).toBe(6000);
    expect(foxIdOfAssetName(fox(0))).toBe(null);
    expect(foxIdOfAssetName(fox(6001))).toBe(null);
    expect(foxIdOfAssetName(hexAscii('BadFox042'))).toBe(null);
    expect(foxIdOfAssetName(hexAscii('BadFox00420'))).toBe(null);
    expect(foxIdOfAssetName('ff')).toBe(null);
  });

  it('reads the foxes in a wallet balance (definite and indefinite maps)', () => {
    const assets = {
      [FOX_POLICY]: { [fox(4804)]: uint(1), [fox(77)]: uint(1), [fox(12)]: uint(0) },
      [OTHER_POLICY]: { [fox(5)]: uint(1) }, // same name under another policy is not a fox
    };
    expect(foxesInValue(value(5_000_000, assets))).toEqual([77, 4804]);
    expect(foxesInValue(value(5_000_000, assets, true))).toEqual([77, 4804]);
  });

  it('returns no foxes for an ADA-only balance', () => {
    expect(foxesInValue(toHex(head(0, 2_000_000)))).toEqual([]);
    expect(unitsOfValue(toHex([...head(0, 1_000_000_000)]))).toEqual([]);
  });

  it('reads units with huge quantities', () => {
    const big = [0x1b, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
    const units = unitsOfValue(value(1, { [OTHER_POLICY]: { [hexAscii('COIN')]: big } }));
    expect(units).toEqual([{ unit: OTHER_POLICY + hexAscii('COIN'), quantity: 18446744073709551615n }]);
  });

  it('dedupes and sorts fox units, ignoring zero quantities', () => {
    const units = [
      { unit: FOX_POLICY + fox(9), quantity: '1' },
      { unit: FOX_POLICY + fox(3), quantity: '1' },
      { unit: FOX_POLICY + fox(9), quantity: '1' },
      { unit: FOX_POLICY + fox(4), quantity: '0' },
      { unit: 'lovelace', quantity: '10' },
    ];
    expect(foxesOfUnits(units)).toEqual([3, 9]);
  });

  it('picks the shortest ADA Handle, CIP-25 or CIP-68, ignoring reference tokens', () => {
    const units = [
      { unit: HANDLE_POLICY + hexAscii('longername'), quantity: '1' },
      { unit: HANDLE_POLICY + '000de140' + hexAscii('foxy'), quantity: '1' },
      { unit: HANDLE_POLICY + '000643b0' + hexAscii('ab'), quantity: '1' }, // label 100: the reference token
      { unit: HANDLE_POLICY + hexAscii('zzzz'), quantity: '1' },
      { unit: OTHER_POLICY + hexAscii('a'), quantity: '1' },
    ];
    expect(handleOfUnits(units)).toBe('$foxy');
    expect(handleOfUnits([])).toBe(null);
    expect(handleOfUnits([{ unit: HANDLE_POLICY + hexAscii('<b>x</b>'), quantity: '1' }])).toBe(null);
  });
});

// CIP-19 test vectors (public): stake key hash 337b62cf…c47251
const STAKE_HASH = '337b62cfff6403a06a3acbc34f8c46003c69fe79a3628cefa9c47251';
const PAY_HASH = '9493315cd92eb5d8c4304e67b7e16ae36d61d34502694657811a2c8e';
const STAKE = 'stake1uyehkck0lajq8gr28t9uxnuvgcqrc6070x3k9r8048z8y5gh6ffgw';

describe('bech32 and stake keys', () => {
  it('round-trips bech32', () => {
    const bytes = Uint8Array.from([0xe1, ...STAKE_HASH.match(/../g)!.map((x) => parseInt(x, 16))]);
    expect(bech32Encode('stake', bytes)).toBe(STAKE);
    expect(bech32Decode(STAKE)).toEqual({ hrp: 'stake', bytes });
    expect(bech32Decode(STAKE.toUpperCase())?.hrp).toBe('stake');
    expect(bech32Decode(STAKE.slice(0, -1) + 'q')).toBe(null); // bad checksum
    expect(bech32Decode('Stake1uyehkck0lajq8gr28t9uxnuvgcqrc6070x3k9r8048z8y5gh6ffgw')).toBe(null); // mixed case
  });

  it('finds the stake key of a reward address, raw or CBOR-wrapped', () => {
    expect(stakeKeyOfWalletAddress('e1' + STAKE_HASH)).toBe(STAKE);
    expect(stakeKeyOfWalletAddress('581d' + 'e1' + STAKE_HASH)).toBe(STAKE);
    expect(stakeKeyOfWalletAddress(STAKE)).toBe(STAKE);
    expect(stakeKeyOfWalletAddress('e0' + STAKE_HASH)).toMatch(/^stake_test1/);
  });

  it('finds the stake key of a base address, and none for an enterprise address', () => {
    expect(stakeKeyOfWalletAddress('01' + PAY_HASH + STAKE_HASH)).toBe(STAKE);
    // CIP-19: type 1 = script payment, key stake (e1); type 2 = key payment, script stake (f1); type 3 = both scripts
    const SCRIPT_STAKE = bech32Encode('stake', Uint8Array.from([0xf1, ...STAKE_HASH.match(/../g)!.map((x) => parseInt(x, 16))]));
    expect(stakeKeyOfWalletAddress('11' + PAY_HASH + STAKE_HASH)).toBe(STAKE);
    expect(stakeKeyOfWalletAddress('21' + PAY_HASH + STAKE_HASH)).toBe(SCRIPT_STAKE);
    expect(stakeKeyOfWalletAddress('31' + PAY_HASH + STAKE_HASH)).toBe(SCRIPT_STAKE);
    expect(parseStakeKey(SCRIPT_STAKE)).toBe(SCRIPT_STAKE);
    expect(stakeKeyOfWalletAddress('61' + PAY_HASH)).toBe(null);
    expect(stakeKeyOfWalletAddress('nothex')).toBe(null);
    expect(stakeKeyOfWalletAddress('')).toBe(null);
  });

  it('accepts only mainnet stake keys', () => {
    expect(parseStakeKey(STAKE)).toBe(STAKE);
    expect(parseStakeKey(STAKE.toUpperCase())).toBe(STAKE);
    expect(parseStakeKey(stakeKeyOfWalletAddress('e0' + STAKE_HASH))).toBe(null);
    expect(parseStakeKey('addr1qx2fxv2umyhttkxyxp8x0dlpdt3k6cwng5pxj3jhsydzer3n0d3vllmyqwsx5wktcd8cc3sq835lu7drv2xwl2wywfgse35a3x')).toBe(null);
    expect(parseStakeKey('stake1')).toBe(null);
    expect(parseStakeKey(null)).toBe(null);
    expect(shortStakeKey(STAKE)).toBe('stake1uye…ffgw');
  });
});
