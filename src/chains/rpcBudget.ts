/**
 * A per-second spending limit for metered RPC providers.
 *
 * Alchemy's free plan allows a fixed number of compute units per second and
 * refuses the rest. One portfolio refresh sends a few hundred reads within a
 * second or two, which is several times that allowance, so a share of every
 * refresh was refused and Alchemy's "requests were rate limited" emails
 * followed. A request that would go over the allowance is now sent to the
 * chain's next endpoint without being attempted, so it costs no time and
 * draws no refusal.
 *
 * The count is kept per server instance. Several instances running at once
 * each spend their own allowance, so the default leaves headroom under the
 * plan's limit; set ALCHEMY_CU_PER_SECOND to match a larger plan.
 */

const DEFAULT_CU_PER_SECOND = 300;
const configured = Number(process.env.ALCHEMY_CU_PER_SECOND);
export const ALCHEMY_CU_PER_SECOND = Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_CU_PER_SECOND;

// Rounded up from Alchemy's published compute-unit costs; unknown methods are charged as a call
const COST: Record<string, number> = {
  eth_blockNumber: 10, eth_chainId: 0, eth_getBalance: 20, eth_getCode: 20, eth_getStorageAt: 20,
  eth_getTransactionCount: 26, eth_call: 26, eth_getLogs: 75,
};
const DEFAULT_COST = 26;

export const isMetered = (url: string) => /\.alchemy\.com\//.test(url);

export function costOf(payload: { method: string } | { method: string }[]): number {
  return (Array.isArray(payload) ? payload : [payload]).reduce((total, p) => total + (COST[p.method] ?? DEFAULT_COST), 0);
}

interface Bucket { units: number; at: number }

export class RateBudget {
  readonly #perSecond: number;
  readonly #buckets = new Map<string, Bucket>();

  constructor(perSecond: number) {
    this.#perSecond = perSecond;
  }

  /**
   * Spends `cost` from the key's allowance and returns true, or returns false
   * and spends nothing. A request larger than a whole second's allowance is
   * let through when the allowance is full, so it is never refused forever.
   */
  take(key: string, cost: number, now = Date.now()): boolean {
    const b = this.#buckets.get(key) ?? { units: this.#perSecond, at: now };
    b.units = Math.min(this.#perSecond, b.units + ((now - b.at) / 1000) * this.#perSecond);
    b.at = now;
    this.#buckets.set(key, b);
    if (cost > b.units && b.units < this.#perSecond) return false;
    b.units -= cost;
    return true;
  }
}
