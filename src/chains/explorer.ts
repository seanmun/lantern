import 'server-only';

/**
 * fetch() for block-explorer APIs, with a fallback explorer per chain.
 *
 * PulseChain's official explorer (api.scan.pulsechain.com) times out on some
 * requests, such as a wallet's token transfers or its oldest transactions,
 * and reports 0 token transfers for wallets that have hundreds. PulseFusion's
 * explorer (scan.pulsefusion.io) serves the same Blockscout API, so the same
 * path is retried there. Its operator isn't named, so it's the fallback, not
 * the source of truth.
 *
 * A kind of request that just failed on a host (e.g. "token transfers")
 * skips that host for a while, so people don't wait through a known timeout.
 * Every other URL passes straight through to fetch().
 */

const FALLBACKS: Record<string, string[]> = {
  'api.scan.pulsechain.com': ['scan.pulsefusion.io'],
};
const PRIMARY_TIMEOUT_MS = 8_000;
const SKIP_MS = 10 * 60_000;

// host + request kind → when it last failed (kept across dev reloads)
const failures: Map<string, number> = ((globalThis as { __explorerFailures?: Map<string, number> }).__explorerFailures ??= new Map());

/** The shape of a request, without the address or paging: /api/v2/addresses/:a/token-transfers, or the legacy module/action */
function kindOf(url: URL): string {
  const path = url.pathname.replace(/0x[0-9a-fA-F]{40,64}/g, ':a').replace(/\/\d+(?=\/|$)/g, '/:n');
  const legacy = url.pathname === '/api' ? `?${url.searchParams.get('module')}.${url.searchParams.get('action')}` : '';
  return path + legacy;
}

const failedRecently = (host: string, kind: string) => Date.now() - (failures.get(`${host} ${kind}`) ?? 0) < SKIP_MS;
const markFailed = (host: string, kind: string) => failures.set(`${host} ${kind}`, Date.now());
const retryable = (res: Response) => res.status === 429 || res.status >= 500;

/** The official explorer's counters say 0 token transfers even when there are many */
async function looksWrong(url: URL, res: Response): Promise<boolean> {
  if (!url.pathname.endsWith('/counters')) return false;
  try {
    const body = (await res.clone().json()) as { token_transfers_count?: string };
    return body.token_transfers_count === '0';
  } catch {
    return false;
  }
}

export async function explorerFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const url = new URL(input);
  const fallbacks = FALLBACKS[url.host];
  if (!fallbacks) return fetch(input, init);

  const kind = kindOf(url);
  const hosts = [url.host, ...fallbacks];
  // Hosts that just failed at this kind of request go last
  const order = [...hosts.filter((h) => !failedRecently(h, kind)), ...hosts.filter((h) => failedRecently(h, kind))];

  let last: Response | null = null;
  let lastError: unknown = null;
  for (const [i, host] of order.entries()) {
    const attempt = new URL(url);
    attempt.host = host;
    const isLast = i === order.length - 1;
    // Cap each try but the last, so a hanging explorer leaves time for the next
    const signal = isLast ? init.signal : AbortSignal.any([AbortSignal.timeout(PRIMARY_TIMEOUT_MS), ...(init.signal ? [init.signal] : [])]);
    try {
      const res = await fetch(attempt, { ...init, signal });
      if (!isLast && (retryable(res) || (res.ok && host === url.host && (await looksWrong(attempt, res))))) {
        if (retryable(res)) markFailed(host, kind);
        last = res;
        continue;
      }
      return res;
    } catch (error) {
      markFailed(host, kind);
      lastError = error;
    }
  }
  if (last) return last;
  throw lastError;
}
