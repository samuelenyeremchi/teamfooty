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

## 6. Settlement share split across the six comps

`settleCycle` basis points, summing to 10,000:

| Comp | BPS | Share |
|---|---|---|
| Pep's Madness | 3000 | 30% |
| Carlo's Stoicism | 2000 | 20% |
| Cristiano's / Lionel's / Ngolo's / Thibaut's | 1250 each | 12.5% each |

**Why this shape:** Pep's is the flagship — top-5 pool, most entrants,
the comp most people play. Carlo's is gated behind UCL eligibility so
fewer players compete for it, which argues for a smaller pot rather
than an equal one. The four stat comps split the remainder evenly
since nothing distinguishes them from each other.

`PLATFORM_OVERFLOW_BPS` is now **0**, down from 2000. Under the old
model the operator's cut came out at settlement; it now comes out at
trade time via `REWARDS_FEE_SHARE`. Taking a second cut at settlement
would double-charge players.

**REVERSAL COST:** four constants in `src/lib/utils.ts`. Nothing
downstream hardcodes the ratios — `compShareBps` is the only reader and
the sum is asserted before anything goes on-chain.

## 7. Stage weighting is per-competition, not global

`SCORING_WEIGHT_GROUP` / `SCORING_WEIGHT_KNOCKOUT` (a global 40/60) are
replaced by `getStageWeights(compId)`.

- **Single-stage comps** (Pep's, all four stat comps) → `{1, 1}`, so the
  weighted score is a plain sum. A ~38-matchday league has no stage
  boundary to weight.
- **Carlo's** → `{0.40, 0.60}`. UCL genuinely has two phases, and
  knockouts should count for more.
- **Unknown comp id** → flat, so adding a comp doesn't require touching
  this table to behave sanely.

Flat is `{1, 1}` rather than `{1, 0}` deliberately: zeroing the unused
term would make a stray knockout row silently vanish instead of being
counted. `calculateWeightedScore`'s `compId` is optional, and omitting
it means flat — which is what the cross-comp user rollup in
`scoring-pipeline.ts` wants, since applying any single comp's skew to an
aggregate spanning all of them would be meaningless.

**REVERSAL COST:** low. One map in `src/lib/utils.ts`.

## 8. `SEASON_START` placeholder date

`WORLD_CUP_START` (June 11 2026) becomes `SEASON_START`, currently
`2026-08-14T18:00:00Z`.

**This is a guess** — a plausible top-5 opening weekend, not a real
fixture. It drives the landing and dashboard countdowns. Set it from
the real calendar once fixtures are ingested.

**REVERSAL COST:** one line.

## 9. New module `src/lib/packs.ts` as the card-economy source of truth

Pack SKUs, per-class supply caps, pull rates and class points now live
in one client-safe module, consumed by the shop, the pack generator and
`scripts/model-economy.ts` alike. The model previously restated the
constants; it now imports them, because a model that drifts from the
code it models is worse than no model.

`packs.spec.ts` asserts the **cap ÷ pull-rate proportionality** —
the property that makes every class exhaust together instead of World
Class running dry ~40x early. Change a cap without its rate and the
suite says so.

`weeklyBoosterSupply` floors at 1 pack for a non-zero user base:
10% of a handful of early users rounds toward zero, and a Thursday drop
containing no packs would read as broken rather than scarce.

**REVERSAL COST:** low, but this is now imported in several places.
