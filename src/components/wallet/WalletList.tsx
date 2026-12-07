'use client';

import { KeyboardEvent, useState } from 'react';
import { Wallet } from '@/types';
import { shortAddress } from '@/utils/address';
import { privateUSD } from '@/utils/blind';
import { PrivacyBadge } from './PrivacyBadge';
import { LanternLoader } from '@/components/ui/LanternLoader';

interface WalletListProps {
  wallets: Wallet[];
  totals: Map<string, number>;
  loading: Set<string>;
  /** NFTs and Ordinals held, per wallet id (for the privacy score) */
  nftCounts?: Map<string, number>;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
}

export function WalletList({ wallets, totals, loading, nftCounts, onRename, onRemove }: WalletListProps) {
  const addresses = wallets.map((w) => w.address.toLowerCase());
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {wallets.map((wallet) => (
        <WalletCard
          key={wallet.id}
          wallet={wallet}
          total={totals.get(wallet.id) ?? 0}
          isLoading={loading.has(wallet.id)}
          nftCount={nftCounts?.get(wallet.id) ?? 0}
          otherWallets={addresses.filter((a) => a !== wallet.address.toLowerCase())}
          onRename={onRename}
          onRemove={onRemove}
        />
      ))}
    </ul>
  );
}

interface WalletCardProps {
  wallet: Wallet;
  total: number;
  isLoading: boolean;
  nftCount: number;
  otherWallets: string[];
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
}

function WalletCard({ wallet, total, isLoading, nftCount, otherWallets, onRename, onRemove }: WalletCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(wallet.name);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [copied, setCopied] = useState(false);

  const save = () => {
    onRename(wallet.id, draft);
    setEditing(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') save();
    if (event.key === 'Escape') {
      setDraft(wallet.name);
      setEditing(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(wallet.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked; the full address is still in the title tooltip
    }
  };

  return (
    <li className="rounded-xl border border-white/40 bg-surface p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={(e) => e.target.select()}
              onBlur={save}
              onKeyDown={onKeyDown}
              maxLength={40}
              aria-label="Wallet name"
              className="w-full rounded-md border border-accent/25 px-2 py-0.5 font-semibold text-ink focus:outline-none focus:ring-2 focus:ring-accent"
            />
          ) : (
            <button
              onClick={() => { setDraft(wallet.name); setEditing(true); }}
              title="Rename"
              className="max-w-full truncate text-left font-semibold text-ink hover:text-accent"
            >
              {wallet.name}
            </button>
          )}
          <button
            onClick={copy}
            title={wallet.address}
            className="mt-0.5 block font-mono text-xs text-muted hover:text-ink"
          >
            {copied ? 'Copied!' : shortAddress(wallet.address)}
          </button>
        </div>

        {confirmRemove ? (
          <div className="flex shrink-0 gap-1 text-xs">
            <button onClick={() => onRemove(wallet.id)} className="rounded-md bg-down px-2 py-1 font-medium text-white hover:bg-down">
              Remove
            </button>
            <button onClick={() => setConfirmRemove(false)} className="rounded-md bg-soft px-2 py-1 text-ink/85 hover:bg-line">
              Cancel
            </button>
          </div>
        ) : (
          <button
            onClick={() => setConfirmRemove(true)}
            aria-label={`Remove ${wallet.name}`}
            className="shrink-0 rounded-md px-2 py-1 text-muted/70 hover:bg-soft hover:text-ink/85"
          >
            ✕
          </button>
        )}
      </div>

      <div className="mt-3 flex items-end justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2 text-xs text-muted">
          {wallet.chains.length} chain{wallet.chains.length === 1 ? '' : 's'}
          <PrivacyBadge wallet={wallet} valueUSD={total} nftCount={nftCount} ready={!isLoading} otherWallets={otherWallets} />
        </span>
        <span className="text-lg font-bold text-ink">
          {isLoading ? <LanternLoader inline size={18} label="Loading…" className="text-sm font-normal" /> : privateUSD(total)}
        </span>
      </div>
    </li>
  );
}
