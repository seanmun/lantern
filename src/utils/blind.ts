import { formatUSD } from '@/utils/prices';

/**
 * Blind mode: hides the dollar values and token amounts of your own
 * portfolio, leaving percentages, prices and dates. For sharing a screen or a
 * screenshot.
 *
 * The switch lives on <html data-blind="on">, set before first paint in
 * layout.tsx, so formatters can read it wherever they run. The app shell
 * remounts the page when it changes, so every amount is formatted again.
 */

const KEY = 'lantern.blind';
export const MASK = '••••';
const listeners = new Set<() => void>();

export const isBlind = () => typeof document !== 'undefined' && document.documentElement.dataset.blind === 'on';

export function setBlind(on: boolean) {
  if (on) document.documentElement.dataset.blind = 'on';
  else delete document.documentElement.dataset.blind;
  try {
    if (on) localStorage.setItem(KEY, 'on');
    else localStorage.removeItem(KEY);
  } catch {
    // private mode: the choice just won't persist
  }
  listeners.forEach((l) => l());
}

export function subscribeBlind(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A token amount or other private figure, already formatted: masked in blind mode. */
export const hideAmount = (text: string) => (isBlind() ? MASK : text);

/** A dollar value of your own holdings: masked in blind mode. Use formatUSD for market prices. */
export const privateUSD = (value: number) => (isBlind() ? `$${MASK}` : formatUSD(value));
