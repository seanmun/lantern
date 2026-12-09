import { NextRequest } from 'next/server';

/**
 * A per-visitor ceiling on lookups, so a script cannot spend the allowances
 * of the nodes and explorers behind them. Counted in memory per server
 * instance: it costs nothing and needs no store, at the price of being looser
 * when several instances are running. A full first load of a large portfolio
 * is well under the ceiling.
 */
const WINDOW_MS = 5 * 60_000;
const MAX_LOOKUPS = 400;

const counts: Map<string, { window: number; n: number }> = ((globalThis as { __lookupCounts?: Map<string, { window: number; n: number }> }).__lookupCounts ??= new Map());

export function overLookupLimit(request: NextRequest, now = Date.now()): boolean {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'local';
  const window = Math.floor(now / WINDOW_MS);
  const hit = counts.get(ip);
  if (!hit || hit.window !== window) {
    // Old windows are dropped here rather than on a timer
    if (counts.size > 5000) for (const [k, v] of counts) if (v.window !== window) counts.delete(k);
    counts.set(ip, { window, n: 1 });
    return false;
  }
  return ++hit.n > MAX_LOOKUPS;
}

export const TOO_MANY = 'Too many lookups from this connection. Try again in a few minutes.';
