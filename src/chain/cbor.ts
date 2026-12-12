// A small CBOR reader (RFC 8949), enough for what CIP-30 wallets return: a Value (`coin | [coin, multiasset]`) and
// CBOR-wrapped address bytes. Shared by the browser and the holdings function, so it has no dependencies.

export type Cbor = number | bigint | Uint8Array | string | boolean | null | undefined | Cbor[] | Map<Cbor, Cbor> | { tag: number; value: Cbor };

const MAX_DEPTH = 64;

export class CborError extends Error {}

export function hexToBytes(hex: string): Uint8Array {
  const h = hex.trim();
  if (h.length % 2 || /[^0-9a-f]/i.test(h)) throw new CborError('not a hex string');
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export const bytesToHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Decodes one CBOR item; trailing bytes are an error. Integers past 2^53 come back as bigint. */
export function decodeCbor(input: Uint8Array | string): Cbor {
  const bytes = typeof input === 'string' ? hexToBytes(input) : input;
  let i = 0;

  const need = (n: number) => {
    if (i + n > bytes.length) throw new CborError('truncated CBOR');
  };
  const arg = (ai: number): number | bigint | null => {
    if (ai < 24) return ai;
    if (ai === 24) { need(1); return bytes[i++]; }
    if (ai === 25) { need(2); const v = (bytes[i] << 8) | bytes[i + 1]; i += 2; return v; }
    if (ai === 26) { need(4); const v = ((bytes[i] << 24) >>> 0) + ((bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]); i += 4; return v; }
    if (ai === 27) {
      need(8);
      let v = 0n;
      for (let k = 0; k < 8; k++) v = (v << 8n) | BigInt(bytes[i + k]);
      i += 8;
      return v <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v) : v;
    }
    if (ai === 31) return null; // indefinite length
    throw new CborError('bad CBOR length');
  };
  const count = (v: number | bigint): number => {
    if (typeof v === 'bigint' || v > bytes.length) throw new CborError('CBOR length too large');
    return v;
  };
  const isBreak = () => {
    need(1);
    if (bytes[i] !== 0xff) return false;
    i++;
    return true;
  };

  const read = (depth: number): Cbor => {
    if (depth > MAX_DEPTH) throw new CborError('CBOR nested too deep');
    need(1);
    const b = bytes[i++];
    const mt = b >> 5;
    const ai = b & 31;
    switch (mt) {
      case 0: {
        const v = arg(ai);
        if (v === null) throw new CborError('bad CBOR integer');
        return v;
      }
      case 1: {
        const v = arg(ai);
        if (v === null) throw new CborError('bad CBOR integer');
        const n = -1n - BigInt(v);
        return n >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(n) : n;
      }
      case 2:
      case 3: {
        const len = arg(ai);
        let chunk: Uint8Array;
        if (len === null) {
          const parts: Uint8Array[] = [];
          while (!isBreak()) {
            const p = read(depth + 1);
            if (mt === 2 ? !(p instanceof Uint8Array) : typeof p !== 'string') throw new CborError('bad CBOR chunk');
            parts.push(mt === 2 ? (p as Uint8Array) : new TextEncoder().encode(p as string));
          }
          chunk = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
          let o = 0;
          for (const p of parts) { chunk.set(p, o); o += p.length; }
        } else {
          const n = count(len);
          need(n);
          chunk = bytes.slice(i, i + n);
          i += n;
        }
        return mt === 2 ? chunk : new TextDecoder('utf-8', { fatal: true }).decode(chunk);
      }
      case 4: {
        const len = arg(ai);
        const a: Cbor[] = [];
        if (len === null) while (!isBreak()) a.push(read(depth + 1));
        else for (let k = count(len); k > 0; k--) a.push(read(depth + 1));
        return a;
      }
      case 5: {
        const len = arg(ai);
        const m = new Map<Cbor, Cbor>();
        const entry = () => {
          const key = read(depth + 1);
          m.set(key, read(depth + 1));
        };
        if (len === null) while (!isBreak()) entry();
        else for (let k = count(len); k > 0; k--) entry();
        return m;
      }
      case 6: {
        const tag = arg(ai);
        if (tag === null) throw new CborError('bad CBOR tag');
        const value = read(depth + 1);
        // bignums (tags 2 and 3) become bigint; Cardano sets (258) are plain arrays; other tags are kept
        if ((tag === 2 || tag === 3) && value instanceof Uint8Array) {
          let v = 0n;
          for (const x of value) v = (v << 8n) | BigInt(x);
          return tag === 2 ? v : -1n - v;
        }
        if (tag === 258) return value;
        return { tag: Number(tag), value };
      }
      default: {
        if (ai === 20) return false;
        if (ai === 21) return true;
        if (ai === 22) return null;
        if (ai === 23) return undefined;
        throw new CborError(`unsupported CBOR simple value ${ai}`);
      }
    }
  };

  const out = read(0);
  if (i !== bytes.length) throw new CborError('trailing bytes after CBOR item');
  return out;
}
