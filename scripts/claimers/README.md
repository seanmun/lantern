# HEX claimers study

How much is still in the wallets of people who claimed free HEX with their Bitcoin, next to HEX's market cap. The result is the `/claimers` page.

## Run it

```bash
npm run claimers            # all four steps
npm run claimers -- bitcoin # one step: claims, bitcoin, evm or summary
```

Every step can be stopped and rerun. No API key is required; `ALCHEMY_API_KEY` and `COINGECKO_API_KEY` are used when set.

| Step | What it does | Time |
|---|---|---|
| `claims` | Reads every `Claim` event from the HEX contract and rebuilds each Bitcoin address. Skipped once done; `--force` refetches. | 1 min |
| `bitcoin` | Current balance of each claimed Bitcoin address, in both address forms. Skips addresses fetched in the last 7 days; `--force` refetches all. | 50 min |
| `evm` | What each claiming wallet holds on Ethereum and PulseChain. Always refetches. | 5 min |
| `tokens` | Other tokens in the claim wallets behind Bitcoin addresses that still hold bitcoin, on both chains, with DEX prices. Skips wallets scanned in the last 7 days; `--force` rescans. | 30 min |
| `summary` | Fetches prices and market cap, and writes `src/data/claimers.json`. `--partial` allows missing Bitcoin balances. | seconds |

To refresh the page: run all steps, then commit `src/data/claimers.json`.

## Where the data lives

- `.cache/claimers/claimers.db` (SQLite, ignored by git): one row per claim, per Bitcoin address and per wallet and chain, including the Bitcoin-to-wallet mapping and the raw balance responses.
- `src/data/claimers.json` (committed): totals and distributions only. Any group with fewer than ten members is folded into its neighbour. Per-address data never leaves the cache; do not add a lookup to the page.

## Sources

- **Claims:** `eth_getLogs` on PulseChain's public RPC. The claim phase ended in November 2020, before PulseChain copied Ethereum in May 2023, so it serves the same logs without an archive key. The event layout was checked against the verified contract's ABI on Sourcify, and the claim count against the contract's `claimedBtcAddrCount`.
- **Bitcoin balances:** Blockchain.com's multi-address balance endpoint, 150 addresses per request, one request every ten seconds. Per-address indexers (mempool.space, blockstream.info) rate-limit a crawl this size within minutes.
- **Wallet holdings:** Multicall3 against current state on each chain.
- **Other tokens:** Blockscout's token list per wallet (eth.blockscout.com, api.scan.pulsechain.com) and DexScreener for unlisted prices.
- **Prices:** CoinGecko for BTC, ETH and PLS; DexScreener's deepest pool for HEX on each chain; Blockchain.com's daily average for BTC on the snapshot date.

## Definitions

- **Snapshot balance:** `rawSatoshis` in the claim event, the address's balance at the Bitcoin snapshot of 2 December 2019.
- **A claim's address:** the address the claim's flags describe plus, unless it is P2SH-wrapped, the other form of the same key (legacy `1…` and native segwit `bc1q…` share one key hash, and the claim records only the hash). Their balances are added together.
- **Still there:** the smaller of the address's balance today and its snapshot balance. Everything else is "moved", which does not mean sold; the study does not follow coins to other addresses.
- **Wallet holds HEX:** the claim wallet has at least 1 HEX, liquid or staked, on Ethereum or PulseChain. Reported per band for the addresses that still hold any bitcoin, and left out where fewer than 10 addresses do.
- **Other tokens:** for the claim wallets behind addresses that still hold bitcoin, the tokens each chain's Blockscout explorer lists, minus HEX and the three stablecoins counted above, and minus tokens the portfolio's filters treat as scams (explorer scam flag, unlisted mass airdrops, names advertising a site). A listed token (the Ethereum explorer carries a CoinGecko rate) is valued at that rate. Any other token is valued at the price in its deepest DEX pool, if the pool holds at least $1,000, and a wallet's holding is never valued above what that pool holds.
- **Stake value:** a running stake is its principal plus interest so far. A stake whose term has finished but was never ended is what ending it today would return, after late penalties. Stakes held through Hedron HSIs are included.
- **Market cap:** liquid plus staked HEX on each chain, at that chain's own price.
- **Exchange wallets:** claiming wallets found in `src/config/exchangeWallets.json`. The page offers a view without them when there are any.

## Not counted

Coins and tokens that left the claimed address or claiming wallet, NFTs, and staked positions other than HEX stakes. The headline total also leaves out tokens other than HEX and three stablecoins: other tokens are only scanned for the wallets behind addresses that still hold bitcoin, and appear only in that comparison.
