# Redeploying TeamFootyCards

The contract currently deployed at `0xC98E2fAf5D1890E48aCB1a53Dce9252388cfac52`
on Base Sepolia is an older build of `contracts/TeamFootyCards.sol` — it
does not include `adminTransfer` / `adminBatchTransfer` in its bytecode.
Every marketplace transfer silently reverts because the function selector
isn't in the dispatcher, and the code path falls back to mint-to-buyer
instead of doing a real seller → buyer move.

Running the current Solidity source through a redeploy fixes this
permanently. The off-chain DB is untouched — it's the source of truth for
ownership, so nothing is lost. You just need to rebuild the on-chain
mirror against the new contract.

## Prerequisites

Make sure `.env.local` at the project root has:

```
ADMIN_PRIVATE_KEY=...           # without 0x prefix is fine
NEXT_PUBLIC_BASE_URI=...        # optional, defaults to https://teamfooty.vercel.app/api/nft-metadata/
```

`ADMIN_PRIVATE_KEY` **must be the same key** that's set as `ADMIN_PRIVATE_KEY`
in Vercel. The script uses it as the deployer, which automatically becomes
the contract owner (`Ownable(msg.sender)`). If they mismatch, the Next app
won't be able to call any `onlyOwner` function on the new contract.

Fund that wallet with ~0.02 ETH of Base Sepolia ETH before deploying
(coinbase.com/faucets/base-sepolia-faucet, or https://sepoliafaucet.base.org).

## Step 1 — Compile

```bash
npm run compile
```

Writes the ABI + bytecode to `artifacts/contracts/TeamFootyCards.sol/TeamFootyCards.json`.
If this fails with "Failed to download solc" on a locked-down network, set
`HARDHAT_SOLC_BINARY_URL` or run it from an environment that can reach
`binaries.soliditylang.org`.

## Step 2 — Deploy

```bash
npm run deploy:cards
```

Example output:

```
Deployer:       0x04340881796c3af87f55EF338bb791249680Eb94
Balance:        1.9948 ETH (Base Sepolia)
Base URI:       https://teamfooty.vercel.app/api/nft-metadata/
Bytecode size:  16918 bytes

Submitting deployment transaction...
Tx: 0xabc...
Waiting for receipt...

Deployed to:    0xNEWADDRESS...
Block:          12345678
Gas used:       3210000
BaseScan:       https://sepolia.basescan.org/address/0xNEWADDRESS...
```

Copy the `Deployed to:` address.

## Step 3 — Update Vercel env var

In Vercel dashboard → project → Settings → Environment Variables:

```
NEXT_PUBLIC_CARDS_CONTRACT = 0xNEWADDRESS...
```

Save. Vercel auto-redeploys. Wait for the new build to go live (1–2 min).

## Step 4 — Register all players on the new contract

The new contract starts with zero registered players. Register all 169
player token IDs in a single admin call:

```bash
curl -X POST https://teamfooty.vercel.app/api/admin/register-players \
  -H 'content-type: application/json' \
  -d '{"secret":"<CRON_SECRET>"}'
```

The endpoint batches the call (50 players per tx) and skips any that are
already registered.

## Step 5 — Mint existing DB cards to users' wallets on the new contract

Everyone who's already claimed a pack has cards in the Supabase DB that
need to be minted on-chain to match:

```bash
curl -X POST https://teamfooty.vercel.app/api/admin/remint-cards \
  -H 'content-type: application/json' \
  -d '{"secret":"<CRON_SECRET>"}'
```

This iterates every DB card, checks each owner's on-chain balance on the
new contract (which will be 0 across the board), and mints to catch up.
Depending on how many packs were claimed it can take a minute or two;
the endpoint's `maxDuration` is 60s so re-run if it times out — it's
idempotent (skips anyone who already has the NFT).

## Step 6 — Verify

Run the diagnose endpoint against a known trade to confirm:

```js
// In the browser console on teamfooty.vercel.app
fetch("/api/admin/diagnose-transfer", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ secret: "<CRON_SECRET>" })
}).then(r => r.json()).then(console.log)
```

In the response:

- `cardsContract` should equal the new address
- `adminIsOwner` should be `true`
- `selectorPresence["adminTransfer(address,address,uint256,uint256)"].inBytecode`
  should be **`true`** (was `false` on the old contract)

Then do a real trade. The response should come back with
`status: "transferred"` (or `"transferred_after_mint"` the first time for a
given seller) instead of `"minted_to_buyer"`.

## What about the old contract?

It stays on-chain forever (immutable) but nothing in the app looks at it
anymore. The NFTs minted to users there are effectively orphaned — not a
problem unless someone had surfaced the old contract on OpenSea and built
expectations around it, in which case you'd want to communicate the
migration.
