import { Asset } from '@/types';
import { HEX_ADDRESS } from '@/config/hex';
import { chainLabel } from '@/config/chainDisplay';
import { hideAmount, privateUSD } from '@/utils/blind';

/**
 * The HEX page's headline: liquid HEX, staked HEX (principal + interest so
 * far) and T-Shares. Values use each chain's own HEX price (eHEX and pHEX
 * are different assets), so the combined view sums dollars, never prices.
 */

export interface HexChainTotals {
  liquidHex: number;
  liquidUSD: number;
  stakedHex: number; // principal + interest earned so far
  stakedUSD: number;
  tShares: number;
}

const HEX = HEX_ADDRESS.toLowerCase();

export function hexTotals(assets: Asset[]): Map<string, HexChainTotals> {
  const byChain = new Map<string, HexChainTotals>();
  const get = (chain: string) => {
    let t = byChain.get(chain);
    if (!t) byChain.set(chain, (t = { liquidHex: 0, liquidUSD: 0, stakedHex: 0, stakedUSD: 0, tShares: 0 }));
    return t;
  };
  for (const a of assets) {
    if (a.type === 'token' && a.contractAddress?.toLowerCase() === HEX && !a.pool) {
      const t = get(a.chain);
      t.liquidHex += Number(a.balanceFormatted);
      t.liquidUSD += a.valueUSD ?? 0;
    } else if (a.type === 'stake' && a.stake) {
      const t = get(a.chain);
      t.stakedHex += Number(a.balanceFormatted) + a.stake.interestHex;
      t.stakedUSD += a.valueUSD ?? 0;
      t.tShares += a.stake.tShares;
    }
  }
  return byChain;
}

const fmtHex = (v: number) =>
  hideAmount(v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v.toLocaleString('en-US', { maximumFractionDigits: 0 }));
const fmtShares = (v: number) => hideAmount(v.toLocaleString('en-US', { maximumFractionDigits: v >= 100 ? 1 : 3 }));
const TICKER: Record<string, string> = { ethereum: 'eHEX', pulsechain: 'pHEX' };

export function HexGlance({ assets }: { assets: Asset[] }) {
  const byChain = hexTotals(assets);
  const chains = [...byChain.keys()].sort();
  if (chains.length === 0) return null;
  const sum = (k: keyof HexChainTotals) => chains.reduce((s, c) => s + byChain.get(c)![k], 0);
  const split = chains.length > 1;

  const tiles: { label: string; value: string; usd: string | null; parts: string[] }[] = [
    {
      label: 'Liquid HEX',
      value: `${fmtHex(sum('liquidHex'))} HEX`,
      usd: privateUSD(sum('liquidUSD')),
      parts: chains.map((c) => `${TICKER[c] ?? chainLabel(c)} ${fmtHex(byChain.get(c)!.liquidHex)} · ${privateUSD(byChain.get(c)!.liquidUSD)}`),
    },
    {
      label: 'Staked HEX',
      value: `${fmtHex(sum('stakedHex'))} HEX`,
      usd: privateUSD(sum('stakedUSD')),
      parts: chains.map((c) => `${TICKER[c] ?? chainLabel(c)} ${fmtHex(byChain.get(c)!.stakedHex)} · ${privateUSD(byChain.get(c)!.stakedUSD)}`),
    },
    {
      label: 'T-Shares',
      value: fmtShares(sum('tShares')),
      usd: null,
      parts: chains.map((c) => `${chainLabel(c)} ${fmtShares(byChain.get(c)!.tShares)}`),
    },
  ];
  const totalHex = sum('liquidHex') + sum('stakedHex');
  const totalUSD = sum('liquidUSD') + sum('stakedUSD');

  return (
    <div className="mb-6">
      <dl className="grid gap-3 md:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-2xl border border-line bg-surface p-5">
            <dt className="text-[13px] font-semibold text-muted">{t.label}</dt>
            <dd className="mt-1 text-3xl font-extrabold tracking-tight tabular-nums text-ink">{t.value}</dd>
            {t.usd && <dd className="text-lg font-bold tabular-nums text-muted">{t.usd}</dd>}
            {t.label === 'Staked HEX' && <dd className="text-[13px] text-muted">principal + interest so far</dd>}
            {split && (
              <dd className="mt-2 space-y-0.5 border-t border-line pt-2 text-[13px] tabular-nums text-muted">
                {t.parts.map((p) => <div key={p}>{p}</div>)}
              </dd>
            )}
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[13px] text-muted">
        All HEX together: <span className="font-semibold tabular-nums text-ink">{fmtHex(totalHex)} HEX</span> ·{' '}
        <span className="font-semibold tabular-nums text-ink">{privateUSD(totalUSD)}</span>
        {split && ' (eHEX and pHEX each at their own price)'}
      </p>
    </div>
  );
}
