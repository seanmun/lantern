import { NextRequest, NextResponse } from 'next/server';
import { lookupFields } from '@/server/lookup';
import { overLookupLimit, TOO_MANY } from '@/server/rateLimit';
import { walletApprovals } from '@/chains/approvals';

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** POST /api/approvals { address } → ApprovalsReport: a wallet's open token approvals on PulseChain and Ethereum. */
export async function POST(request: NextRequest) {
  if (overLookupLimit(request)) return NextResponse.json({ error: TOO_MANY }, { status: 429 });
  const address = (await lookupFields(request)).address ?? '';
  if (!ADDRESS_RE.test(address)) return NextResponse.json({ error: 'Not an EVM address' }, { status: 400 });
  return NextResponse.json(await walletApprovals(address));
}
