import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { ethers } from 'ethers';

/**
 * Shared pieces of the HEX claimers study (see scripts/claimers/README.md).
 *
 * Everything per-address lives in a local SQLite file under .cache/ (ignored
 * by git). Only the aggregate summary is written into the app.
 */

export const CACHE_DIR = new URL('../../.cache/claimers/', import.meta.url);
export const SUMMARY_FILE = new URL('../../src/data/claimers.json', import.meta.url);

export const LAUNCH_TIME = 1575331200; // HEX day 0: 2019-12-03T00:00:00Z
export const HEX_DEPLOY_BLOCK = 9041184;
// The claim phase closed on HEX day 351 (2020-11-18); this block is in December 2020
export const CLAIM_END_BLOCK = 11_400_000;

export function openDb(): DatabaseSync {
  mkdirSync(CACHE_DIR, { recursive: true });
  const db = new DatabaseSync(new URL('claimers.db', CACHE_DIR).pathname);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 15000;
    CREATE TABLE IF NOT EXISTS claims (
      tx_hash TEXT NOT NULL, log_index INTEGER NOT NULL, block INTEGER NOT NULL, ts INTEGER NOT NULL,
      btc_hash160 TEXT NOT NULL, btc_address TEXT NOT NULL, flags INTEGER NOT NULL,
      eth_address TEXT NOT NULL, raw_sats TEXT NOT NULL, adj_sats TEXT NOT NULL, claimed_hearts TEXT NOT NULL,
      referrer TEXT, sender TEXT NOT NULL,
      PRIMARY KEY (tx_hash, log_index)
    );
    CREATE INDEX IF NOT EXISTS claims_eth ON claims (eth_address);
    CREATE INDEX IF NOT EXISTS claims_btc ON claims (btc_address);
    CREATE TABLE IF NOT EXISTS btc_balances (
      address TEXT PRIMARY KEY, funded_sats TEXT NOT NULL, spent_sats TEXT NOT NULL, tx_count INTEGER NOT NULL,
      source TEXT NOT NULL, raw TEXT NOT NULL, fetched_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS evm_holdings (
      chain TEXT NOT NULL, address TEXT NOT NULL,
      native_wei TEXT NOT NULL, hex_liquid TEXT NOT NULL,
      stake_count INTEGER NOT NULL, hsi_count INTEGER NOT NULL,
      stake_value_hearts TEXT NOT NULL,  -- wallet stakes + HSIs, valued as described in the README
      late_lost_hearts TEXT NOT NULL,    -- already forfeited to late-end penalties
      stables_usd REAL NOT NULL, fetched_at INTEGER NOT NULL,
      PRIMARY KEY (chain, address)
    );
    CREATE TABLE IF NOT EXISTS wallet_tokens (
      chain TEXT NOT NULL, address TEXT NOT NULL, token TEXT NOT NULL,
      symbol TEXT NOT NULL, decimals INTEGER NOT NULL, raw TEXT NOT NULL,
      rate REAL,                         -- the explorer's USD rate, where the token is listed
      mcap REAL,                         -- and its circulating market cap, where reported
      PRIMARY KEY (chain, address, token)
    );
    CREATE TABLE IF NOT EXISTS wallet_tokens_done (chain TEXT NOT NULL, address TEXT NOT NULL, fetched_at INTEGER NOT NULL, PRIMARY KEY (chain, address));
    CREATE TABLE IF NOT EXISTS token_prices (
      chain TEXT NOT NULL, token TEXT NOT NULL, price REAL NOT NULL, liquidity REAL NOT NULL, fetched_at INTEGER NOT NULL,
      PRIMARY KEY (chain, token)
    );
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  // The other address form of the same key (see btcAddressAlt); added after the first release of this schema
  const columns = db.prepare('PRAGMA table_info(claims)').all() as { name: string }[];
  if (!columns.some((c) => c.name === 'btc_address_alt')) db.exec('ALTER TABLE claims ADD COLUMN btc_address_alt TEXT');
  const tokenColumns = db.prepare('PRAGMA table_info(wallet_tokens)').all() as { name: string }[];
  if (!tokenColumns.some((c) => c.name === 'mcap')) db.exec('ALTER TABLE wallet_tokens ADD COLUMN mcap REAL');
  return db;
}

export const getMeta = (db: DatabaseSync, key: string): string | undefined =>
  (db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined)?.value;
export const setMeta = (db: DatabaseSync, key: string, value: string) =>
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value);

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }));
  return results;
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function retry<T>(what: string, fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= attempts) throw error;
      console.warn(`  ${what} failed (${error instanceof Error ? error.message.slice(0, 120) : error}); retry ${attempt}`);
      await sleep(1500 * 2 ** (attempt - 1));
    }
  }
}

// ---------- Bitcoin addresses from the claim's hash160 + flags

// HEX claim flags (verified contract source)
const FLAG_P2WPKH_IN_P2SH = 1 << 2;
const FLAG_BECH32 = 1 << 3;

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest();

function base58check(version: number, hash: Uint8Array): string {
  const payload = Uint8Array.from([version, ...hash]);
  const full = Uint8Array.from([...payload, ...sha256(sha256(payload)).subarray(0, 4)]);
  let n = BigInt('0x' + Buffer.from(full).toString('hex'));
  let out = '';
  while (n > BigInt(0)) {
    out = BASE58[Number(n % BigInt(58))] + out;
    n /= BigInt(58);
  }
  for (const byte of full) {
    if (byte !== 0) break;
    out = '1' + out;
  }
  return out;
}

function bech32Polymod(values: number[]): number {
  const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= GEN[i];
  }
  return chk;
}

/** Segwit v0 address (BIP173) for a 20-byte witness program. */
function bech32P2wpkh(hash: Uint8Array): string {
  const data = [0]; // witness version
  let acc = 0, bits = 0;
  for (const b of hash) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      data.push((acc >> bits) & 31);
    }
  }
  if (bits > 0) data.push((acc << (5 - bits)) & 31);
  const hrp = [3, 3, 0, 2, 3]; // "bc" expanded: high bits, separator, low bits
  const mod = bech32Polymod([...hrp, ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = Array.from({ length: 6 }, (_, i) => (mod >> (5 * (5 - i))) & 31);
  return 'bc1' + [...data, ...checksum].map((d) => BECH32[d]).join('');
}

/** The address a claim was made for: the event carries its 20-byte hash, the flags say which kind. */
export function btcAddress(hash160Hex: string, flags: number): string {
  const hash = Buffer.from(hash160Hex.replace(/^0x/, ''), 'hex');
  if (flags & FLAG_BECH32) return bech32P2wpkh(hash);
  return base58check(flags & FLAG_P2WPKH_IN_P2SH ? 0x05 : 0x00, hash);
}

/**
 * A legacy (1…) and a native segwit (bc1q…) address of the same key share one
 * 20-byte hash, and the claim records only the hash: the bech32 flag says how
 * the claimer wrote the address, not where the coins sat. So for every claim
 * that isn't P2SH-wrapped, the other form is checked too.
 */
export function btcAddressAlt(hash160Hex: string, flags: number): string | null {
  return flags & FLAG_P2WPKH_IN_P2SH ? null : btcAddress(hash160Hex, flags ^ FLAG_BECH32);
}

// ---------- Multicall

export const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const MULTICALL_ABI = [
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) view returns ((bool success, bytes returnData)[])',
  'function getEthBalance(address addr) view returns (uint256)',
];
export const multicallInterface = new ethers.Interface(MULTICALL_ABI);

export interface Call { target: string; callData: string }

/** Runs read calls through Multicall3 in chunks; a failed call comes back as null. */
export async function multicall(provider: ethers.JsonRpcProvider, calls: Call[], label: string, chunkSize = 200): Promise<(string | null)[]> {
  const contract = new ethers.Contract(MULTICALL3, MULTICALL_ABI, provider);
  const chunks: Call[][] = [];
  for (let i = 0; i < calls.length; i += chunkSize) chunks.push(calls.slice(i, i + chunkSize));
  let done = 0;
  const results = await mapLimit(chunks, 4, async (chunk) => {
    const out: { success: boolean; returnData: string }[] = await retry(label, () =>
      contract.aggregate3(chunk.map((c) => ({ target: c.target, allowFailure: true, callData: c.callData })))
    );
    done += chunk.length;
    if (chunks.length > 10 && done % (chunkSize * 20) < chunkSize) console.log(`  ${label}: ${done.toLocaleString()} / ${calls.length.toLocaleString()}`);
    return out.map((r) => (r.success && r.returnData !== '0x' ? r.returnData : null));
  });
  return results.flat();
}
