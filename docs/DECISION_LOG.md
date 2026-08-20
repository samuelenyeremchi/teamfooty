# Autonomous decision log

Decisions taken without sign-off during the S26/27 rebuild build-out,
recorded so they can be reviewed and reversed cheaply.

Each entry states what was decided, why, what it would cost to change,
and where in the code it lives. **Everything here is a proposal that
shipped** — none of it is load-bearing enough that reversing it is
expensive, unless the entry says otherwise.

Settled decisions (the ones made with sign-off) live in
`docs/REBUILD_S2627.md`. This file is only the calls made while nobody
was available to ask.

Format: newest last. `REVERSAL COST` is the honest estimate of undoing it.

---

## 1. Testnet is the default chain, not mainnet

`ACTIVE_CHAIN` resolves to Robinhood testnet (46630) unless
`NEXT_PUBLIC_CHAIN_ID` is exactly `4663`.

**Why:** a missing or fat-fingered env var should land on the network
where mistakes are free rather than the one holding real USDG. The
failure mode of the opposite default — prod config silently absent,
app transacts on mainnet — is much worse than the inverse.

**REVERSAL COST:** one line in `src/lib/contracts.ts`.

## 2. Deleted the legacy prize-pool deploy script

`scripts/deploy-prize-pool.ts` and its `deploy:prize-pool` npm entry are
gone. It deployed `TeamFootyPrizePool`, superseded by
`TeamFootyRewardsPool` before the WC build stalled — the README already
labelled it "(legacy)".

`contracts/TeamFootyPrizePool.sol` is left in place; deleting a contract
that may still hold state on a live chain is not a call to make
unilaterally.

**REVERSAL COST:** `git revert`. The script is recoverable from history.

## 3. Retired the onboarding faucet (POST /api/balance → 410)

The one-time $100 play-money faucet is gone, along with `mintMockUsdc`.

**Why:** two independent reasons. USDG is Paxos-issued so we cannot mint
it — there is no privileged role to call. And the rebuild is all-paid,
so free starting credit contradicts the funnel decision regardless.

Returns 410 (not 404) so a stale client gets "deliberately removed"
rather than "misrouted". `users.balance` and the GET read are untouched
for now — they become an on-chain USDG read when escrow lands, and
ripping them out early would break the marketplace mid-migration.

**REVERSAL COST:** moderate. The DB-side RPC (`claim_season_zero_faucet`,
migration 023) is untouched, so restoring means restoring the handler,
not the schema.

## 4. Kept MockUSDC.sol, relabelled as test-only

Production settles in real USDG. MockUSDC is retained as a local-testing
stand-in for environments with no USDG deployment, with a header warning
never to point `NEXT_PUBLIC_USDG_CONTRACT` at it on mainnet.

**Why not delete:** local and CI testing still needs an ERC-20 we can
mint into test wallets. Deleting it would mean re-inventing one.

**REVERSAL COST:** delete the file.

## 5. `transferUsdg` left in place but marked non-functional

The marketplace settlement path still calls `adminTransfer`, which real
USDG does not implement. It is retained so the code compiles while the
escrow contract is built, with a loud header on both the function and
its module saying it cannot work against real USDG.

**Why not fix now:** fixing it *is* the escrow contract — the whole
custody rework. Stubbing something that pretends to work would be worse
than a compile-time-honest placeholder.

**⚠ This is the one entry that is genuinely load-bearing:** the
marketplace must not be pointed at mainnet USDG until this is replaced.
