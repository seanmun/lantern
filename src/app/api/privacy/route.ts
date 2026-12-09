import { NextRequest, NextResponse } from 'next/server';
import { lookupFields } from '@/server/lookup';
import { overLookupLimit, TOO_MANY } from '@/server/rateLimit';
import { privacyFacts, PrivacyUnavailable } from '@/chains/privacy';
import { utxoPrivacyFacts } from '@/chains/privacyUtxo';
import { validateAddress } from '@/utils/address';

const COIN_CHAINS = ['bitcoin', 'litecoin', 'dogecoin', 'bitcoincash'];
const CACHE_MS = 10 * 60_000;
const cache: Map<string, { body: unknown; at: number }> = ((globalThis as { __coinPrivacyFacts?: Map<string, { body: unknown; at: number }> }).__coinPrivacyFacts ??= new Map());

/**
 * POST /api/privacy { address, chain?, fresh? } → PrivacyFacts: the public
 * signals behind a wallet's privacy score. EVM addresses cover Ethereum,
 * PulseChain and Base together; coin-chain addresses take the chain to read
 * (a legacy 1…/3… address is valid on both Bitcoin and Bitcoin Cash).
 */
export async function POST(request: NextRequest) {
  if (overLookupLimit(request)) return NextResponse.json({ error: TOO_MANY }, { status: 429 });
  const fields = await lookupFields(request);
  const address = fields.address ?? '';
  const validation = validateAddress(address);
  // A re-check the viewer asked for: skip the cache and read the chains again
  const fresh = fields.fresh === '1';
  if (validation.format === 'hex') {
    try {
      return NextResponse.json(await privacyFacts(address, { fresh }));
    } catch (error) {
      if (error instanceof PrivacyUnavailable) return NextResponse.json({ error: error.message }, { status: 503 });
      throw error;
    }
  }
  const wanted = fields.chain;
  const chain = validation.compatibleChains.find((c) => COIN_CHAINS.includes(c) && (!wanted || c === wanted));
  if (!chain) return NextResponse.json({ error: 'Privacy scores cover EVM, Bitcoin, Litecoin, Dogecoin and Bitcoin Cash addresses' }, { status: 400 });

  const key = `${chain}:${address}`;
  const hit = cache.get(key);
  if (hit && !fresh && Date.now() - hit.at < CACHE_MS) return NextResponse.json(hit.body);
  const body = await utxoPrivacyFacts(chain, address);
  // A failed read (no coin facts) must not score as perfectly private: report it, and retry next time
  if (!body.coin) return NextResponse.json({ error: 'This chain’s explorers are unavailable right now' }, { status: 503 });
  cache.set(key, { body, at: Date.now() });
  return NextResponse.json(body);
}
