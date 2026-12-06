import { btcAddressAlt, openDb, sleep } from './lib';

/**
 * Step 2: what each claimed Bitcoin address holds today.
 *
 * Blockchain.com's multi-address balance endpoint: many addresses per
 * request (legacy, P2SH and bech32 alike), at the one-request-per-ten-seconds
 * pace its documentation asks for. Per-address indexers (mempool.space,
 * blockstream.info) rate-limit a crawl of this size within minutes.
 *
 * Resumable: an address already stored is skipped, so the job can be stopped
 * and restarted. Confirmed coins only.
 */

const ENDPOINT = 'https://blockchain.info/balance';
const HEADERS = { Accept: 'application/json', 'User-Agent': 'hex-claim-study/1.0' };
const BATCH = 150;
const GAP_MS = 10_000;
const MAX_STALE_DAYS = 7;

type Balances = Record<string, { final_balance: number; n_tx: number; total_received: number }>;

async function fetchBatch(addresses: string[]): Promise<Balances> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${ENDPOINT}?active=${addresses.join('|')}`, { headers: HEADERS, signal: AbortSignal.timeout(45_000) });
      if (res.ok) return (await res.json()) as Balances;
      if (attempt >= 6) throw new Error(`blockchain.info ${res.status}`);
      console.warn(`  blockchain.info ${res.status}; waiting before retrying`);
    } catch (error) {
      if (attempt >= 6) throw error;
      console.warn(`  request failed (${error instanceof Error ? error.message : error}); waiting before retrying`);
    }
    await sleep(60_000 * (attempt + 1));
  }
}

export async function bitcoin(force = false) {
  const db = openDb();
  const cutoff = force ? Date.now() : Date.now() - MAX_STALE_DAYS * 86_400_000;
  // Claims collected before the alternate address form was recorded
  const fill = db.prepare('UPDATE claims SET btc_address_alt = ? WHERE tx_hash = ? AND log_index = ?');
  for (const c of db.prepare('SELECT tx_hash, log_index, btc_hash160, flags FROM claims WHERE btc_address_alt IS NULL').all() as { tx_hash: string; log_index: number; btc_hash160: string; flags: number }[]) {
    const alt = btcAddressAlt(c.btc_hash160, c.flags);
    if (alt) fill.run(alt, c.tx_hash, c.log_index);
  }

  const todo = (db.prepare(`
    SELECT a.address FROM (
      SELECT btc_address AS address FROM claims UNION SELECT btc_address_alt FROM claims WHERE btc_address_alt IS NOT NULL
    ) a LEFT JOIN btc_balances b ON b.address = a.address AND b.fetched_at >= ?
    WHERE b.address IS NULL`).all(cutoff) as { address: string }[]).map((r) => r.address);
  console.log(`Bitcoin balances to fetch: ${todo.length.toLocaleString()} (about ${Math.ceil(todo.length / BATCH * GAP_MS / 60_000)} min)`);

  const save = db.prepare(`INSERT OR REPLACE INTO btc_balances (address, funded_sats, spent_sats, tx_count, source, raw, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const started = Date.now();
    const balances = await fetchBatch(batch);
    db.exec('BEGIN');
    for (const address of batch) {
      const b = balances[address];
      if (!b) throw new Error(`No balance returned for ${address}`);
      save.run(address, String(b.total_received), String(b.total_received - b.final_balance), b.n_tx, 'blockchain.info', JSON.stringify(b), Date.now());
    }
    db.exec('COMMIT');
    if ((i / BATCH) % 10 === 9) console.log(`  ${(i + batch.length).toLocaleString()} / ${todo.length.toLocaleString()}`);
    if (i + BATCH < todo.length) await sleep(Math.max(0, GAP_MS - (Date.now() - started)));
  }

  // Sanity: an address held its snapshot amount, so it must have received at least that much
  const short = db.prepare(`
    SELECT COUNT(*) AS n FROM claims c JOIN btc_balances b ON b.address = c.btc_address
    LEFT JOIN btc_balances alt ON alt.address = c.btc_address_alt
    WHERE CAST(b.funded_sats AS INTEGER) + COALESCE(CAST(alt.funded_sats AS INTEGER), 0) < CAST(c.raw_sats AS INTEGER)`).get() as { n: number };
  console.log(short.n === 0
    ? 'Every claim’s addresses received at least the snapshot amount: addresses were rebuilt correctly.'
    : `WARNING: ${short.n} claims show less ever received than their snapshot balance; check address encoding.`);
}
