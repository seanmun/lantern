/**
 * The HEX claimers study: aggregates only. Written by scripts/claimers and
 * read by the /claimers page. Nothing here identifies a wallet.
 */

export type WealthKey = 'btc' | 'eth' | 'stables' | 'ehexLiquid' | 'ehexStaked' | 'pls' | 'phexLiquid' | 'phexStaked';

export interface WealthPart {
  key: WealthKey;
  amount: number; // in the asset's own units (USD for stablecoins)
  usd: number;
}

export interface BtcBand {
  label: string;       // snapshot balance band, or claim-timing cohort
  addresses: number;
  snapshotBtc: number;
  stillBtc: number;    // of the snapshot amount, what is still at the same address
  intact: number;      // addresses holding at least their snapshot amount
  partial: number;
  emptied: number;
  withBtc: number;        // addresses that still hold any bitcoin
  withBtcAndHex: number | null; // of those, how many belong to a claim wallet still holding HEX on either chain; null when the group is too small to report
}

export interface WealthBand {
  label: string;
  wallets: number;
  usd: number;
}

export interface WalletGroup {
  addresses: number; wallets: number; walletsWithHex: number; btc: number;
  ehexLiquid: number; ehexStaked: number; phexLiquid: number; phexStaked: number;
  eth: number; pls: number; stables: number;
  // Other tokens in those wallets (not HEX or the three stablecoins), scam tokens filtered out; null where the tokens step has not scanned the group
  tokens: { ethereumUsd: number; pulsechainUsd: number; walletsScanned: number } | null;
}

export interface ClaimersView {
  wallets: number;
  btcAddresses: number;
  parts: WealthPart[];
  totalUsd: number;
  btc: {
    snapshotBtc: number;
    stillBtc: number;
    nowBtc: number;      // current balance of the claimed addresses, including anything received since
    neverSpent: number;  // addresses that have never sent a transaction
    intact: number;
    partial: number;
    emptied: number;
  };
  // Claimed addresses by whether they still hold any bitcoin, and whether their claim wallet still holds HEX
  flow: { withBtcHex: number; withBtcNoHex: number; emptiedHex: number; emptiedNoHex: number };
  // The addresses that still hold any bitcoin, and the claim wallets behind them. `btc` is what those addresses hold today.
  holders: WalletGroup;
  // The claim wallets whose claimed addresses are all empty. `btc` is what those addresses held at the snapshot.
  movers: WalletGroup;
  // Wallets in both groups: bitcoin gone from one claimed address and still held at another (or part of one moved)
  inBoth: { wallets: number; ehex: number; phex: number };
  // The bitcoin that moved, by where it left from: wallets whose claimed addresses are all empty, and the
  // emptied and partly moved addresses of wallets that still hold bitcoin at some address
  movedFrom: Record<'emptiedWallets' | 'emptiedElsewhere' | 'partial', { addresses: number; btc: number }>;
  bySize: BtcBand[];
  byTiming: BtcBand[];
  timingWealth: WealthBand[]; // wallets grouped by their first claim
  wealthBands: WealthBand[];  // wallets grouped by what they hold today
  concentration: { label: string; wallets: number; share: number }[];
  lateLostHex: { ethereum: number; pulsechain: number };
}

export interface ClaimersSummary {
  generatedAt: string;
  partial?: boolean; // Bitcoin balances were still being collected
  hexDay: number;
  prices: { btc: number; btcAtSnapshot: number; eth: number; pls: number; ehex: number; phex: number };
  marketCap: Record<'ethereum' | 'pulsechain', { liquidHex: number; stakedHex: number; liquidUsd: number; totalUsd: number }>;
  claims: { count: number; btcAddresses: number; ethWallets: number; hexAwarded: number; snapshotBtc: number; adjustedBtc: number; firstWeekShare: number; lastClaim: string };
  exchangeWallets: number;
  views: { all: ClaimersView; exExchanges: ClaimersView };
}
