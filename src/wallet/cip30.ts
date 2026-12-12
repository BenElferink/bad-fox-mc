// CIP-30 wallet connect, read-only: we ask for the wallet's stake key and balance, and never sign or submit anything.
// Ported from the seed prototype's wallet.js.
import { foxesInValue } from '../chain/assets.js';
import { stakeKeyOfWalletAddress } from '../chain/stake.js';

interface Cip30Api {
  getNetworkId(): Promise<number>;
  getRewardAddresses(): Promise<string[]>;
  getUsedAddresses(paginate?: { page: number; limit: number }): Promise<string[]>;
  getChangeAddress(): Promise<string>;
  getBalance(): Promise<string>;
}

interface Cip30Wallet {
  name: string;
  icon?: string;
  enable(): Promise<Cip30Api>;
}

declare global {
  interface Window {
    cardano?: Record<string, unknown>;
  }
}

export interface WalletInfo {
  key: string;
  name: string;
  /** a data: URL, or null (never a remote URL a wallet hands us) */
  icon: string | null;
}

export interface Connected {
  key: string;
  name: string;
  stake: string;
  /** foxes in the connected wallet's own balance: a fallback while the stake key's full holdings can't be read */
  walletFoxes: number[];
}

const isWallet = (w: unknown): w is Cip30Wallet =>
  !!w && typeof w === 'object' && typeof (w as Cip30Wallet).enable === 'function' && typeof (w as Cip30Wallet).name === 'string';

/** The CIP-30 wallets injected into this page (Eternl, Lace, Vespr, Typhon, …), one entry per wallet name. */
export function listWallets(): WalletInfo[] {
  const c = window.cardano ?? {};
  const seen = new Set<string>();
  const out: WalletInfo[] = [];
  for (const key of Object.keys(c)) {
    const w = c[key];
    if (!isWallet(w) || !w.name || seen.has(w.name)) continue;
    seen.add(w.name);
    out.push({ key, name: w.name.slice(0, 40), icon: typeof w.icon === 'string' && /^data:image\/(png|svg\+xml|webp|jpeg|gif);/.test(w.icon) ? w.icon : null });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export class WalletError extends Error {}

export async function connectWallet(key: string): Promise<Connected> {
  const w = window.cardano?.[key];
  if (!isWallet(w)) throw new WalletError('That wallet is no longer available in this browser.');
  let api: Cip30Api;
  try {
    api = await w.enable();
  } catch (e) {
    throw new WalletError(walletMessage(e) ?? 'The wallet refused the connection.');
  }
  if ((await api.getNetworkId()) !== 1) throw new WalletError('Switch the wallet to Cardano mainnet: Bad Fox NFTs live on mainnet.');

  // the stake key: from the reward address, else from the stake part of a base address
  const candidates = [...((await api.getRewardAddresses().catch(() => [])) ?? [])];
  let stake = candidates.map(stakeKeyOfWalletAddress).find(Boolean) ?? null;
  if (!stake) {
    const used = (await api.getUsedAddresses({ page: 0, limit: 5 }).catch(() => [])) ?? [];
    const change = await api.getChangeAddress().catch(() => '');
    stake = [...used, change].map(stakeKeyOfWalletAddress).find(Boolean) ?? null;
  }
  if (!stake?.startsWith('stake1')) throw new WalletError('This wallet has no mainnet stake key. Use a wallet with staking addresses.');

  let walletFoxes: number[] = [];
  try {
    walletFoxes = foxesInValue(await api.getBalance());
  } catch {
    walletFoxes = [];
  }
  return { key, name: w.name.slice(0, 40), stake, walletFoxes };
}

/** CIP-30 errors are `{ code, info }` objects; show their text, never a stack. */
function walletMessage(e: unknown): string | null {
  if (e && typeof e === 'object') {
    const info = (e as { info?: unknown }).info ?? (e as { message?: unknown }).message;
    if (typeof info === 'string' && info.trim()) return info.slice(0, 200);
  }
  return null;
}
