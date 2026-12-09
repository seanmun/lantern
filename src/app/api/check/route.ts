import { NextRequest, NextResponse } from 'next/server';
import { lookupFields } from '@/server/lookup';
import { overLookupLimit, TOO_MANY } from '@/server/rateLimit';
import { check } from '@/chains/check';

/**
 * POST /api/check { q: <address | token contract | transaction hash | website> }
 * → CheckResult (see src/types/check.ts). Read-only lookups of public chain data.
 */
export async function POST(request: NextRequest) {
  if (overLookupLimit(request)) return NextResponse.json({ kind: 'not-found', message: TOO_MANY }, { status: 429 });
  const q = (await lookupFields(request)).q ?? '';
  if (!q || q.length > 300) return NextResponse.json({ kind: 'invalid', message: 'Paste a wallet address, a token contract address or a transaction hash.' });
  try {
    return NextResponse.json(await check(q));
  } catch (error) {
    console.warn('⚠️ check failed:', error);
    return NextResponse.json({ kind: 'not-found', message: 'Something went wrong looking that up. Try again in a moment.' }, { status: 502 });
  }
}
