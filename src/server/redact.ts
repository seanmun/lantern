/**
 * Keeps wallet addresses out of the server log.
 *
 * Errors from RPC nodes and explorers often quote the request that failed,
 * address included. Every console call on the server passes through here
 * first, and any run of 26 or more letters and digits is replaced: that
 * covers EVM addresses and call data, Bitcoin-style and Solana addresses,
 * transaction hashes and API keys, at the cost of the odd long identifier.
 */
const LONG_RUN = /[A-Za-z0-9]{26,}/g;
const MASK = '[redacted]';

export const redactText = (text: string) => text.replace(LONG_RUN, MASK);

export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value instanceof Error) return redactText(value.stack ?? `${value.name}: ${value.message}`);
  if (value === null || typeof value !== 'object') return value;
  if (depth > 3) return '[object]';
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, depth + 1)]));
}

let installed = false;

export function redactConsole() {
  if (installed) return;
  installed = true;
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => original(...args.map((a) => redact(a)));
  }
}
