'use client';

import Link from 'next/link';
import { useMemo, useSyncExternalStore } from 'react';
import { usePortfolioContext } from '@/components/app/PortfolioProvider';
import { NoWallets, PageHeader } from '@/components/app/AppShell';
import { HexSummary } from '@/components/portfolio/HexSummary';
import { HEX_ADDRESS } from '@/config/hex';
import { Asset } from '@/types';

type View = 'all' | 'ethereum' | 'pulsechain';
const VIEWS: { key: View; label: string }[] = [
  { key: 'all', label: 'Combined' },
  { key: 'ethereum', label: 'Ethereum' },
  { key: 'pulsechain', label: 'PulseChain' },
];

// The chosen view, remembered in this browser
const VIEW_KEY = 'lantern.hexView';
const viewListeners = new Set<() => void>();
const readView = (): View => {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    return v === 'ethereum' || v === 'pulsechain' ? v : 'all';
  } catch {
    return 'all';
  }
};
const setView = (v: View) => {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    // storage blocked: the choice lasts until reload
  }
  viewListeners.forEach((l) => l());
};
const subscribeView = (l: () => void) => {
  viewListeners.add(l);
  return () => viewListeners.delete(l);
};

const HEX = HEX_ADDRESS.toLowerCase();
const isHexAsset = (a: Asset) => !!a.stake || !!a.pool || !!a.icosa || a.contractAddress?.toLowerCase() === HEX;

export default function HexPage() {
  const { wallets, assets, walletNames, hexStats, stakeHistory } = usePortfolioContext();
  const saved = useSyncExternalStore(subscribeView, readView, () => 'all' as View);

  // The switch only appears when there's HEX on both chains
  const chains = useMemo(() => new Set(assets.filter(isHexAsset).map((a) => a.chain)), [assets]);
  const both = chains.has('ethereum') && chains.has('pulsechain');
  const view: View = both ? saved : 'all';

  const shown = useMemo(() => {
    if (view === 'all') return { assets, hexStats, ended: stakeHistory.stakes };
    return {
      assets: assets.filter((a) => a.chain === view),
      hexStats: hexStats.filter((s) => s.chain === view),
      ended: stakeHistory.stakes.filter((s) => s.chain === view),
    };
  }, [view, assets, hexStats, stakeHistory.stakes]);

  return (
    <>
      <PageHeader title="HEX" subtitle="Stakes, HSIs, Maximus pools and stake history">
        <div className="flex flex-wrap items-center gap-2">
        {both && (
          <div role="group" aria-label="Show HEX on" className="inline-flex rounded-full bg-soft p-1">
            {VIEWS.map((v) => (
              <button
                key={v.key}
                type="button"
                onClick={() => setView(v.key)}
                aria-pressed={view === v.key}
                className={`h-8 rounded-full px-3.5 text-sm font-bold transition-colors ${view === v.key ? 'bg-accent text-on-accent' : 'text-ink hover:bg-line'}`}
              >
                {v.label}
              </button>
            ))}
          </div>
        )}
        <Link href="/tools" className="inline-flex h-10 items-center gap-1.5 rounded-full bg-soft px-4 text-sm font-semibold text-ink hover:bg-line">
          Stake estimator →
        </Link>
        </div>
      </PageHeader>
      {wallets.length === 0 ? <NoWallets what="your HEX stakes" /> : (
        <div className="empty:hidden">
          <HexSummary
            key={view}
            assets={shown.assets}
            walletNames={walletNames}
            hexStats={shown.hexStats}
            endedStakes={shown.ended}
            historyUnavailable={view === 'all' ? stakeHistory.unavailable : stakeHistory.unavailable.filter((c) => c === view)}
          />
        </div>
      )}
    </>
  );
}
