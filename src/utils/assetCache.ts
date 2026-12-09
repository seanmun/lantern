import { Asset } from '@/types';

/**
 * The last balances read for each wallet and chain, kept in this browser.
 *
 * Balances are re-read at most every five minutes. Until then a page reload,
 * or the Refresh button, shows the saved copy instead of asking the chains
 * again, which is what keeps Lantern inside its providers' free allowances.
 * A wallet that has no saved copy (one just added) is always read at once.
 */

export const FRESH_MS = 5 * 60_000;
const KEY = 'lantern.balances.v1';
const MAX_CHARS = 2_000_000; // local storage holds about 5 MB; leave room for everything else

interface Saved { assets: Asset[]; warnings?: string[]; at: number }
type Store = Record<string, Saved>;

const keyOf = (address: string, chain: string) => `${chain}:${address.toLowerCase()}`;

function load(): Store {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Store;
  } catch {
    return {};
  }
}

/** The saved copy for a wallet and chain, if it is still fresh. */
export function freshBalances(address: string, chain: string, now = Date.now()): Saved | null {
  const hit = load()[keyOf(address, chain)];
  return hit && now - hit.at < FRESH_MS && Array.isArray(hit.assets) ? hit : null;
}

export function saveBalances(address: string, chain: string, assets: Asset[], warnings: string[] | undefined, now = Date.now()) {
  if (typeof window === 'undefined') return;
  const store = Object.fromEntries(Object.entries(load()).filter(([, v]) => now - v.at < FRESH_MS));
  store[keyOf(address, chain)] = { assets, warnings, at: now };
  try {
    let text = JSON.stringify(store);
    // Too big to keep (large collections): drop the oldest copies until it fits
    const oldestFirst = Object.entries(store).sort((a, b) => a[1].at - b[1].at).map(([k]) => k);
    while (text.length > MAX_CHARS && oldestFirst.length) {
      delete store[oldestFirst.shift()!];
      text = JSON.stringify(store);
    }
    window.localStorage.setItem(KEY, text);
  } catch {
    // Storage full or unavailable: balances are simply read again next time
  }
}
