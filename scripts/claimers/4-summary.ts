import { mkdirSync, writeFileSync } from 'node:fs';
import { HEX_ADDRESS } from '@/config/hex';
import { createProvider } from '@/chains/evm';
import { ETHEREUM_CONFIG } from '@/chains/ethereum';
import { PULSECHAIN_CONFIG } from '@/chains/pulsechain';
import { getHexState } from '@/chains/hex';
import exchangeWallets from '@/config/exchangeWallets.json';
import { BtcBand, ClaimersSummary, ClaimersView, WealthBand, WealthKey } from '@/types/claimers';
import { LAUNCH_TIME, SUMMARY_FILE, openDb } from './lib';
import { VALUE_SQL } from './3b-tokens';

/**
 * Step 4: aggregate everything into src/data/claimers.json.
 *
 * Only totals and distributions leave this script. A band with fewer than
 * MIN_BAND members is folded into its neighbour, so no figure on the page
 * describes a handful of wallets.
 */

const MIN_BAND = 10;
const SNAPSHOT_DATE = '2019-12-02';
const HEADERS = { Accept: 'application/json', 'User-Agent': 'hex-claim-study/1.0' };

async function getJSON(url: string, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers: { ...HEADERS, ...headers }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
  return res.json();
}

async function fetchPrices(): Promise<ClaimersSummary['prices']> {
  const key = process.env.COINGECKO_API_KEY;
  const natives = await getJSON('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,pulsechain&vs_currencies=usd', key ? { 'x-cg-demo-api-key': key } : {});

  // HEX from the deepest pool on each chain: eHEX and pHEX are different markets
  const hexPrice = async (network: string) => {
    const pairs: { baseToken: { address: string }; priceUsd?: string; liquidity?: { usd?: number } }[] =
      await getJSON(`https://api.dexscreener.com/tokens/v1/${network}/${HEX_ADDRESS}`);
    const best = pairs
      .filter((p) => p.baseToken.address.toLowerCase() === HEX_ADDRESS.toLowerCase() && p.priceUsd)
      .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
    if (!best) throw new Error(`No HEX price on ${network}`);
    return Number(best.priceUsd);
  };

  // Daily average across major exchanges on the snapshot date
  const history: { values: { x: number; y: number }[] } = await getJSON(`https://api.blockchain.info/charts/market-price?start=${SNAPSHOT_DATE}&timespan=1days&format=json`);
  const snapshotTs = Date.parse(`${SNAPSHOT_DATE}T00:00:00Z`) / 1000;
  const atSnapshot = history.values.find((v) => v.x === snapshotTs)?.y;

  const prices = {
    btc: natives.bitcoin?.usd, btcAtSnapshot: atSnapshot, eth: natives.ethereum?.usd, pls: natives.pulsechain?.usd,
    ehex: await hexPrice('ethereum'), phex: await hexPrice('pulsechain'),
  };
  for (const [name, value] of Object.entries(prices)) if (!(typeof value === 'number' && value > 0)) throw new Error(`Missing price: ${name}`);
  return prices as ClaimersSummary['prices'];
}

interface Address { snapshot: number; now: number; spent: number; day: number; known: boolean; walletHasHex: boolean }
interface Wallet {
  address: string;
  firstDay: number;
  btc: Address[];
  amounts: Record<WealthKey, number>;
  usd: number;
  lateLost: { ethereum: number; pulsechain: number };
  tokensUsd: { ethereum: number; pulsechain: number };
  tokensScanned: boolean;
}

/** Folds bands smaller than MIN_BAND into the band below (or above, for the first). */
function foldSmall<T extends { label: string }>(bands: T[], size: (b: T) => number, merge: (into: T, from: T) => void): T[] {
  const out = bands.filter((b) => size(b) > 0);
  for (let i = out.length - 1; i >= 0 && out.length > 1; i--) {
    if (size(out[i]) >= MIN_BAND) continue;
    const target = i > 0 ? i - 1 : 1;
    merge(out[target], out[i]);
    out[target].label = i > 0 ? `${out[target].label.split(' to ')[0]}${out[target].label.endsWith(' BTC') ? ' BTC' : ''} and up` : `Up to ${out[target].label.split(' to ')[1] ?? out[target].label}`;
    out.splice(i, 1);
  }
  return out;
}

const SIZE_BANDS: [string, number][] = [['Under 0.1 BTC', 0.1], ['0.1 to 1 BTC', 1], ['1 to 10 BTC', 10], ['10 to 100 BTC', 100], ['100 to 1,000 BTC', 1000], ['1,000 BTC and up', Infinity]];
const TIMING_BANDS: [string, number][] = [['First week', 7], ['Days 8 to 30', 30], ['Days 31 to 120', 120], ['Day 121 to the end', Infinity]];
const WEALTH_BANDS: [string, number][] = [['Under $10', 10], ['$10 to $1,000', 1_000], ['$1,000 to $100,000', 100_000], ['$100,000 to $1 million', 1_000_000], ['$1 million and up', Infinity]];
const bandOf = (bands: [string, number][], value: number) => bands.findIndex(([, max]) => value < max);

function btcBands(bands: [string, number][], addresses: Address[], pick: (a: Address) => number): BtcBand[] {
  const out: BtcBand[] = bands.map(([label]) => ({ label, addresses: 0, snapshotBtc: 0, stillBtc: 0, intact: 0, partial: 0, emptied: 0, withBtc: 0, withBtcAndHex: 0 }));
  for (const a of addresses) {
    if (!a.known) continue;
    const b = out[bandOf(bands, pick(a))];
    b.addresses++;
    b.snapshotBtc += a.snapshot;
    b.stillBtc += Math.min(a.now, a.snapshot);
    if (a.now >= a.snapshot) b.intact++;
    else if (a.now > 0) b.partial++;
    else b.emptied++;
    if (a.now > 0) {
      b.withBtc++;
      if (a.walletHasHex) b.withBtcAndHex = (b.withBtcAndHex ?? 0) + 1;
    }
  }
  const folded = foldSmall(out, (b) => b.addresses, (into, from) => {
    for (const k of ['addresses', 'snapshotBtc', 'stillBtc', 'intact', 'partial', 'emptied', 'withBtc'] as const) into[k] += from[k];
    into.withBtcAndHex = (into.withBtcAndHex ?? 0) + (from.withBtcAndHex ?? 0);
  });
  // Too few addresses still holding bitcoin to say anything about their wallets
  for (const b of folded) if (b.withBtc < MIN_BAND) b.withBtcAndHex = null;
  return folded;
}

function wealthBands(bands: [string, number][], wallets: Wallet[], pick: (w: Wallet) => number): WealthBand[] {
  const out: WealthBand[] = bands.map(([label]) => ({ label, wallets: 0, usd: 0 }));
  for (const w of wallets) {
    const b = out[bandOf(bands, pick(w))];
    b.wallets++;
    b.usd += w.usd;
  }
  return foldSmall(out, (b) => b.wallets, (into, from) => {
    into.wallets += from.wallets;
    into.usd += from.usd;
  });
}

function buildView(wallets: Wallet[], prices: ClaimersSummary['prices']): ClaimersView {
  const addresses = wallets.flatMap((w) => w.btc);
  const known = addresses.filter((a) => a.known);
  const keys: WealthKey[] = ['btc', 'eth', 'stables', 'ehexLiquid', 'ehexStaked', 'pls', 'phexLiquid', 'phexStaked'];
  const unit: Record<WealthKey, number> = { btc: prices.btc, eth: prices.eth, stables: 1, ehexLiquid: prices.ehex, ehexStaked: prices.ehex, pls: prices.pls, phexLiquid: prices.phex, phexStaked: prices.phex };
  const parts = keys.map((key) => {
    const amount = wallets.reduce((t, w) => t + w.amounts[key], 0);
    return { key, amount, usd: amount * unit[key] };
  });
  const totalUsd = parts.reduce((t, p) => t + p.usd, 0);

  const ranked = [...wallets].sort((a, b) => b.usd - a.usd);
  const slice = (label: string, from: number, to: number) => {
    const group = ranked.slice(Math.round(ranked.length * from), Math.round(ranked.length * to));
    return { label, wallets: group.length, share: totalUsd > 0 ? group.reduce((t, w) => t + w.usd, 0) / totalUsd : 0 };
  };

  const holding = wallets.filter((w) => w.btc.some((a) => a.known && a.now > 0));
  const moved = wallets.filter((w) => !holding.includes(w));
  // What a group of claim wallets holds today. `btc` is passed in because it means
  // bitcoin still at the addresses for one group and bitcoin that left for the other.
  const group = (ws: Wallet[], addressCount: number, btc: number) => {
    const held = (key: WealthKey) => ws.reduce((t, w) => t + w.amounts[key], 0);
    return {
      addresses: addressCount,
      wallets: ws.length,
      walletsWithHex: ws.filter((w) => w.btc[0].walletHasHex).length,
      btc, ehexLiquid: held('ehexLiquid'), ehexStaked: held('ehexStaked'), phexLiquid: held('phexLiquid'), phexStaked: held('phexStaked'),
      eth: held('eth'), pls: held('pls'), stables: held('stables'),
      tokens: ws.some((w) => w.tokensScanned) ? {
        ethereumUsd: ws.reduce((t, w) => t + w.tokensUsd.ethereum, 0),
        pulsechainUsd: ws.reduce((t, w) => t + w.tokensUsd.pulsechain, 0),
        walletsScanned: ws.filter((w) => w.tokensScanned).length,
      } : null,
    };
  };
  const movedAddresses = moved.flatMap((w) => w.btc.filter((a) => a.known));
  // Every wallet with bitcoin gone from at least one claimed address. Some of
  // them still hold bitcoin at another address, so they are in both groups.
  const hasMoved = (a: Address) => a.known && a.now < a.snapshot;
  const movedAny = wallets.filter((w) => w.btc.some(hasMoved));
  const inBoth = movedAny.filter((w) => holding.includes(w));
  // Where the bitcoin that moved came from: wallets with nothing left, and the
  // emptied and partly moved addresses of wallets that still hold some.
  const holdingAddresses = holding.flatMap((w) => w.btc.filter((a) => a.known));
  const left = (list: Address[]) => ({ addresses: list.length, btc: list.reduce((t, a) => t + a.snapshot - Math.min(a.now, a.snapshot), 0) });

  return {
    wallets: wallets.length,
    btcAddresses: addresses.length,
    parts,
    totalUsd,
    btc: {
      snapshotBtc: known.reduce((t, a) => t + a.snapshot, 0),
      stillBtc: known.reduce((t, a) => t + Math.min(a.now, a.snapshot), 0),
      nowBtc: known.reduce((t, a) => t + a.now, 0),
      neverSpent: known.filter((a) => a.spent === 0).length,
      intact: known.filter((a) => a.now >= a.snapshot).length,
      partial: known.filter((a) => a.now > 0 && a.now < a.snapshot).length,
      emptied: known.filter((a) => a.now === 0).length,
    },
    flow: {
      withBtcHex: known.filter((a) => a.now > 0 && a.walletHasHex).length,
      withBtcNoHex: known.filter((a) => a.now > 0 && !a.walletHasHex).length,
      emptiedHex: known.filter((a) => a.now === 0 && a.walletHasHex).length,
      emptiedNoHex: known.filter((a) => a.now === 0 && !a.walletHasHex).length,
    },
    holders: group(holding, known.filter((a) => a.now > 0).length, holding.reduce((t, w) => t + w.amounts.btc, 0)),
    movers: group(movedAny, known.filter(hasMoved).length, known.reduce((t, a) => t + a.snapshot - Math.min(a.now, a.snapshot), 0)),
    inBoth: {
      wallets: inBoth.length,
      ehex: inBoth.reduce((t, w) => t + w.amounts.ehexLiquid + w.amounts.ehexStaked, 0),
      phex: inBoth.reduce((t, w) => t + w.amounts.phexLiquid + w.amounts.phexStaked, 0),
    },
    movedFrom: {
      emptiedWallets: left(movedAddresses),
      emptiedElsewhere: left(holdingAddresses.filter((a) => a.now === 0)),
      partial: left(holdingAddresses.filter((a) => a.now > 0 && a.now < a.snapshot)),
    },
    bySize: btcBands(SIZE_BANDS, addresses, (a) => a.snapshot),
    byTiming: btcBands(TIMING_BANDS, addresses, (a) => a.day - 0.5),
    timingWealth: wealthBands(TIMING_BANDS, wallets, (w) => w.firstDay - 0.5),
    wealthBands: wealthBands(WEALTH_BANDS, wallets, (w) => w.usd),
    concentration: [slice('Top 1%', 0, 0.01), slice('Next 9%', 0.01, 0.1), slice('Next 40%', 0.1, 0.5), slice('Bottom 50%', 0.5, 1)],
    lateLostHex: {
      ethereum: wallets.reduce((t, w) => t + w.lateLost.ethereum, 0),
      pulsechain: wallets.reduce((t, w) => t + w.lateLost.pulsechain, 0),
    },
  };
}

export async function summary() {
  const db = openDb();
  const allowPartial = process.argv.includes('--partial');
  const prices = await fetchPrices();
  console.log('Prices:', prices);

  // A claim's coins: its address plus, where there is one, the other form of the same key
  const claimRows = db.prepare(`
    SELECT c.eth_address AS eth, c.ts, c.raw_sats AS raw, c.adj_sats AS adj, c.claimed_hearts AS hearts,
           CASE WHEN b.address IS NULL OR (c.btc_address_alt IS NOT NULL AND alt.address IS NULL) THEN NULL
                ELSE CAST(b.funded_sats AS INTEGER) + COALESCE(CAST(alt.funded_sats AS INTEGER), 0) END AS funded,
           CAST(b.spent_sats AS INTEGER) + COALESCE(CAST(alt.spent_sats AS INTEGER), 0) AS spent
    FROM claims c LEFT JOIN btc_balances b ON b.address = c.btc_address
    LEFT JOIN btc_balances alt ON alt.address = c.btc_address_alt`).all() as
    { eth: string; ts: number; raw: string; adj: string; hearts: string; funded: number | null; spent: number | null }[];
  const missing = claimRows.filter((r) => r.funded === null).length;
  if (missing > 0 && !allowPartial) throw new Error(`${missing.toLocaleString()} Bitcoin balances are still missing. Run the bitcoin step, or pass --partial.`);

  const holdings = db.prepare('SELECT * FROM evm_holdings').all() as
    { chain: 'ethereum' | 'pulsechain'; address: string; native_wei: string; hex_liquid: string; stake_value_hearts: string; late_lost_hearts: string; stables_usd: number }[];
  if (holdings.length === 0) throw new Error('No wallet holdings yet. Run the evm step first.');

  const wallets = new Map<string, Wallet>();
  for (const r of claimRows) {
    let w = wallets.get(r.eth);
    const day = Math.floor((r.ts - LAUNCH_TIME) / 86_400);
    if (!w) {
      w = { address: r.eth, firstDay: day, btc: [], usd: 0, lateLost: { ethereum: 0, pulsechain: 0 }, tokensUsd: { ethereum: 0, pulsechain: 0 }, tokensScanned: false,
        amounts: { btc: 0, eth: 0, stables: 0, ehexLiquid: 0, ehexStaked: 0, pls: 0, phexLiquid: 0, phexStaked: 0 } };
      wallets.set(r.eth, w);
    }
    w.firstDay = Math.min(w.firstDay, day);
    const now = r.funded !== null ? (Number(r.funded) - Number(r.spent)) / 1e8 : 0;
    w.btc.push({ snapshot: Number(r.raw) / 1e8, now, spent: Number(r.spent ?? 0), day, known: r.funded !== null, walletHasHex: false });
    w.amounts.btc += now;
  }
  for (const h of holdings) {
    const w = wallets.get(h.address);
    if (!w) continue;
    const eth = h.chain === 'ethereum';
    w.amounts[eth ? 'eth' : 'pls'] += Number(BigInt(h.native_wei) / BigInt(1e12)) / 1e6;
    w.amounts[eth ? 'ehexLiquid' : 'phexLiquid'] += Number(h.hex_liquid) / 1e8;
    w.amounts[eth ? 'ehexStaked' : 'phexStaked'] += Number(h.stake_value_hearts) / 1e8;
    w.amounts.stables += h.stables_usd;
    w.lateLost[h.chain] += Number(h.late_lost_hearts) / 1e8;
  }
  // Other tokens, where the tokens step has scanned the wallet on both chains
  const tokenRows = db.prepare(`
    SELECT t.chain AS chain, t.address AS address, SUM(${VALUE_SQL}) AS usd
    FROM wallet_tokens t LEFT JOIN token_prices p ON p.chain = t.chain AND p.token = t.token
    GROUP BY t.chain, t.address`).all() as { chain: 'ethereum' | 'pulsechain'; address: string; usd: number | null }[];
  for (const r of tokenRows) {
    const w = wallets.get(r.address);
    if (w) w.tokensUsd[r.chain] += r.usd ?? 0;
  }
  for (const r of db.prepare('SELECT address FROM wallet_tokens_done GROUP BY address HAVING COUNT(DISTINCT chain) = 2').all() as { address: string }[]) {
    const w = wallets.get(r.address);
    if (w) w.tokensScanned = true;
  }
  for (const w of wallets.values()) {
    const a = w.amounts;
    // At least 1 HEX, liquid or staked, on either chain
    const hasHex = a.ehexLiquid + a.ehexStaked >= 1 || a.phexLiquid + a.phexStaked >= 1;
    for (const address of w.btc) address.walletHasHex = hasHex;
    w.usd = a.btc * prices.btc + a.eth * prices.eth + a.stables + (a.ehexLiquid + a.ehexStaked) * prices.ehex + a.pls * prices.pls + (a.phexLiquid + a.phexStaked) * prices.phex;
  }

  const exchanges = new Set(Object.values(exchangeWallets as Record<string, string[]>).flat());
  const all = [...wallets.values()];
  const flagged = all.filter((w) => exchanges.has(w.address));

  const marketCap = {} as ClaimersSummary['marketCap'];
  let hexDay = 0;
  for (const [config, price] of [[ETHEREUM_CONFIG, prices.ehex], [PULSECHAIN_CONFIG, prices.phex]] as const) {
    const state = await getHexState(config.key, createProvider(config));
    hexDay = Math.max(hexDay, state.currentDay);
    const liquidHex = Number(state.totalSupply) / 1e8;
    const stakedHex = Number(state.lockedHeartsTotal) / 1e8;
    marketCap[config.key as 'ethereum' | 'pulsechain'] = { liquidHex, stakedHex, liquidUsd: liquidHex * price, totalUsd: (liquidHex + stakedHex) * price };
  }

  const firstWeek = claimRows.filter((r) => Math.floor((r.ts - LAUNCH_TIME) / 86_400) <= 7).length;
  const result: ClaimersSummary = {
    generatedAt: new Date().toISOString(),
    ...(missing > 0 && { partial: true }),
    hexDay,
    prices,
    marketCap,
    claims: {
      count: claimRows.length,
      btcAddresses: claimRows.length,
      ethWallets: wallets.size,
      hexAwarded: claimRows.reduce((t, r) => t + Number(r.hearts), 0) / 1e8,
      snapshotBtc: claimRows.reduce((t, r) => t + Number(r.raw), 0) / 1e8,
      adjustedBtc: claimRows.reduce((t, r) => t + Number(r.adj), 0) / 1e8,
      firstWeekShare: firstWeek / claimRows.length,
      lastClaim: new Date(Math.max(...claimRows.map((r) => r.ts)) * 1000).toISOString(),
    },
    exchangeWallets: flagged.length,
    views: { all: buildView(all, prices), exExchanges: buildView(all.filter((w) => !exchanges.has(w.address)), prices) },
  };

  // Whole dollars and sensible precision: this file is committed
  const tidy = (_: string, v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? (Math.abs(v) >= 1000 ? Math.round(v) : Number(v.toPrecision(6))) : v);
  mkdirSync(new URL('./', SUMMARY_FILE), { recursive: true });
  writeFileSync(SUMMARY_FILE, JSON.stringify(result, tidy, 2) + '\n');

  const v = result.views.all;
  const cap = marketCap.ethereum.totalUsd + marketCap.pulsechain.totalUsd;
  const usd = (n: number) => '$' + Math.round(n).toLocaleString('en-US');
  console.log(`Wrote ${SUMMARY_FILE.pathname}${missing ? ` (PARTIAL: ${missing.toLocaleString()} Bitcoin balances missing)` : ''}`);
  console.log(`Claimer-linked wallets hold ${usd(v.totalUsd)}; HEX market cap (both chains, liquid + staked) ${usd(cap)}; ratio ${(v.totalUsd / cap).toFixed(2)}×`);
  for (const p of v.parts) console.log(`  ${p.key.padEnd(11)} ${p.amount.toLocaleString('en-US', { maximumFractionDigits: 0 }).padStart(20)}  ${usd(p.usd)}`);
  console.log(`  BTC: ${v.btc.snapshotBtc.toFixed(0)} at snapshot, ${v.btc.stillBtc.toFixed(0)} still at the same address; ${v.btc.intact} intact, ${v.btc.partial} partly moved, ${v.btc.emptied} emptied`);
  console.log(`  Exchange-labelled wallets: ${flagged.length}`);
}
