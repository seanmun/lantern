import { HEX_ADDRESS } from '@/config/hex';
import { fetchBlockscoutTokens } from '@/chains/blockscout';
import { mapLimit, openDb, retry, sleep } from './lib';

/**
 * Step 3b: the other tokens in the claim wallets behind Bitcoin addresses that
 * still hold bitcoin, on Ethereum and on PulseChain.
 *
 * Found the way the portfolio finds them: each chain's Blockscout explorer
 * lists the wallet's tokens, and the same filters drop tokens flagged as
 * scams, mass airdrops that never got listed, and names that advertise a site.
 *
 * A token is only worth something here if it has a real market:
 *  - listed with a market cap (the Ethereum explorer carries a CoinGecko rate
 *    and a circulating market cap for it): that rate. A rate without a market
 *    cap is how CoinGecko shows tokens whose supply nobody has verified, and
 *    those are not trusted;
 *  - otherwise, and for every token on PulseChain: the price in its deepest
 *    DEX pool, if the pool holds at least MIN_LIQUIDITY_USD, and a wallet's
 *    holding is never valued above what that pool holds. That stops a thin
 *    pool with an absurd price from inventing millions.
 * HEX, and the three stablecoins step 3 already counts, are left out.
 *
 * Resumable: a wallet scanned in the last MAX_STALE_DAYS days is skipped.
 */

export const MIN_LIQUIDITY_USD = 1_000;
const MAX_STALE_DAYS = 7;
const HEADERS = { Accept: 'application/json', 'User-Agent': 'hex-claim-study/1.0' };
const ALREADY_COUNTED: Record<string, string[]> = {
  ethereum: [HEX_ADDRESS, '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', '0xdAC17F958D2ee523a2206206994597C13D831ec7', '0x6B175474E89094C44Da98b954EedeAC495271d0F'],
  pulsechain: [HEX_ADDRESS],
};
const CHAINS = ['ethereum', 'pulsechain'] as const;
const GAP_MS = 450; // Ethereum's explorer allows 180 requests a minute

const LISTED_SQL = `(t.chain = 'ethereum' AND t.rate IS NOT NULL AND t.mcap > 0)`;

/** A holding's USD value: the listed rate, or the DEX price capped at the pool's depth. Null when the token has no market. */
export const VALUE_SQL = `CASE
  WHEN ${LISTED_SQL} THEN CAST(t.raw AS REAL) / pow(10, t.decimals) * t.rate
  WHEN p.price IS NOT NULL THEN MIN(CAST(t.raw AS REAL) / pow(10, t.decimals) * p.price, p.liquidity)
  END`;

interface Pair {
  baseToken: { address: string };
  quoteToken: { address: string };
  priceUsd?: string;
  priceNative?: string; // base priced in quote
  liquidity?: { usd?: number };
}

const REFINE_ABOVE_USD = 50;

async function dexPairs(path: string): Promise<Pair[]> {
  return retry('DEX prices', async () => {
    const res = await fetch(`https://api.dexscreener.com/${path}`, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`dexscreener ${res.status}`);
    return ((await res.json()) ?? []) as Pair[];
  });
}

/**
 * Deepest pool per token, counting pools where the token is either side.
 * `size` tokens per request. A request returns at most 30 pools in all, so a
 * batch of 30 says which tokens trade but not how deep their best pool is;
 * tokens that matter are asked for again one at a time (size 1), which lists
 * all of a token's pools.
 */
async function dexPrices(chain: string, addresses: string[], size: 1 | 30, save: (token: string, price: number, liquidity: number) => void) {
  const wanted = new Set(addresses);
  for (let i = 0; i < addresses.length; i += size) {
    const batch = addresses.slice(i, i + size);
    const pairs = await dexPairs(size === 1 ? `token-pairs/v1/${chain}/${batch[0]}` : `tokens/v1/${chain}/${batch.join(',')}`);
    const best = new Map<string, { price: number; liquidity: number }>();
    for (const pair of pairs) {
      const liquidity = pair.liquidity?.usd ?? 0;
      const baseUsd = Number(pair.priceUsd);
      if (!(baseUsd > 0) || liquidity < MIN_LIQUIDITY_USD) continue;
      const sides: [string, number][] = [[pair.baseToken.address.toLowerCase(), baseUsd]];
      const baseInQuote = Number(pair.priceNative);
      if (baseInQuote > 0) sides.push([pair.quoteToken.address.toLowerCase(), baseUsd / baseInQuote]);
      for (const [token, price] of sides) {
        if (wanted.has(token) && liquidity > (best.get(token)?.liquidity ?? 0)) best.set(token, { price, liquidity });
      }
    }
    for (const [token, { price, liquidity }] of best) save(token, price, liquidity);
    if ((i / size) % 50 === 49) console.log(`  ${chain}: priced ${(i + size).toLocaleString()} / ${addresses.length.toLocaleString()} tokens`);
    await sleep(250); // DexScreener allows 300 requests a minute
  }
}

export async function tokens(force = false) {
  const db = openDb();
  const cutoff = force ? Date.now() : Date.now() - MAX_STALE_DAYS * 86_400_000;
  const wallets = (db.prepare(`
    SELECT DISTINCT c.eth_address AS address FROM claims c JOIN btc_balances b ON b.address = c.btc_address
    LEFT JOIN btc_balances alt ON alt.address = c.btc_address_alt
    WHERE CAST(b.funded_sats AS INTEGER) - CAST(b.spent_sats AS INTEGER)
        + COALESCE(CAST(alt.funded_sats AS INTEGER) - CAST(alt.spent_sats AS INTEGER), 0) > 0`).all() as { address: string }[]).map((r) => r.address);
  console.log(`Claim wallets behind addresses that still hold bitcoin: ${wallets.length.toLocaleString()}`);

  const clear = db.prepare('DELETE FROM wallet_tokens WHERE chain = ? AND address = ?');
  const insert = db.prepare('INSERT OR REPLACE INTO wallet_tokens (chain, address, token, symbol, decimals, raw, rate, mcap) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const done = db.prepare('INSERT OR REPLACE INTO wallet_tokens_done (chain, address, fetched_at) VALUES (?, ?, ?)');

  for (const chain of CHAINS) {
    const skip = new Set(ALREADY_COUNTED[chain].map((a) => a.toLowerCase()));
    const fresh = new Set((db.prepare('SELECT address FROM wallet_tokens_done WHERE chain = ? AND fetched_at >= ?').all(chain, cutoff) as { address: string }[]).map((r) => r.address));
    const todo = wallets.filter((w) => !fresh.has(w));
    console.log(`${chain}: ${todo.length.toLocaleString()} wallets to scan`);
    let scanned = 0, failed = 0, slot = Date.now();
    await mapLimit(todo, 3, async (wallet) => {
      try {
        // One request every GAP_MS across the workers
        slot = Math.max(slot + GAP_MS, Date.now());
        await sleep(slot - Date.now());
        const found = await retry(`${chain} tokens`, () => fetchBlockscoutTokens(chain, wallet), 4);
        db.exec('BEGIN');
        clear.run(chain, wallet);
        for (const t of found) {
          if (skip.has(t.address.toLowerCase()) || !(t.decimals >= 0 && t.decimals <= 36)) continue;
          insert.run(chain, wallet, t.address.toLowerCase(), t.symbol.slice(0, 40), t.decimals, t.rawBalance.toString(), t.exchangeRate ?? null, t.marketCap ?? null);
        }
        done.run(chain, wallet, Date.now());
        db.exec('COMMIT');
      } catch (error) {
        failed++;
        console.warn(`  a ${chain} wallet could not be scanned (${error instanceof Error ? error.message.slice(0, 80) : error})`);
      }
      if (++scanned % 200 === 0) console.log(`  ${chain}: ${scanned.toLocaleString()} / ${todo.length.toLocaleString()}`);
    });
    if (failed) console.warn(`${chain}: ${failed} wallets failed; rerun this step to retry them.`);

    // DEX prices for everything not valued at a listed rate
    const unpriced = (db.prepare(`SELECT DISTINCT t.token AS token FROM wallet_tokens t WHERE t.chain = ? AND NOT COALESCE(${LISTED_SQL}, 0)`).all(chain) as { token: string }[]).map((r) => r.token);
    console.log(`${chain}: ${unpriced.length.toLocaleString()} tokens to price on DEXes`);
    db.prepare('DELETE FROM token_prices WHERE chain = ?').run(chain);
    const savePrice = db.prepare('INSERT OR REPLACE INTO token_prices (chain, token, price, liquidity, fetched_at) VALUES (?, ?, ?, ?, ?)');
    await dexPrices(chain, unpriced, 30, (token, price, liquidity) => savePrice.run(chain, token, price, liquidity, Date.now()));

    // Ask again, one at a time, for tokens where the pool's depth decides the value,
    // and for tokens the explorer has a rate for that the batches did not return
    const refine = (db.prepare(`
      SELECT t.token AS token FROM wallet_tokens t LEFT JOIN token_prices p ON p.chain = t.chain AND p.token = t.token
      WHERE t.chain = ? AND NOT COALESCE(${LISTED_SQL}, 0)
      GROUP BY t.token
      HAVING MAX(CAST(t.raw AS REAL) / pow(10, t.decimals) * p.price) >= ${REFINE_ABOVE_USD} OR (MAX(p.price) IS NULL AND MAX(t.rate) IS NOT NULL)`).all(chain) as { token: string }[]).map((r) => r.token);
    console.log(`${chain}: ${refine.length.toLocaleString()} tokens to price one at a time`);
    await dexPrices(chain, refine, 1, (token, price, liquidity) => savePrice.run(chain, token, price, liquidity, Date.now()));

    // For checking the result by eye: totals per token, never per wallet
    const top = db.prepare(`
      SELECT t.symbol AS symbol, COUNT(*) AS wallets, SUM(${VALUE_SQL}) AS usd, MAX(COALESCE(${LISTED_SQL}, 0)) AS listed
      FROM wallet_tokens t LEFT JOIN token_prices p ON p.chain = t.chain AND p.token = t.token
      WHERE t.chain = ? GROUP BY t.token ORDER BY usd DESC LIMIT 15`).all(chain) as { symbol: string; wallets: number; usd: number | null; listed: number }[];
    console.log(`${chain}: largest tokens across these wallets`);
    for (const t of top) console.log(`  ${t.symbol.padEnd(14)} ${String(t.wallets).padStart(5)} wallets  $${Math.round(t.usd ?? 0).toLocaleString('en-US').padStart(14)}  ${t.listed ? 'listed' : 'DEX price, capped at pool depth'}`);
  }
}
