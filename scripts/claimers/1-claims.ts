import { ethers } from 'ethers';
import { HEX_ADDRESS } from '@/config/hex';
import { createProvider } from '@/chains/evm';
import { PULSECHAIN_CONFIG } from '@/chains/pulsechain';
import { CLAIM_END_BLOCK, HEX_DEPLOY_BLOCK, btcAddress, btcAddressAlt, getMeta, mapLimit, openDb, retry, setMeta } from './lib';

/**
 * Step 1: every BTC free claim, from the HEX contract's Claim events.
 *
 * The claim phase ended in November 2020, long before PulseChain forked
 * Ethereum (May 2023), so PulseChain's public RPC serves these Ethereum logs
 * and no archive key is needed.
 *
 * Event (verified source, checked against Sourcify's ABI):
 *   Claim(uint256 data0, uint256 data1, bytes20 indexed btcAddr,
 *         address indexed claimToAddr, address indexed referrerAddr)
 *   data0: timestamp (40 bits) | rawSatoshis (56) | adjSatoshis (56) | claimFlags (8) | claimedHearts (72)
 *   data1: senderAddr (160)
 * ClaimAssist (a third party claiming for someone) was never emitted.
 */

const CLAIM = ethers.id('Claim(uint256,uint256,bytes20,address,address)');
const CLAIM_ASSIST = ethers.id('ClaimAssist(uint256,uint256,uint256,address)');
const STEP = 10_000;
const mask = (value: bigint, bits: number) => value & ((BigInt(1) << BigInt(bits)) - BigInt(1));
const topicAddress = (topic: string) => '0x' + topic.slice(26);

export async function claims(force = false) {
  const db = openDb();
  if (getMeta(db, 'claims_complete') && !force) {
    console.log('Claims already collected (use --force to refetch).');
    return;
  }
  const provider = createProvider(PULSECHAIN_CONFIG);

  const starts: number[] = [];
  for (let b = HEX_DEPLOY_BLOCK; b < CLAIM_END_BLOCK; b += STEP) starts.push(b);
  const range = (from: number, topic: string) => ({ address: HEX_ADDRESS, topics: [topic], fromBlock: from, toBlock: Math.min(from + STEP, CLAIM_END_BLOCK) - 1 });

  let fetched = 0;
  const chunks = await mapLimit(starts, 6, async (from) => {
    const logs = await retry(`logs from ${from}`, () => provider.getLogs(range(from, CLAIM)));
    fetched += logs.length;
    if (logs.length) console.log(`  blocks ${from}+ : ${logs.length} claims (${fetched.toLocaleString()} so far)`);
    return logs;
  });
  const assists = (await mapLimit(starts, 6, (from) => retry(`assist logs from ${from}`, () => provider.getLogs(range(from, CLAIM_ASSIST))))).flat();
  if (assists.length) throw new Error(`${assists.length} ClaimAssist events found: this pipeline does not decode them yet`);

  const insert = db.prepare(`INSERT OR REPLACE INTO claims
    (tx_hash, log_index, block, ts, btc_hash160, btc_address, btc_address_alt, flags, eth_address, raw_sats, adj_sats, claimed_hearts, referrer, sender)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  db.exec('BEGIN');
  for (const log of chunks.flat()) {
    const data0 = BigInt('0x' + log.data.slice(2, 66));
    const data1 = BigInt('0x' + log.data.slice(66, 130));
    const flags = Number(mask(data0 >> BigInt(152), 8));
    const hash160 = log.topics[1].slice(0, 42); // bytes20 is left-aligned in its topic
    const referrer = topicAddress(log.topics[3]);
    insert.run(
      log.transactionHash, log.index, log.blockNumber, Number(mask(data0, 40)),
      hash160, btcAddress(hash160, flags), btcAddressAlt(hash160, flags), flags, topicAddress(log.topics[2]),
      mask(data0 >> BigInt(40), 56).toString(), mask(data0 >> BigInt(96), 56).toString(), mask(data0 >> BigInt(160), 72).toString(),
      referrer === ethers.ZeroAddress ? null : referrer,
      '0x' + mask(data1, 160).toString(16).padStart(40, '0'),
    );
  }
  db.exec('COMMIT');

  // Sanity: the contract counts each claimed BTC address once
  const hex = new ethers.Contract(HEX_ADDRESS, ['function globalInfo() view returns (uint256[13])'], provider);
  const globals: bigint[] = await hex.globalInfo({ blockTag: CLAIM_END_BLOCK });
  const row = db.prepare('SELECT COUNT(*) AS n, COUNT(DISTINCT btc_address) AS btc, COUNT(DISTINCT eth_address) AS eth FROM claims').get() as { n: number; btc: number; eth: number };
  console.log(`Claims: ${row.n.toLocaleString()} · BTC addresses: ${row.btc.toLocaleString()} · ETH wallets: ${row.eth.toLocaleString()}`);
  if (BigInt(row.n) !== globals[9]) throw new Error(`Claim count ${row.n} does not match the contract's claimedBtcAddrCount ${globals[9]}`);
  console.log('Count matches the contract’s claimedBtcAddrCount.');
  setMeta(db, 'claims_complete', new Date().toISOString());
}
