# Contract deployment

Three contracts, deployed in dependency order. All of them go to
Robinhood Chain — testnet (46630) first, mainnet (4663) only once the
testnet run has been exercised end to end.

| Contract | What it does | Owner should be |
|---|---|---|
| `TeamFootyCards` | ERC-1155 player cards, per-player supply caps | Multi-sig |
| `TeamFootyRewardsPool` | Holds USDG fees, pays out per-comp merkle claims | Multi-sig |
| `TeamFootyMarket` | Atomic card↔USDG swaps, fee split on-chain | Multi-sig |

USDG is **not** deployed by us — it is Paxos-issued and native to
Robinhood Chain. Point `NEXT_PUBLIC_USDG_CONTRACT` at the canonical
address; do not deploy your own.

## Before you start

`.env.local` needs:

```
ADMIN_PRIVATE_KEY=...            # deployer, pays gas
RPC_URL=...                      # private endpoint, not the public one
NEXT_PUBLIC_CHAIN_ID=46630       # 4663 for mainnet
NEXT_PUBLIC_USDG_CONTRACT=0x...  # Paxos USDG on this chain
```

`ADMIN_PRIVATE_KEY` must be the same key set in Vercel. The deployer
becomes the initial owner, and if they differ the app can't call any
owner-gated function on what you just deployed.

Fund it with a little ETH. Robinhood Chain is an L2 — gas is
negligible, but zero is still zero.

## 1. Compile

```bash
npm run compile
```

Writes artifacts under `artifacts/contracts/`.

**If this fails with "Couldn't download compiler version list":** the
network can't reach `binaries.soliditylang.org`. Hardhat downloads solc
on demand and has no offline fallback. Either run it somewhere with
egress, or install solc from npm (`npm i -D solc@0.8.24`) and compile
through the standard-JSON interface — same compiler, same output, and
it verifies the contracts build even when Hardhat can't fetch anything.

## 2. Deploy the cards contract

```bash
npm run deploy:cards
```

Then set `NEXT_PUBLIC_CARDS_CONTRACT`.

Post-deploy:

- `setMinter(<backend wallet>, true)` — the pack-sale backend needs to
  mint. Keep this key separate from the owner key: the hot key that
  mints packs should not also be able to pause the contract or repoint
  the metadata URI.
- Register the launch wave with `registerPlayers`. **Supply caps are
  permanent** — `registerPlayer` rejects re-registration, so a cap can
  never be raised after the fact. That is what makes the scarcity claim
  checkable, and it means a typo is forever. Check the numbers twice.

## 3. Deploy the rewards pool

```bash
npm run deploy:rewards-pool
```

`REWARDS_POOL_OWNER` must be the multi-sig. See
`docs/REWARDS_POOL.md` — particularly the `A9` note on why an EOA-owned
pool is drainable by whoever holds the admin key, and the `H1`
single-cycle limitation, which must be addressed before a second cycle
ever settles.

Set `NEXT_PUBLIC_REWARDS_POOL_CONTRACT`.

## 4. Deploy the marketplace

```bash
npm run deploy:market
```

Needs the USDG address, the cards address, the rewards pool, a treasury
address and an owner.

**`MAX_FEE_BPS` is immutable.** It is the number a user can read to know
the fee will never exceed it, and raising it later means a new contract
plus migrating every live listing. The deploy script uses 1500 (15%)
against a 10% launch rate — enough headroom to tune upward, low enough
that the ceiling still means something.

Set `NEXT_PUBLIC_MARKET_CONTRACT`.

## 5. Wire the app

Users must approve the market on the cards contract
(`setApprovalForAll`) before they can list. Prompt for this at first
listing, not at signup — asking for a blanket approval before someone
has anything to sell reads badly and most users will never list.

Until the client-side buy flow is wired, trades commit off-chain and
record `on_chain_status = 'pending_escrow'`. See
`docs/DECISION_LOG.md` entries 47–48.

## What changed from the old deploy runbook

The previous version of this file was about redeploying the cards
contract to get `adminTransfer` into its bytecode, because marketplace
transfers were silently reverting without it.

That whole approach is gone. `adminTransfer` moved tokens out of any
address without approval — workable when every wallet was custodial and
the assets were testnet play-money, and not workable now that users hold
their own keys and pay real money. Card movement goes through the
marketplace escrow, where the seller approves the market and the swap
cannot complete without paying them.

**If you find yourself wanting an admin transfer function, the thing you
actually want is the escrow contract.**

## Verification

No block explorer verification flow is documented yet for Robinhood
Chain's Blockscout instance. Until it is, keep the exact compiler
version, optimizer settings (`runs: 200`, `viaIR: true`) and constructor
arguments recorded alongside each deployment — verification after the
fact is painful without them.
