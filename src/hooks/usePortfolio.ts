'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Asset, APIResponse, Wallet } from '@/types';
import { applyPrices } from '@/utils/prices';
import { postLookup } from '@/utils/lookup';
import { FRESH_MS, freshBalances, saveBalances } from '@/utils/assetCache';

export type ChainLoadStatus = 'loading' | 'loaded' | 'error' | 'rate_limited';

export interface ChainResult {
  walletId: string;
  chain: string;
  status: ChainLoadStatus;
  assets: Asset[];
  error?: string;
  warnings?: string[];
  at?: number; // when these balances were read from the chain
}

const resultKey = (walletId: string, chain: string) => `${walletId}:${chain}`;

async function fetchChainAssets(chain: string, address: string, refresh: boolean): Promise<APIResponse<Asset[]>> {
  try {
    const response = await postLookup(`/api/assets/${chain}`, { address, refresh });
    return await response.json();
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error), timestamp: new Date() };
  }
}

/**
 * Loads every (wallet, chain) pair through /api/assets, then prices it.
 * New wallets load automatically. Balances are read from the chains at most
 * every five minutes: within that time a reload shows the copy saved in this
 * browser, and refresh() re-reads only what is older or failed to load.
 */
export function usePortfolio(wallets: Wallet[]) {
  const [results, setResults] = useState<Map<string, ChainResult>>(new Map());
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const requested = useRef(new Set<string>());

  const setResult = (result: ChainResult) => {
    setResults((prev) => new Map(prev).set(resultKey(result.walletId, result.chain), result));
  };

  const loadOne = useCallback(async (wallet: Wallet, chain: string, refresh = false) => {
    const saved = refresh ? null : freshBalances(wallet.address, chain);
    if (saved) {
      setResult({ walletId: wallet.id, chain, status: 'loaded', assets: saved.assets, warnings: saved.warnings, at: saved.at });
      setLastUpdated((prev) => (prev && prev.getTime() >= saved.at ? prev : new Date(saved.at)));
      return;
    }
    setResult({ walletId: wallet.id, chain, status: 'loading', assets: [] });

    const response = await fetchChainAssets(chain, wallet.address, refresh);
    if (!response.success || !response.data) {
      setResult({
        walletId: wallet.id,
        chain,
        status: response.errorCode === 'RATE_LIMITED' ? 'rate_limited' : 'error',
        assets: [],
        error: response.error ?? 'Unknown error',
      });
      return;
    }

    const assets = await applyPrices(response.data);
    const at = Date.now();
    setResult({ walletId: wallet.id, chain, status: 'loaded', assets, warnings: response.errors, at });
    saveBalances(wallet.address, chain, assets, response.errors, at);
    setLastUpdated(new Date(at));
  }, []);

  // Load any (wallet, chain) pair we haven't requested yet
  useEffect(() => {
    for (const wallet of wallets) {
      for (const chain of wallet.chains) {
        const key = resultKey(wallet.id, chain);
        if (requested.current.has(key)) continue;
        requested.current.add(key);
        loadOne(wallet, chain);
      }
    }
  }, [wallets, loadOne]);

  const refresh = useCallback(async () => {
    const now = Date.now();
    const due = wallets.flatMap((w) => w.chains.map((chain) => ({ w, chain, r: results.get(resultKey(w.id, chain)) })))
      .filter(({ r }) => !r || (r.status !== 'loading' && (r.status !== 'loaded' || now - (r.at ?? 0) >= FRESH_MS)));
    await Promise.allSettled(due.map(({ w, chain }) => loadOne(w, chain, true)));
  }, [wallets, results, loadOne]);

  const retry = useCallback((walletId: string, chain: string) => {
    const wallet = wallets.find((w) => w.id === walletId);
    if (wallet) loadOne(wallet, chain, true);
  }, [wallets, loadOne]);

  // Only report results for wallets that still exist
  const walletIds = new Set(wallets.map((w) => w.id));
  const visible = [...results.values()].filter((r) => walletIds.has(r.walletId));

  return {
    results: visible,
    assets: visible.flatMap((r) => r.assets),
    isLoading: visible.some((r) => r.status === 'loading'),
    lastUpdated,
    // When Refresh next has something to re-read: now if anything failed, otherwise five minutes after the oldest read
    refreshAt: visible.some((r) => r.status === 'error' || r.status === 'rate_limited')
      ? 0
      : visible.reduce((soonest, r) => (r.status === 'loaded' ? Math.min(soonest, (r.at ?? 0) + FRESH_MS) : soonest), Infinity),
    refresh,
    retry,
  };
}
