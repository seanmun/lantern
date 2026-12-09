'use client';

import { ReactNode, useEffect, useRef, useState } from 'react';
import { BtcBand, ClaimersSummary, ClaimersView, WalletGroup, WealthKey } from '@/types/claimers';

/**
 * The HEX claimers study: what wallets that claimed free HEX with Bitcoin hold
 * today, beside HEX's market cap. Aggregates only (see scripts/claimers).
 */

const num = (v: number, digits = 0) => v.toLocaleString('en-US', { maximumFractionDigits: digits });
const pct = (v: number) => (v > 0 && v < 0.001 ? 'under 0.1%' : `${(v * 100).toLocaleString('en-US', { maximumFractionDigits: v < 0.1 ? 1 : 0 })}%`);
function usd(v: number): string {
  if (v >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `$${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e3) return `$${(v / 1e3).toFixed(0)}K`;
  return `$${v.toFixed(0)}`;
}
const big = (v: number) => (v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : num(v));

// Fixed colour per asset group (categorical slots, in order)
const GROUPS: { key: string; label: string; color: string; parts: WealthKey[] }[] = [
  { key: 'btc', label: 'Bitcoin', color: 'var(--color-cat-1)', parts: ['btc'] },
  { key: 'eth', label: 'Ether', color: 'var(--color-cat-2)', parts: ['eth'] },
  { key: 'hex', label: 'HEX', color: 'var(--color-cat-3)', parts: ['ehexLiquid', 'ehexStaked', 'phexLiquid', 'phexStaked'] },
  { key: 'other', label: 'Stablecoins and PLS', color: 'var(--color-cat-4)', parts: ['stables', 'pls'] },
];
const HEX_COLOR = GROUPS[2].color;
const STILL_COLOR = 'var(--color-cat-1)';
const MOVED_COLOR = 'var(--color-cat-other)';
const OTHER_COINS_COLOR = 'var(--color-cat-4)';

interface Segment { label: string; value: number; color: string }

/** One horizontal bar of touching segments, drawn against a shared maximum. */
function Bar({ segments, max, height = 28 }: { segments: Segment[]; max: number; height?: number }) {
  const total = segments.reduce((t, s) => t + s.value, 0);
  return (
    <div className="flex gap-0.5" style={{ width: `${Math.max(0.5, (total / max) * 100)}%`, height }} role="img"
      aria-label={segments.map((s) => `${s.label}: ${usd(s.value)}`).join(', ')}>
      {segments.filter((s) => s.value > 0).map((s) => (
        <div key={s.label} title={`${s.label}: ${usd(s.value)}`} className="min-w-[2px] first:rounded-l last:rounded-r"
          style={{ flexGrow: s.value, flexBasis: 0, background: s.color }} />
      ))}
    </div>
  );
}

/** A share of a whole, as a thin track. */
function Share({ value, color, label }: { value: number; color: string; label: string }) {
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-soft" role="img" aria-label={label} title={label}>
      <div className="h-full rounded-full" style={{ width: `${Math.min(100, value * 100)}%`, background: color, minWidth: value > 0 ? 2 : 0 }} />
    </div>
  );
}

function Card({ title, lead, children }: { title: string; lead?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
      <h2 className="text-xl font-bold text-ink">{title}</h2>
      {lead && <p className="mt-1 max-w-3xl text-muted">{lead}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl bg-soft p-4">
      <div className="text-sm text-muted">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums text-ink">{value}</div>
      {note && <div className="mt-0.5 text-xs text-muted">{note}</div>}
    </div>
  );
}

const Swatch = ({ color }: { color: string }) => <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: color }} />;

interface FlowLink { from: string; to: string; value: number; of: number; color: string; sy: number; ty: number; x0: number; x1: number }

/**
 * Claimed addresses, split by whether they still hold bitcoin, then by whether
 * the wallet that claimed for them still holds HEX. Band height is the number
 * of addresses.
 */
function ClaimFlow({ flow }: { flow: ClaimersView['flow'] }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(880);
  const [tip, setTip] = useState<{ i: number; x: number; y: number } | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const withBtc = flow.withBtcHex + flow.withBtcNoHex;
  const emptied = flow.emptiedHex + flow.emptiedNoHex;
  const hex = flow.withBtcHex + flow.emptiedHex;
  const noHex = flow.withBtcNoHex + flow.emptiedNoHex;
  const total = withBtc + emptied;
  if (total === 0) return null;

  const H = 300, GAP = 18, NODE = 12, LEFT = 128, RIGHT = 196, TOP = 6;
  const k = (H - GAP) / total;
  const x = [LEFT, LEFT + (width - LEFT - RIGHT - NODE) / 2, width - RIGHT - NODE];
  const yBtc = 0, yEmptied = withBtc * k + GAP, yHex = 0, yNoHex = hex * k + GAP, ySource = GAP / 2;
  const nodes = [
    { label: 'Claimed addresses', value: total, x: x[0], y: ySource, color: 'var(--color-muted)' },
    { label: 'Still hold bitcoin', value: withBtc, x: x[1], y: yBtc, color: STILL_COLOR },
    { label: 'Emptied', value: emptied, x: x[1], y: yEmptied, color: MOVED_COLOR },
    { label: 'Claim wallet holds HEX', value: hex, x: x[2], y: yHex, color: HEX_COLOR },
    { label: 'Claim wallet holds no HEX', value: noHex, x: x[2], y: yNoHex, color: MOVED_COLOR },
  ];
  const links: FlowLink[] = [
    { from: 'Claimed addresses', to: 'Still hold bitcoin', value: withBtc, of: total, color: STILL_COLOR, sy: ySource, ty: yBtc, x0: x[0], x1: x[1] },
    { from: 'Claimed addresses', to: 'Emptied', value: emptied, of: total, color: MOVED_COLOR, sy: ySource + withBtc * k, ty: yEmptied, x0: x[0], x1: x[1] },
    { from: 'Still hold bitcoin', to: 'Claim wallet holds HEX', value: flow.withBtcHex, of: withBtc, color: STILL_COLOR, sy: yBtc, ty: yHex, x0: x[1], x1: x[2] },
    { from: 'Still hold bitcoin', to: 'Claim wallet holds no HEX', value: flow.withBtcNoHex, of: withBtc, color: STILL_COLOR, sy: yBtc + flow.withBtcHex * k, ty: yNoHex, x0: x[1], x1: x[2] },
    { from: 'Emptied', to: 'Claim wallet holds HEX', value: flow.emptiedHex, of: emptied, color: MOVED_COLOR, sy: yEmptied, ty: yHex + flow.withBtcHex * k, x0: x[1], x1: x[2] },
    { from: 'Emptied', to: 'Claim wallet holds no HEX', value: flow.emptiedNoHex, of: emptied, color: MOVED_COLOR, sy: yEmptied + flow.emptiedHex * k, ty: yNoHex + flow.withBtcNoHex * k, x0: x[1], x1: x[2] },
  ].filter((l) => l.value > 0);
  const ribbon = (l: FlowLink) => {
    const a = l.x0 + NODE, b = l.x1, m = (a + b) / 2, h = Math.max(1, l.value * k);
    return `M${a},${l.sy} C${m},${l.sy} ${m},${l.ty} ${b},${l.ty} L${b},${l.ty + h} C${m},${l.ty + h} ${m},${l.sy + h} ${a},${l.sy + h} Z`;
  };
  const describe = (l: FlowLink) => `${num(l.value)} addresses (${pct(l.value / l.of)} of ${l.from.toLowerCase()})`;
  const shown = tip && links[tip.i];

  return (
    <div className="overflow-x-auto">
      <div ref={wrap} className="relative min-w-[620px]" onMouseLeave={() => setTip(null)}>
        <svg width={width} height={H + TOP * 2} role="img"
          aria-label={`Of ${num(total)} claimed addresses, ${num(withBtc)} still hold bitcoin and ${num(emptied)} are emptied. ${num(flow.withBtcHex)} of those still holding bitcoin, and ${num(flow.emptiedHex)} of the emptied, belong to a claim wallet that still holds HEX.`}>
          <g transform={`translate(0,${TOP})`}>
            {links.map((l, i) => (
              <path key={`${l.from}-${l.to}`} d={ribbon(l)} fill={l.color} tabIndex={0} className="outline-none transition-opacity"
                fillOpacity={tip ? (tip.i === i ? 0.75 : 0.18) : 0.42}
                onMouseMove={(e) => {
                  const box = wrap.current!.getBoundingClientRect();
                  setTip({ i, x: e.clientX - box.left, y: e.clientY - box.top });
                }}
                onFocus={() => setTip({ i, x: (l.x0 + l.x1) / 2, y: (l.sy + l.ty) / 2 + TOP })}
                onBlur={() => setTip(null)} />
            ))}
            {nodes.map((n, i) => {
              const h = Math.max(2, n.value * k);
              const anchorEnd = i === 0;
              const tx = anchorEnd ? n.x - 10 : n.x + NODE + 10;
              const ty = n.y + Math.max(h / 2, 14);
              return (
                <g key={n.label} pointerEvents="none">
                  <rect x={n.x} y={n.y} width={NODE} height={h} rx={3} fill={n.color} />
                  <text x={tx} y={ty - 3} textAnchor={anchorEnd ? 'end' : 'start'} fontSize={13} fontWeight={600} fill="var(--color-ink)">{n.label}</text>
                  <text x={tx} y={ty + 13} textAnchor={anchorEnd ? 'end' : 'start'} fontSize={12} fill="var(--color-muted)" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {num(n.value)}{i > 0 && ` (${pct(n.value / total)})`}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
        {tip && shown && (
          <div className="pointer-events-none absolute z-10 w-max max-w-[260px] rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg"
            style={{ left: Math.min(tip.x + 12, width - 270), top: tip.y + 12 }}>
            <div className="font-semibold text-ink">{shown.from} → {shown.to}</div>
            <div className="mt-0.5 tabular-nums text-muted">{describe(shown)}</div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The bitcoin of a group of claimed addresses, next to the HEX and the other
 * coins in the claim wallets behind them. Squares whose areas are to scale: a
 * bar would leave the HEX a sliver too thin to see. `scaleUsd` is the value
 * drawn at full size, shared by both comparisons so their squares compare.
 */
function HoldersCompare({ holders, prices, scaleUsd, btcLabel, btcRow, btcColor, note }: {
  holders: WalletGroup; prices: ClaimersSummary['prices']; scaleUsd: number;
  btcLabel: string; btcRow: string; btcColor: string; note: string;
}) {
  const ehex = holders.ehexLiquid + holders.ehexStaked;
  const phex = holders.phexLiquid + holders.phexStaked;
  const btcUsd = holders.btc * prices.btc;
  const ehexUsd = ehex * prices.ehex;
  const phexUsd = phex * prices.phex;
  const hexUsd = ehexUsd + phexUsd;
  if (holders.addresses === 0 || btcUsd <= 0) return null;
  const tokens = holders.tokens;
  const ethUsd = holders.eth * prices.eth;
  const plsUsd = holders.pls * prices.pls;
  const otherUsd = ethUsd + plsUsd + holders.stables + (tokens ? tokens.ethereumUsd + tokens.pulsechainUsd : 0);
  const SIDE = 200;
  const side = (value: number) => Math.max(2, SIDE * Math.sqrt(value / scaleUsd));
  const rows: [string, string, string, string?][] = [
    [btcRow, `${num(holders.btc)} BTC`, usd(btcUsd), btcColor],
    ['HEX in their claim wallets', big(ehex + phex), usd(hexUsd), HEX_COLOR],
    ['eHEX', `${big(ehex)} (${pct(ehex > 0 ? holders.ehexStaked / ehex : 0)} staked)`, usd(ehexUsd)],
    ['pHEX', `${big(phex)} (${pct(phex > 0 ? holders.phexStaked / phex : 0)} staked)`, usd(phexUsd)],
    ['Other coins in their claim wallets', '', usd(otherUsd), OTHER_COINS_COLOR],
    ['Ether', `${num(holders.eth)} ETH`, usd(ethUsd)],
    ['USDC, USDT and DAI on Ethereum', '', usd(holders.stables)],
    ...(tokens ? [['Other tokens on Ethereum', '', usd(tokens.ethereumUsd)] as [string, string, string]] : []),
    ['PLS', big(holders.pls), usd(plsUsd)],
    ...(tokens ? [['Other tokens on PulseChain', '', usd(tokens.pulsechainUsd)] as [string, string, string]] : []),
  ];
  return (
    <div className="flex flex-wrap items-end gap-x-10 gap-y-5">
      <div className="flex items-end gap-4" role="img" aria-label={`${btcLabel} worth ${usd(btcUsd)} beside HEX worth ${usd(hexUsd)} and other coins worth ${usd(otherUsd)}, drawn as squares with areas to scale`}>
        <div>
          <div className="rounded" title={`${btcLabel}: ${usd(btcUsd)}`} style={{ width: side(btcUsd), height: side(btcUsd), background: btcColor }} />
          <div className="mt-2 text-sm font-semibold text-ink">{btcLabel} <span className="tabular-nums">{usd(btcUsd)}</span></div>
        </div>
        <div>
          <div className="rounded-[2px]" title={`HEX: ${usd(hexUsd)}`} style={{ width: side(hexUsd), height: side(hexUsd), background: HEX_COLOR }} />
          <div className="mt-2 text-sm font-semibold text-ink">HEX <span className="tabular-nums">{usd(hexUsd)}</span></div>
        </div>
        <div>
          <div className="rounded-[3px]" title={`Other coins: ${usd(otherUsd)}`} style={{ width: side(otherUsd), height: side(otherUsd), background: OTHER_COINS_COLOR }} />
          <div className="mt-2 text-sm font-semibold text-ink">Other coins <span className="tabular-nums">{usd(otherUsd)}</span></div>
        </div>
      </div>
      <div className="min-w-[280px] flex-1">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left text-xs text-muted">
              <th className="py-2 pr-3 font-semibold">Held today</th>
              <th className="py-2 pr-3 text-right font-semibold">Amount</th>
              <th className="py-2 text-right font-semibold">Value</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, amount, value, color]) => (
              <tr key={label} className="border-b border-line last:border-0">
                <td className={`py-2.5 pr-3 ${color ? 'font-semibold text-ink' : 'pl-[18px] text-muted'}`}>
                  <span className="flex items-center gap-2">{color && <Swatch color={color} />}{label}</span>
                </td>
                <td className={`py-2.5 pr-3 text-right tabular-nums ${color ? 'text-ink' : 'text-muted'}`}>{amount}</td>
                <td className={`py-2.5 text-right tabular-nums ${color ? 'font-semibold text-ink' : 'text-muted'}`}>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted">
          {note}
          {tokens && <> Other tokens are found the way the portfolio finds them, with scam and airdrop tokens filtered out. A token counts only if it is listed with a market cap or
            trades in a DEX pool, and an unlisted holding is never valued above what its pool holds.
            {tokens.walletsScanned < holders.wallets && <> {num(tokens.walletsScanned)} of {num(holders.wallets)} wallets were scanned.</>}</>}
        </p>
      </div>
    </div>
  );
}

function BtcTable({ bands, first }: { bands: BtcBand[]; first: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="py-2 pr-3 font-semibold">{first}</th>
            <th className="py-2 pr-3 text-right font-semibold">Addresses</th>
            <th className="py-2 pr-3 text-right font-semibold">BTC at snapshot</th>
            <th className="py-2 pr-3 text-right font-semibold">Still there</th>
            <th className="w-[22%] py-2 pr-3 font-semibold">Share still there</th>
            <th className="py-2 text-right font-semibold">Still hold BTC, wallet holds HEX</th>
          </tr>
        </thead>
        <tbody>
          {bands.map((b) => {
            const share = b.snapshotBtc > 0 ? b.stillBtc / b.snapshotBtc : 0;
            return (
              <tr key={b.label} className="border-b border-line last:border-0">
                <td className="py-2.5 pr-3 font-semibold text-ink">{b.label}</td>
                <td className="py-2.5 pr-3 text-right tabular-nums text-ink">{num(b.addresses)}</td>
                <td className="py-2.5 pr-3 text-right tabular-nums text-ink">{num(b.snapshotBtc)}</td>
                <td className="py-2.5 pr-3 text-right tabular-nums text-ink">{num(b.stillBtc)}</td>
                <td className="py-2.5 pr-3">
                  <div className="flex items-center gap-2">
                    <Share value={share} color={STILL_COLOR} label={`${pct(share)} of ${b.label} snapshot BTC is still at the same address`} />
                    <span className="w-16 shrink-0 text-right tabular-nums text-muted">{pct(share)}</span>
                  </div>
                </td>
                <td className="py-2.5 text-right tabular-nums text-ink">
                  {b.withBtcAndHex === null
                    ? <span className="text-muted" title="Fewer than 10 addresses still hold bitcoin">Too few</span>
                    : <>{num(b.withBtcAndHex)} <span className="text-muted">of {num(b.withBtc)} ({pct(b.withBtcAndHex / b.withBtc)})</span></>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ClaimersStudy({ data }: { data: ClaimersSummary }) {
  const [exclude, setExclude] = useState(false);
  const view: ClaimersView = exclude ? data.views.exExchanges : data.views.all;
  const { prices, marketCap, claims } = data;

  const part = (key: WealthKey) => view.parts.find((p) => p.key === key)!;
  const groups = GROUPS.map((g) => ({ ...g, usd: g.parts.reduce((t, k) => t + part(k).usd, 0) }));
  const capTotal = marketCap.ethereum.totalUsd + marketCap.pulsechain.totalUsd;
  const capLiquid = marketCap.ethereum.liquidUsd + marketCap.pulsechain.liquidUsd;
  const ratio = view.totalUsd / capTotal;
  const max = Math.max(view.totalUsd, capTotal);
  const moved = view.btc.snapshotBtc - view.btc.stillBtc;
  const stillShare = view.btc.stillBtc / view.btc.snapshotBtc;
  const holdersHex = view.holders.ehexLiquid + view.holders.ehexStaked + view.holders.phexLiquid + view.holders.phexStaked;
  const holdersHexUsd = (view.holders.ehexLiquid + view.holders.ehexStaked) * prices.ehex + (view.holders.phexLiquid + view.holders.phexStaked) * prices.phex;
  const holdersRatio = holdersHexUsd > 0 ? (view.holders.btc * prices.btc) / holdersHexUsd : 0;
  const moversHex = view.movers.ehexLiquid + view.movers.ehexStaked + view.movers.phexLiquid + view.movers.phexStaked;
  const moversStaked = moversHex > 0 ? (view.movers.ehexStaked + view.movers.phexStaked) / moversHex : 0;
  const movedElsewhere = view.movedFrom.emptiedElsewhere.btc + view.movedFrom.partial.btc;
  const compareScale = Math.max(view.holders.btc, view.movers.btc) * prices.btc;
  const flowWithBtc = Math.max(1, view.flow.withBtcHex + view.flow.withBtcNoHex);
  const flowEmptied = Math.max(1, view.flow.emptiedHex + view.flow.emptiedNoHex);
  const asOf = new Date(data.generatedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });

  return (
    <div className="space-y-6">
      {data.partial && (
        <p className="rounded-xl border border-warn-line bg-warn-soft p-3 text-sm text-warn">
          Bitcoin balances were still being collected when this was generated, so every Bitcoin figure below is incomplete.
        </p>
      )}

      {data.exchangeWallets > 0 && (
        <div role="group" aria-label="Wallets included" className="inline-flex rounded-full bg-soft p-1">
          {[{ on: false, label: 'All wallets' }, { on: true, label: `Without ${data.exchangeWallets} exchange wallets` }].map((o) => (
            <button key={o.label} type="button" onClick={() => setExclude(o.on)} aria-pressed={exclude === o.on}
              className={`h-8 rounded-full px-3.5 text-sm font-bold transition-colors ${exclude === o.on ? 'bg-accent text-on-accent' : 'text-ink hover:bg-line'}`}>
              {o.label}
            </button>
          ))}
        </div>
      )}

      <Card
        title="Wealth in claimer-linked wallets, next to HEX’s market cap"
        lead={<>The {num(view.wallets)} wallets that claimed free HEX, and the {num(view.btcAddresses)} Bitcoin addresses they claimed with, hold {usd(view.totalUsd)} today.
          That is {ratio >= 1 ? `${ratio.toFixed(1)} times` : pct(ratio) + ' of'} the combined market cap of HEX on Ethereum and PulseChain.</>}
      >
        <div className="space-y-4">
          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold text-ink">HEX market cap, both chains</span>
              <span className="text-lg font-bold tabular-nums text-ink">{usd(capTotal)}</span>
            </div>
            <Bar max={max} segments={[
              { label: 'HEX on Ethereum', value: marketCap.ethereum.totalUsd, color: HEX_COLOR },
              { label: 'HEX on PulseChain', value: marketCap.pulsechain.totalUsd, color: HEX_COLOR },
            ]} />
            <p className="mt-1.5 text-xs text-muted">
              Ethereum {usd(marketCap.ethereum.totalUsd)} · PulseChain {usd(marketCap.pulsechain.totalUsd)}. Liquid and staked HEX at each chain’s own price; counting liquid HEX only, {usd(capLiquid)}.
            </p>
          </div>
          <div>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
              <span className="font-semibold text-ink">Claimer-linked wallets</span>
              <span className="text-lg font-bold tabular-nums text-ink">{usd(view.totalUsd)}</span>
            </div>
            <Bar max={max} segments={groups.map((g) => ({ label: g.label, value: g.usd, color: g.color }))} />
          </div>
        </div>

        <dl className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {groups.map((g) => (
            <div key={g.key} className="rounded-xl bg-soft p-4">
              <dt className="flex items-center gap-2 text-sm text-muted"><Swatch color={g.color} />{g.label}</dt>
              <dd className="mt-1 text-2xl font-bold tabular-nums text-ink">{usd(g.usd)}</dd>
              <dd className="mt-0.5 text-xs leading-relaxed text-muted">
                {g.key === 'btc' && <>{num(part('btc').amount)} BTC in the claimed addresses</>}
                {g.key === 'eth' && <>{num(part('eth').amount)} ETH</>}
                {g.key === 'hex' && <>eHEX: {big(part('ehexLiquid').amount)} liquid, {big(part('ehexStaked').amount)} staked. pHEX: {big(part('phexLiquid').amount)} liquid, {big(part('phexStaked').amount)} staked.</>}
                {g.key === 'other' && <>{usd(part('stables').usd)} in USDC, USDT and DAI on Ethereum; {big(part('pls').amount)} PLS</>}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-muted">
          Stakes whose term finished but were never ended have already forfeited {big(view.lateLostHex.ethereum)} eHEX and {big(view.lateLostHex.pulsechain)} pHEX to late penalties; that is not counted above.
        </p>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Bitcoin addresses that claimed" value={num(claims.btcAddresses)} note={`Into ${num(claims.ethWallets)} wallets`} />
        <Tile label="Bitcoin they held at the snapshot" value={`${num(claims.snapshotBtc)} BTC`} note={`${usd(claims.snapshotBtc * prices.btcAtSnapshot)} then, ${usd(claims.snapshotBtc * prices.btc)} at today’s price`} />
        <Tile label="HEX awarded for those claims" value={big(claims.hexAwarded)} note="As recorded by the claim events" />
        <Tile label="Claimed in the first week" value={pct(claims.firstWeekShare)} note={`Last claim ${new Date(claims.lastClaim).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })}`} />
      </div>

      <Card
        title="Still there, or moved"
        lead={<>{pct(stillShare)} of the Bitcoin held at the snapshot is still at the address it was claimed from.
          The rest has moved. Moved does not mean sold: wallets routinely send coins on to fresh addresses, and this study does not follow them.</>}
      >
        <div className="flex h-7 gap-0.5" role="img" aria-label={`${num(view.btc.stillBtc)} BTC still at the claimed address, ${num(moved)} BTC moved`}>
          <div className="min-w-[2px] rounded-l" title={`Still there: ${num(view.btc.stillBtc)} BTC`} style={{ flexGrow: view.btc.stillBtc, flexBasis: 0, background: STILL_COLOR }} />
          <div className="min-w-[2px] rounded-r" title={`Moved: ${num(moved)} BTC`} style={{ flexGrow: moved, flexBasis: 0, background: MOVED_COLOR }} />
        </div>
        <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink">
          <span className="flex items-center gap-2"><Swatch color={STILL_COLOR} />Still at the claimed address: <strong className="tabular-nums">{num(view.btc.stillBtc)} BTC</strong></span>
          <span className="flex items-center gap-2"><Swatch color={MOVED_COLOR} />Moved: <strong className="tabular-nums">{num(moved)} BTC</strong></span>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label="Addresses emptied" value={num(view.btc.emptied)} note={pct(view.btc.emptied / (view.btc.emptied + view.btc.partial + view.btc.intact)) + ' of addresses'} />
          <Tile label="Partly moved" value={num(view.btc.partial)} />
          <Tile label="Holding at least the snapshot amount" value={num(view.btc.intact)} />
          <Tile label="Never sent a transaction" value={num(view.btc.neverSpent)} note="Untouched since before the snapshot" />
        </div>

        <h3 className="mb-1 mt-6 font-bold text-ink">From claim to today, by address</h3>
        <p className="mb-3 max-w-3xl text-sm text-muted">
          Of the {num(flowWithBtc)} addresses that still hold any bitcoin, {num(view.flow.withBtcHex)} ({pct(view.flow.withBtcHex / flowWithBtc)}) belong
          to a claim wallet that still holds at least 1 HEX, liquid or staked, on Ethereum or PulseChain. Of the {num(flowEmptied)} emptied
          addresses, {num(view.flow.emptiedHex)} ({pct(view.flow.emptiedHex / flowEmptied)}) do. Band height is the number of addresses, not the amount of bitcoin.
        </p>
        <ClaimFlow flow={view.flow} />

        <h3 className="mb-1 mt-6 font-bold text-ink">What the addresses still holding bitcoin are worth, next to their HEX and other coins</h3>
        <p className="mb-4 max-w-3xl text-sm text-muted">
          The {num(view.holders.addresses)} addresses that still hold any bitcoin hold {num(view.holders.btc)} BTC between them.
          The {num(view.holders.wallets)} claim wallets behind them hold {big(holdersHex)} HEX across both chains, and {num(view.holders.walletsWithHex)} of
          those wallets hold any at all. At today’s prices the bitcoin is worth about {num(holdersRatio)} times the HEX. The same wallets also hold
          ether, PLS, stablecoins and other tokens, shown as the third square. These wallets are not pure holders: {num(movedElsewhere)} BTC has
          left their claimed addresses too, and that is part of the next comparison.
        </p>
        <HoldersCompare holders={view.holders} prices={prices} scaleUsd={compareScale} btcLabel="Bitcoin" btcRow="Bitcoin at those addresses" btcColor={STILL_COLOR}
          note="Square areas are to scale, on the same scale as the comparison below. HEX that left the claim wallet for another address is not followed, and neither is bitcoin that moved." />

        <h3 className="mb-1 mt-6 font-bold text-ink">The bitcoin that moved, next to the HEX and other coins of the wallets that moved it</h3>
        <p className="mb-4 max-w-3xl text-sm text-muted">
          {num(view.movers.btc)} BTC has left {num(view.movers.addresses)} claimed addresses, and where it went is not followed. The {num(view.movers.wallets)} claim
          wallets behind those addresses hold {big(moversHex)} HEX across both chains, {pct(moversStaked)} of it staked, and {num(view.movers.walletsWithHex)} of
          them hold any at all. The first square is the moved bitcoin at today’s price, for scale: it is not something these wallets are known to hold.
          HEX is held by the claim wallet, not by a Bitcoin address, so the {num(view.inBoth.wallets)} wallets that moved some bitcoin and kept some are in both
          comparisons, and their {big(view.inBoth.ehex + view.inBoth.phex)} HEX ({usd(view.inBoth.ehex * prices.ehex + view.inBoth.phex * prices.phex)}) is counted in each.
        </p>
        <HoldersCompare holders={view.movers} prices={prices} scaleUsd={compareScale} btcLabel="Bitcoin moved" btcRow="Bitcoin that left those addresses, at today’s price" btcColor={MOVED_COLOR}
          note="Square areas are to scale, on the same scale as the comparison above. Other tokens were looked up only for wallets that still hold bitcoin at some address." />

        <h3 className="mb-1 mt-6 font-bold text-ink">Where the moved bitcoin left from</h3>
        <p className="mb-1 max-w-3xl text-sm text-muted">
          Most of the moved bitcoin left wallets that now have nothing at any claimed address. The rest left wallets that still hold bitcoin at another
          address, or kept part of an address’s balance.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2 pr-3 font-semibold">Bitcoin that moved</th>
                <th className="py-2 pr-3 text-right font-semibold">Addresses</th>
                <th className="py-2 text-right font-semibold">BTC moved</th>
              </tr>
            </thead>
            <tbody>
              {([
                ['From wallets whose claimed addresses are all empty', view.movedFrom.emptiedWallets],
                ['From emptied addresses of wallets that still hold bitcoin at another address', view.movedFrom.emptiedElsewhere],
                ['From partly moved addresses', view.movedFrom.partial],
              ] as const).map(([label, part]) => (
                <tr key={label} className="border-b border-line">
                  <td className="py-2.5 pr-3 text-ink">{label}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums text-ink">{num(part.addresses)}</td>
                  <td className="py-2.5 text-right tabular-nums text-ink">{num(part.btc)}</td>
                </tr>
              ))}
              <tr>
                <td className="py-2.5 pr-3 font-semibold text-ink">Total moved</td>
                <td className="py-2.5 pr-3" />
                <td className="py-2.5 text-right font-semibold tabular-nums text-ink">{num(moved)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <h3 className="mb-1 mt-6 font-bold text-ink">By size of the address at the snapshot</h3>
        <p className="mb-1 text-sm text-muted">The last column counts the addresses that still hold any bitcoin, and how many of them belong to a claim wallet that still holds at least 1 HEX, liquid or staked, on Ethereum or PulseChain.</p>
        <BtcTable bands={view.bySize} first="Snapshot balance" />

        <h3 className="mb-1 mt-6 font-bold text-ink">By when the claim was made</h3>
        <p className="mb-1 text-sm text-muted">The claim window ran for 350 days from 3 December 2019. Early claims earned a bonus; later ones were reduced.</p>
        <BtcTable bands={view.byTiming} first="Claimed in" />
        <p className="mt-3 text-sm text-muted">
          What those wallets hold today, by first claim: {view.timingWealth.map((b) => `${b.label.toLowerCase()}, ${usd(b.usd)} across ${num(b.wallets)} wallets`).join('; ')}.
        </p>
      </Card>

      <Card
        title="How concentrated it is"
        lead={<>Ranked by what they hold today, the top 1% of wallets ({num(view.concentration[0].wallets)} of them) hold {pct(view.concentration[0].share)} of the total.
          The bottom half hold {pct(view.concentration[3].share)}.</>}
      >
        <div className="grid gap-8 lg:grid-cols-2">
          <div>
            <h3 className="mb-2 font-bold text-ink">Share of the total, by rank</h3>
            <div className="space-y-3">
              {view.concentration.map((c) => (
                <div key={c.label}>
                  <div className="mb-1 flex justify-between gap-3 text-sm">
                    <span className="text-ink"><span className="font-semibold">{c.label}</span> <span className="text-muted">· {num(c.wallets)} wallets</span></span>
                    <span className="tabular-nums text-ink">{pct(c.share)}</span>
                  </div>
                  <Share value={c.share} color={STILL_COLOR} label={`${c.label}: ${pct(c.share)} of the total`} />
                </div>
              ))}
            </div>
          </div>
          <div>
            <h3 className="mb-2 font-bold text-ink">Wallets by what they hold today</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th className="py-2 pr-3 font-semibold">Wallet holds</th>
                  <th className="py-2 pr-3 text-right font-semibold">Wallets</th>
                  <th className="py-2 text-right font-semibold">Together</th>
                </tr>
              </thead>
              <tbody>
                {view.wealthBands.map((b) => (
                  <tr key={b.label} className="border-b border-line last:border-0">
                    <td className="py-2.5 pr-3 font-semibold text-ink">{b.label}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-ink">{num(b.wallets)} <span className="text-muted">({pct(b.wallets / view.wallets)})</span></td>
                    <td className="py-2.5 text-right tabular-nums text-ink">{usd(b.usd)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Card>

      <Card title="How to read this">
        <div className="grid gap-8 text-sm leading-relaxed text-muted lg:grid-cols-2">
          <div>
            <h3 className="mb-2 font-bold text-ink">What it is not</h3>
            <ul className="list-disc space-y-2 pl-5">
              <li>It is wealth in claimer-linked wallets, not the wealth of HEX holders, and not buying power. Some wallets are dormant or lost, and many of these people no longer follow HEX.</li>
              <li>The Bitcoin figure is a floor. Coins that moved to another address still belong to someone, often the same person, and are not counted. The same applies to ETH and tokens that left the claiming wallet.</li>
              <li>One person can control many wallets, and one wallet can be shared or custodial, so wallets are not people.</li>
              <li>Only those who claimed are counted. That is a self-selected group of Bitcoin holders from 2019, not a sample of anyone else.</li>
              <li>Nothing here identifies a wallet. Any group with fewer than ten members is folded into the next one, and the per-address data is not published.</li>
            </ul>
          </div>
          <div>
            <h3 className="mb-2 font-bold text-ink">How it was built</h3>
            <ul className="list-disc space-y-2 pl-5">
              <li>Claims are the HEX contract’s {num(claims.count)} Claim events, which match the contract’s own count of claimed Bitcoin addresses. Each names a Bitcoin address, its balance at the snapshot of 2 December 2019, and the wallet that received the HEX.</li>
              <li>“Still there” is the smaller of an address’s balance today and its snapshot balance. An address that was emptied and refilled counts as still there.</li>
              <li>A legacy address and a native segwit address made from the same key are counted as one, because a claim records the key’s hash and not which of the two held the coins.</li>
              <li>Each wallet is read on Ethereum and on PulseChain, which copied Ethereum in May 2023: the native coin, liquid HEX, HEX stakes and stakes held through Hedron. Stablecoins are counted on Ethereum only, where they are redeemable.</li>
              <li>A running stake is worth its principal plus interest so far. One whose term finished but was never ended is worth what ending it today would return, after late penalties.</li>
              <li>HEX held through Maximus pool tokens, other tokens and NFTs are not counted.</li>
              <li>Market cap is each chain’s liquid plus staked HEX at that chain’s price. eHEX and pHEX trade separately.</li>
              {data.exchangeWallets === 0 && <li>No claiming wallet matches a list of 30,883 labelled exchange addresses, so there is no exchange-free view to show.</li>}
            </ul>
          </div>
        </div>
        <p className="mt-5 text-xs text-muted">
          Data as of {asOf} (HEX day {num(data.hexDay)}). Prices used: BTC ${num(prices.btc)} (${num(prices.btcAtSnapshot)} at the snapshot), ETH ${num(prices.eth)}, eHEX ${prices.ehex.toPrecision(3)}, pHEX ${prices.phex.toPrecision(3)}, PLS ${prices.pls.toPrecision(3)}.
          Sources: public Ethereum and PulseChain nodes, Blockchain.com, CoinGecko and DexScreener.
        </p>
      </Card>
    </div>
  );
}
