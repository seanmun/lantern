import { ethers } from 'ethers';
import { HEX_ABI, HEX_ADDRESS } from '@/config/hex';
import { EvmChainConfig, createProvider } from '@/chains/evm';
import { ETHEREUM_CONFIG } from '@/chains/ethereum';
import { PULSECHAIN_CONFIG } from '@/chains/pulsechain';
import { endStakeToday, getHexState, stakeYield } from '@/chains/hex';
import { HSIM_ADDRESS } from '@/chains/hedron';
import { Call, MULTICALL3, multicall, multicallInterface, openDb } from './lib';

/**
 * Step 3: what each claiming wallet holds today on Ethereum and on PulseChain
 * (the same address exists on both; PulseChain copied Ethereum in May 2023).
 *
 * Per wallet and chain: the native coin, liquid HEX, HEX stakes, HEX stakes
 * held through Hedron HSIs, and on Ethereum the three main stablecoins.
 * Current state only, so ordinary public RPCs are enough.
 *
 * A stake's value:
 *  - still running: principal plus interest earned so far;
 *  - term finished but never ended: what ending it today would return. The
 *    contract takes 1/700 per day after a 14-day grace period, so a stake
 *    abandoned for about two years is worth nothing.
 */

const hexInterface = new ethers.Interface([...HEX_ABI, 'function balanceOf(address) view returns (uint256)']);
const hsimInterface = new ethers.Interface([
  'function hsiCount(address user) view returns (uint256)',
  'function hsiLists(address, uint256) view returns (address)',
  'function balanceOf(address owner) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
  'function hsiToken(uint256) view returns (address)',
]);
const erc20 = new ethers.Interface(['function balanceOf(address) view returns (uint256)']);

const STABLECOINS: Record<string, { address: string; decimals: number }[]> = {
  ethereum: [
    { address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6 },  // USDC
    { address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6 },  // USDT
    { address: '0x6B175474E89094C44Da98b954EedeAC495271d0F', decimals: 18 }, // DAI
  ],
};

const uint = (data: string | null) => (data ? BigInt(data.slice(0, 66)) : BigInt(0));
const addr = (data: string | null) => (data ? ethers.getAddress('0x' + data.slice(26, 66)) : null);

async function chainHoldings(config: EvmChainConfig, wallets: string[]) {
  const provider = createProvider(config);
  const chain = config.key;
  const stables = STABLECOINS[chain] ?? [];
  const state = await getHexState(chain, provider);
  console.log(`${chain}: HEX day ${state.currentDay}, ${wallets.length.toLocaleString()} wallets`);

  // A: balances and counts
  const perWallet = 5 + stables.length;
  const basics = await multicall(provider, wallets.flatMap((w): Call[] => [
    { target: MULTICALL3, callData: multicallInterface.encodeFunctionData('getEthBalance', [w]) },
    { target: HEX_ADDRESS, callData: hexInterface.encodeFunctionData('balanceOf', [w]) },
    { target: HEX_ADDRESS, callData: hexInterface.encodeFunctionData('stakeCount', [w]) },
    { target: HSIM_ADDRESS, callData: hsimInterface.encodeFunctionData('hsiCount', [w]) },
    { target: HSIM_ADDRESS, callData: hsimInterface.encodeFunctionData('balanceOf', [w]) },
    ...stables.map((s) => ({ target: s.address, callData: erc20.encodeFunctionData('balanceOf', [w]) })),
  ]), `${chain} balances`);
  if (basics.slice(0, perWallet * 20).every((r) => r === null)) throw new Error(`${chain}: every balance call failed`);

  const rows = wallets.map((wallet, i) => {
    const at = i * perWallet;
    return {
      wallet,
      native: uint(basics[at]),
      hexLiquid: uint(basics[at + 1]),
      stakeCount: Number(uint(basics[at + 2])),
      hsiPlain: Number(uint(basics[at + 3])),
      hsiTokens: Number(uint(basics[at + 4])),
      stablesUsd: stables.reduce((sum, s, k) => sum + Number(ethers.formatUnits(uint(basics[at + 5 + k]), s.decimals)), 0),
      stakeValue: BigInt(0),
      lateLost: BigInt(0),
      hsiCount: 0,
    };
  });

  // B: the wallets' own stakes, and where their HSIs live
  type Ref = { row: number; kind: 'stake' | 'hsi' | 'token' };
  const refs: Ref[] = [];
  const calls: Call[] = [];
  rows.forEach((r, row) => {
    for (let i = 0; i < r.stakeCount; i++) {
      refs.push({ row, kind: 'stake' });
      calls.push({ target: HEX_ADDRESS, callData: hexInterface.encodeFunctionData('stakeLists', [r.wallet, i]) });
    }
    for (let i = 0; i < r.hsiPlain; i++) {
      refs.push({ row, kind: 'hsi' });
      calls.push({ target: HSIM_ADDRESS, callData: hsimInterface.encodeFunctionData('hsiLists', [r.wallet, i]) });
    }
    for (let i = 0; i < r.hsiTokens; i++) {
      refs.push({ row, kind: 'token' });
      calls.push({ target: HSIM_ADDRESS, callData: hsimInterface.encodeFunctionData('tokenOfOwnerByIndex', [r.wallet, i]) });
    }
  });
  const second = await multicall(provider, calls, `${chain} stakes`);

  const addStake = (row: number, data: string | null) => {
    if (!data) return;
    const s = hexInterface.decodeFunctionResult('stakeLists', data);
    const stake = { stakedHearts: s.stakedHearts as bigint, stakeShares: s.stakeShares as bigint, lockedDay: Number(s.lockedDay), stakedDays: Number(s.stakedDays) };
    if (state.currentDay >= stake.lockedDay + stake.stakedDays) {
      const end = endStakeToday(state, stake);
      rows[row].stakeValue += end.returnHearts;
      rows[row].lateLost += end.penaltyHearts;
    } else {
      rows[row].stakeValue += stake.stakedHearts + stakeYield(state, stake).interestHearts;
    }
  };

  const hsiOwners: number[] = [];
  const hsiAddresses: string[] = [];
  const tokenOwners: number[] = [];
  const tokenIds: bigint[] = [];
  refs.forEach((ref, i) => {
    if (ref.kind === 'stake') addStake(ref.row, second[i]);
    else if (ref.kind === 'hsi') {
      const a = addr(second[i]);
      if (a && a !== ethers.ZeroAddress) { hsiOwners.push(ref.row); hsiAddresses.push(a); }
    } else if (second[i]) { tokenOwners.push(ref.row); tokenIds.push(uint(second[i])); }
  });

  // C: tokenized HSIs → their instance address
  const tokenInstances = await multicall(provider, tokenIds.map((id) => ({ target: HSIM_ADDRESS, callData: hsimInterface.encodeFunctionData('hsiToken', [id]) })), `${chain} HSI tokens`);
  tokenInstances.forEach((data, i) => {
    const a = addr(data);
    if (a && a !== ethers.ZeroAddress) { hsiOwners.push(tokenOwners[i]); hsiAddresses.push(a); }
  });

  // D: each HSI holds exactly one stake
  const hsiStakes = await multicall(provider, hsiAddresses.map((a) => ({ target: HEX_ADDRESS, callData: hexInterface.encodeFunctionData('stakeLists', [a, 0]) })), `${chain} HSI stakes`);
  hsiStakes.forEach((data, i) => {
    if (!data) return;
    rows[hsiOwners[i]].hsiCount++;
    addStake(hsiOwners[i], data);
  });

  return rows;
}

export async function evm() {
  const db = openDb();
  const wallets = (db.prepare('SELECT DISTINCT eth_address AS a FROM claims ORDER BY a').all() as { a: string }[]).map((r) => ethers.getAddress(r.a));
  const save = db.prepare(`INSERT OR REPLACE INTO evm_holdings
    (chain, address, native_wei, hex_liquid, stake_count, hsi_count, stake_value_hearts, late_lost_hearts, stables_usd, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  for (const config of [ETHEREUM_CONFIG, PULSECHAIN_CONFIG]) {
    const rows = await chainHoldings(config, wallets);
    db.exec('BEGIN');
    for (const r of rows) {
      save.run(config.key, r.wallet.toLowerCase(), r.native.toString(), r.hexLiquid.toString(), r.stakeCount, r.hsiCount, r.stakeValue.toString(), r.lateLost.toString(), r.stablesUsd, Date.now());
    }
    db.exec('COMMIT');
    const sum = (pick: (r: (typeof rows)[number]) => bigint) => rows.reduce((t, r) => t + pick(r), BigInt(0));
    console.log(`${config.key}: ${ethers.formatEther(sum((r) => r.native)).split('.')[0]} ${config.nativeSymbol}, ` +
      `${(Number(sum((r) => r.hexLiquid)) / 1e8).toLocaleString('en-US', { maximumFractionDigits: 0 })} liquid HEX, ` +
      `${(Number(sum((r) => r.stakeValue)) / 1e8).toLocaleString('en-US', { maximumFractionDigits: 0 })} HEX in ${rows.reduce((t, r) => t + r.stakeCount + r.hsiCount, 0).toLocaleString()} stakes ` +
      `(${(Number(sum((r) => r.lateLost)) / 1e8).toLocaleString('en-US', { maximumFractionDigits: 0 })} HEX already lost to late penalties)`);
  }
}
