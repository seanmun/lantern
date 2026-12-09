import { NextRequest, NextResponse } from 'next/server';
import { lookupFields } from '@/server/lookup';
import { overLookupLimit, TOO_MANY } from '@/server/rateLimit';
import { createProvider } from '@/chains/evm';
import { ETHEREUM_CONFIG } from '@/chains/ethereum';
import { PULSECHAIN_CONFIG } from '@/chains/pulsechain';
import { getEndedStakes } from '@/chains/hexEnded';
import { validateAddress } from '@/utils/address';

const CONFIGS = { ethereum: ETHEREUM_CONFIG, pulsechain: PULSECHAIN_CONFIG };

/**
 * POST /api/hex/ended { address } → ended HEX stakes on each HEX chain.
 * A chain whose RPC can't serve the logs is reported in `unavailable`.
 */
export async function POST(request: NextRequest) {
  if (overLookupLimit(request)) return NextResponse.json({ error: TOO_MANY }, { status: 429 });
  const address = (await lookupFields(request)).address ?? '';
  if (validateAddress(address).format !== 'hex') {
    return NextResponse.json({ error: 'Not a valid EVM address' }, { status: 400 });
  }

  const entries = Object.entries(CONFIGS);
  const results = await Promise.allSettled(entries.map(([chain, config]) => getEndedStakes(chain, createProvider(config), address)));

  const unavailable: string[] = [];
  const stakes = results.flatMap((r, i) => {
    if (r.status === 'fulfilled') return r.value;
    console.warn(`⚠️ Stake history unavailable on ${entries[i][0]}:`, r.reason instanceof Error ? r.reason.message : r.reason);
    unavailable.push(entries[i][0]);
    return [];
  });

  return NextResponse.json({ stakes, unavailable });
}
