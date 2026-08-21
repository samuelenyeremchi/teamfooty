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

## 8. `SEASON_START` split from `LAUNCH_AT`  *(revised)*

**Originally:** `WORLD_CUP_START` became `SEASON_START`, guessed at
`2026-08-14`, driving every countdown.

**Revised after review:** the guess was right, which made it worse than
wrong — the date is now in the past, so every countdown read 00:00:00
above a product that isn't open. One constant was answering two
questions that had come apart:

| | Question | State today |
|---|---|---|
| `SEASON_START` | Is there live football to score? | **true** — season kicked off 14 Aug |
| `LAUNCH_AT` | Can people actually play? | **false** — launching mid-season |

Launch is deliberately *not* chasing the opening weekend. Roughly two
weeks out; `LAUNCH_AT` is a placeholder at `2026-09-04` until the real
date is committed.

**What moved where:**

- The three countdowns (landing, dashboard, leaderboard) now point at
  `LAUNCH_AT`. Dashboard copy changed from "2026/27 season opens" to
  "TeamFooty opens", which is what the timer now measures.
- `/api/news` keeps gating on `SEASON_START` — its question really is
  "is there football?", and pre-season headlines would be wrong now.
  Renamed `wcCountdownTile` → `seasonStatusTile` and `wcStarted` →
  `seasonUnderway`, since the countdown branch is now the unlikely one.
- The practice-tournament cron still gates on `SEASON_START`, which
  stops practice runs once real football starts. Correct as-is.
- Added `isLaunched()` and `isSeasonUnderway()` so the pre-launch
  window — season live, doors shut — is expressible rather than
  accidental.

**⚠ Still open:** nothing gates the *app* on `LAUNCH_AT`. The countdown
displays it, but a user reaching the site today can still sign up and
buy. If launch should actually be closed until then, that needs a gate.

**REVERSAL COST:** one line for the date. Re-merging the two constants
would reintroduce the bug.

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

## 10. $TF becomes a points ledger, not nothing

The biggest judgement call in the sweep. $TF is removed, but the
mechanics it powered (daily streak, achievements) are kept and now
award **points** instead.

**Why points rather than deleting the mechanics:** you said the points
system is the carrot — people play anticipating a future airdrop. A
streak that awards nothing is just a counter, and deleting streaks and
achievements outright would throw away the retention loop along with
the currency.

**Why a separate ledger from competition scores:** `competition_scores`
determines USDG payouts. If a login streak fed the same ledger, rewards
become farmable by showing up rather than by playing well. The two must
never merge, and the code says so in both modules.

**Shape difference from $TF:** points are **award-only**. No spend, no
store, no conversion, no cash-out — so there is no debit path, no
overdraw case and no insufficient-balance error. `points_award` rejects
non-positive amounts outright.

Files: `src/lib/points.ts` (server), `src/lib/points-display.ts`
(client-safe), migration `071_points_replaces_tf.sql`.

**REVERSAL COST:** high if reversed after the migration runs — 071
renames tables, drops negative ledger rows and rebases balances. Before
the migration runs, it is just code.

## 11. Migration 071 deletes historical $TF spend rows

`points_transactions` tightens its CHECK to `amount > 0`, so the old
negative (spend) rows are deleted and every balance is rebased to the
sum of surviving rows.

**Why:** a points ledger that contains spends is lying about what
points are. Keeping them would mean either a constraint that permits
negatives forever, or balances that don't reconcile against their
ledger.

**Consequence:** anyone who spent $TF on Forge tickets effectively gets
those points back, since the debit disappears. Given tickets are
unshipped and the whole currency is being retired, that seemed better
than preserving a spend history for a thing that no longer exists.

**REVERSAL COST:** the deleted rows are gone. Take a DB snapshot before
applying 071 if that history matters.

## 12. Forge tickets removed from code, not just hidden

The shop row stays as a greyed preview, but `tickets.ts`,
`/api/tf/tickets`, the `forge_tickets` table and the ticket input path
in `/api/burn` and the Forge tab are all deleted.

**Why:** tickets were bought with $TF. With no currency there is no
purchase path, so the code was unreachable — and unreachable code that
looks live is worse than no code. The combine mechanic itself is
untouched and still works on owned cards.

**Also:** the burn schema now requires `cardIds` of 2–10. It previously
allowed an empty array because tickets could stand in for cards.

**REVERSAL COST:** moderate. Recoverable from git history, but 071
drops `forge_tickets`, so the table would need recreating.

## 13. Dropped `rewards_pool` and `SeasonZeroBadge`

The `rewards_pool` table mirrored a $TF-denominated pool; rewards now
accrue on-chain in USDG in `TeamFootyRewardsPool`, so it mirrored
nothing. `SeasonZeroBadge` was the "this is in-game currency, not
fiat" disclosure pip — with real USDG rewards it asserted something
false.

**REVERSAL COST:** low for the badge (git history). The table drop is
in 071.

## 14. `formatUsdg` shows the unit rather than a bare `$`

USDG amounts render as `1,412.00 USDG`, not `$1,412.00`.

**Why:** users are paid in a token. Rendering it as a bare dollar sign
would imply a fiat balance they can withdraw to a bank, which is not
what it is. The peg makes the number identical either way, so the only
thing the unit costs is a few characters.

**REVERSAL COST:** one function in `src/lib/utils.ts`.

## 15. Both lineup comps share one scorer

`vicentes.ts` becomes `lineup.ts` exporting `scoreLineup`, registered
for **both** `s2627-peps` and `s2627-carlos`.

**Why:** Pep's and Carlo's differ in which fixtures feed them, not in
how a performance is valued. A goal is worth the same in the league and
in Europe. Two copies of identical scoring could drift; one cannot.
`scorers.spec.ts` asserts they resolve to the same function.

**REVERSAL COST:** low — split the file if the two ever need to diverge.

## 16. Comp ids renamed `wc2026-*` → `s2627-*`

`wc2026-vicentes` → `s2627-peps`, and so on. Applied across code and
migrations.

**Not renamed:** `wc2026-practice` and the plain `wc2026` tournament
row. The practice-tournament engine is WC-shaped machinery I haven't
touched, and renaming its ids without reworking it would be cosmetic.
It's a candidate for deletion, but that's a bigger call than a rename.

**REVERSAL COST:** mechanical but wide. Migration 072 deactivates the
WC rows rather than deleting them, so history survives either way.

## 17. Sergio's parked via three separate omissions

Sergio's Gamble is inactive in `competitions-meta`, absent from the
scorer registry, and `null` in the heuristic config — but its scorer
file, its stat weights and its analyze-section case all remain.

**Why the asymmetry:** reviving it should be re-adding lines, not
re-deriving logic. `scorers.spec.ts` asserts both that it is
unregistered and that `scoreSergios` is still importable, so the
parked state is itself tested.

Added a drift guard: a spec asserts `ACTIVE_SCORER_COMP_IDS` matches
`ACTIVE_COMPETITIONS`. Those two lists are maintained separately, and
divergence means a comp renders in the UI but never scores, or scores
without appearing — both silent.

**REVERSAL COST:** trivial.

## 18. `competition_rounds.stage` gains 'league'

The CHECK was `('group','knockout')`, which a ~38-matchday league
cannot satisfy. Now `('league','group','knockout')`.

`'group'` is retained purely so historical WC rows stay valid.
Settlement buckets `'league'` and `'group'` together — structurally
they are the same thing (the phase before knockouts, or the whole
season for comps that never have them) and only `'knockout'` is
weighted apart.

**REVERSAL COST:** low, but migration 072 must run before any league
round is inserted.

## 19. `participating_clubs` seeded empty, on purpose

Migration 072 inserts the comps with `participating_clubs = '[]'`, to
be filled by roster ingest.

`isCardEligibleIn` treats an empty list on a domestic/continental comp
as a **setup error** — nothing is eligible — rather than "everyone
eligible". So until ingest runs, no card scores.

**That is the intended failure mode.** Silently scoring every player in
Europe because a config array was empty would be far worse than
visibly scoring none.

**REVERSAL COST:** n/a — this is existing helper behaviour, just
depended on deliberately.

## 20. Carlo's gets UCL blue-violet; parked comps go grey

New tokens `--c-peps` (inherits the old Vicente's brand green) and
`--c-carlos` (#7d8cff dark / #4f5fd6 light). Sergio's moves from purple
to the same muted grey as the other parked comps.

**Why blue-violet:** recognisably European without being UEFA's actual
mark, and far enough from Cristiano's orange and Ngolo's green to stay
distinguishable in the comp switcher.

**REVERSAL COST:** two lines per theme in `globals.css`.

## 21. The pack pool is an argument, not a module constant

`generatePack(userId, sku, { pool })`. The candidate players are passed
in rather than read from `ALL_PLAYERS` at module load.

**Why:** release waves make "which players can appear" runtime state,
and a module-load constant cannot express that. Passing the pool in
also keeps the generator pure — no DB, no chain, fully testable — and
puts "what is released right now" where it belongs, with the caller.

A spec asserts a pack never reaches past the pool it was given. Without
that, release waves would be decorative.

**REVERSAL COST:** low, but every call site now passes a SKU and a pool.

## 22. Max-2-per-nationality becomes max-2-per-club

Club football's equivalent of the WC concentration rule. `clubKey()`
falls back to nationality when `clubId` is unset, so the limit still
bites during the pre-ingest window — an approximate limit beats none.

**REVERSAL COST:** one constant and one function.

## 23. Pack sales refuse rather than ship short

`canFillPack()` is checked before payment; `/api/pack` returns 503 when
the pool can't cover the SKU.

**Why:** a pack that ships short because the pool ran dry is a refund
conversation. Refusing the sale isn't. The generator still degrades
gracefully (returns a short pack rather than looping forever) as a
backstop, and a spec covers that path.

**REVERSAL COST:** trivial.

## 24. `filterPoolForSku` returns empty rather than widening

A UCL Pack with no ingested club list yields **no pool**, so the sale is
refused — rather than falling back to the full roster.

**Why:** selling a "UCL pack" of arbitrary players is a worse failure
than having nothing to sell. Same reasoning as leaving
`participating_clubs` empty in migration 072.

**REVERSAL COST:** one early return.

## 25. Pack sale path is wired but not fed

`/api/pack` calls `filterPoolForSku` with `releasedPlayerIds: null`,
`uclClubIds` empty and `soldOutPlayerIds` empty — the documented
"tracking not configured" path, which behaves as "everything released".

**Why:** the seam is built and tested, but nothing populates it yet.
There is no release-wave table, and on-chain supply isn't read back, so
sold-out players aren't excluded. Inventing that schema unprompted felt
like more scope than the seam warranted.

**⚠ Load-bearing:** wire the real inputs before packs are sold for
money. Until then a pack can contain an unreleased or sold-out player.
Marked with a warning comment at the call site.

**REVERSAL COST:** n/a — this is unfinished work, not a decision to undo.

## 26. `calculatePackValue` returns a rank-keyed record

Was `{ worldClassCount, eliteCount, firstTeamCount, squadPlayerCount }`,
now `Record<PlayerRank, number>`.

**Why:** the old shape hardcoded four ranks in its field names, so
adding or renaming a rank meant touching every consumer. Keying by rank
means new ranks flow through.

**REVERSAL COST:** low — one consumer (`pack-opening.tsx`) destructures it.

## 27. Class tier (T1–T4) replaces the rating chip everywhere

Four surfaces showed a bare rating number in a rank-coloured square:
the composite card slide, the marketplace activity feed, the recent
sales rail, and the pitch slot.

All now show `RANK_TIER` — T1/T2/T3/T4. It is an existing concept in
the codebase, fits the same square, and pairs with the colour the chip
already carried. So "class by colour plus a label" is consistent across
every surface rather than only on the card.

**REVERSAL COST:** low.

## 28. The card's headline slot is now often empty

The giant number on `PlayerCard` used to default to `player.rating`.
It now renders whatever metric the surface passes (points, average
points) and an em-dash when there is none.

**This leaves a hole.** That slot was the card's dominant element and
is now empty on any pre-season card. I did not invent a replacement
layout — restructuring the card so name and art lead is a design call,
not an engineering one. Flagged with a NOTE in `player-card.tsx`.

**⚠ Worth a design pass before launch.** The card currently reads as
"something is missing" rather than "clean".

**REVERSAL COST:** n/a — the removal is correct; the layout question
is open.

## 29. Barter weight is class-derived, not rating-derived

`cardWeight()` took `(rating, rank)` and multiplied. It now takes
`(rank)` and reads `CLASS_POINTS`.

**Why:** the barter builder shows users a weight guide. Computing it
from a number they can no longer see anywhere would make it
unexplainable. Class is on every card, so the guide is now something a
user can reason about.

**Side effect:** relative barter values shift. Previously a high-rated
Elite could out-weigh a low-rated World Class; now class strictly
dominates. That is arguably more legible, but it does change what
trades the guide considers fair.

**REVERSAL COST:** low, but re-deriving the old numbers means
reintroducing ratings to a surface.

## 30. Marketplace "Rating" sort becomes "Class"

Label and comparator change; the `rating-high` / `rating-low` **keys
stay** because they are persisted in URLs and shared links would break.
`RANK_ORDER` was added to `types` for the comparator.

**REVERSAL COST:** trivial, though the key/label mismatch is a small
wart worth cleaning up in a dedicated pass.

## 31. Removed `getStatDisplay` and the six-stat grid

The PAC/SHO/PAS/DRI/DEF/PHY band is gone from the card, along with the
helper and its `StatDisplayEntry` type.

`Player.stats` is **retained** — class assignment reads it
(`scripts/apply-star-overrides.ts`), so the data stays even though it
no longer renders.

**REVERSAL COST:** low — helper recoverable from git history.

## 32. Unreferenced files left in place, not deleted

Three files have no importers:

- `src/lib/use-drawer-portfolio.ts` — orphaned by the Cards/Profile IA split
- `src/components/profile/trade-tab.tsx` (249 lines) — same
- `src/lib/__tests__/scoring-stress-test.ts` — a standalone runnable, not dead

All three compile clean and none reference removed concepts. Deleting
UI that might be reinstated is a product call, so they're flagged
rather than removed.

**REVERSAL COST:** n/a — nothing was done.

## 33. Build verified as far as fake credentials allow

`npm run build` compiles, passes TypeScript, and prerenders 44 of 90
pages before failing on `/how-to-play` with "invalid Privy app ID".

**I checked this is not my doing:** restoring the original
`privy-provider.tsx` from before the rebuild produces the identical
error. It's the placeholder Privy credential, not the chain or
sponsorship config.

Verified clean throughout: `tsc --noEmit` 0 errors, `eslint` 0 errors
(2 pre-existing `<img>` warnings), 150 tests passing.

**Still unverified:** anything needing real credentials — a full
prerender, Privy auth, Supabase queries, and every chain path.

## 34. `adminTransfer` deleted from the cards contract

`adminTransfer` and `adminBatchTransfer` are gone. They were owner-only
functions that moved tokens out of any address without approval.

**Why they existed:** every wallet was a custodial embedded wallet and
the assets were testnet play-money, so the platform was already the
custodian in practice.

**Why they can't stay:** users bring their own wallets and pay real
money. An owner who can seize any card is a permanent honeypot for the
admin key, and a reason for anyone who reads the contract not to buy.

Transfers now go through standard ERC-1155 approvals. **This is what
breaks the current settlement path** — `transferUsdg` and the card leg
in `settlement.ts` both depend on admin transfer, and the marketplace
cannot settle until it is repointed at the escrow contract.

**REVERSAL COST:** n/a. Restoring them would defeat the purpose.

## 35. Minting split from ownership

Added a `minters` mapping. Previously `onlyOwner` gated both minting and
pausing/metadata.

**Why:** the pack-sale backend needs a hot key that mints. That key
should not also be able to pause the contract or repoint the metadata
URI. Owner grants and revokes; owner still mints.

**REVERSAL COST:** low.

## 36. Pack purchase rules stay off-chain

`mintPack` has no per-address claim limit. The old contract enforced
one free pack per wallet via `hasClaimed`.

**Why:** "one Starter per account, weekly booster caps, ~10% of actives"
is shop policy that will change between seasons. Encoding it in an
immutable contract means redeploying to change a shop rule. The contract
enforces the thing that must never bend — supply caps — and leaves
policy to the layer that can change.

**⚠ Consequence:** nothing on-chain stops a compromised minter key from
minting unlimited packs, up to supply. Supply is still bounded, so the
blast radius is "cards distributed wrongly", not "infinite cards".

**REVERSAL COST:** would need a redeploy.

## 37. `MAX_FEE_BPS` set to 1500 (15%)

Immutable ceiling on the market fee, against a 10% launch rate.

**Why 15%:** high enough to leave room to raise the fee if 10% turns
out to be under-priced, low enough that the ceiling still means
something. Setting it at 10% would mean any increase needs a new
contract and migrating every live listing; setting it at 100% would
make the guarantee worthless.

A spec asserts the live fee stays under the ceiling and that there is
headroom, since the contract would reject a `setFee` above it and the
ceiling cannot be raised to catch up.

**REVERSAL COST:** high after deploy — it is immutable.

## 38. Listings are escrow-free

`list()` does not move the card. The seller keeps it and grants an
approval; `buy()` verifies ownership and approval at execution time.

**Why:** a listed card stays in the seller's wallet, visible, usable in
their squad, and revocable by pulling the approval. Escrowing would
make listing feel like giving the card away.

**Trade-off:** a listing can go stale if the seller moves the card or
revokes approval. `buy` reverts rather than half-settling, and
`isFillable()` lets the UI grey those out. Nothing prevents listing the
same copy twice — only the first fills. Every approval-based market
behaves this way.

**REVERSAL COST:** moderate — escrow is a different contract shape.

## 39. The market does NOT implement ERC1155Receiver

Deliberately omitted, so a card sent to the market by mistake reverts
rather than being accepted and trapped forever.

**REVERSAL COST:** trivial to add — but adding it creates the trap.

## 40. Fee arithmetic duplicated in TS, pinned by tests

`src/lib/trade-fees.ts` mirrors `TeamFootyMarket.quote()`.

**Why duplicate at all:** the UI must show a seller their proceeds
before the trade. The alternative is an RPC round-trip per listing.

**How drift is prevented:** both compute `treasuryFee` as the
*remainder* (`fee - poolFee`) rather than its own multiplication. That
is what makes the three legs sum to exactly the price with no dust —
computing it independently leaves rounding crumbs the contract's
transfers can't account for. `trade-fees.spec.ts` asserts the no-dust
property across a matrix of prices, fee rates and splits.

TS works in bigint base units, not floats, for the same reason.

**REVERSAL COST:** low, but the duplication is real — if the contract's
formula changes, this must change with it.

## 41. TS target bumped ES2017 → ES2020

Needed for bigint literals in the fee maths. Next 16 and every browser
it targets support ES2020; the old target predated bigint entirely.

Note: `tsconfig.tsbuildinfo` caches the old target, so a stale
incremental cache reports the error after the fix. Clear it if it
lingers.

**REVERSAL COST:** trivial, but the fee maths would need `BigInt()`
calls instead of literals.

## 42. Solidity verified via npm `solc`, not Hardhat

`npx hardhat compile` fails here — the sandbox proxy 403s on
`binaries.soliditylang.org`, so Hardhat can't fetch the compiler.

Both contracts were compiled with the npm `solc@0.8.24` package
directly (same version, same optimizer + viaIR settings as
`hardhat.config.ts`) to confirm they build:

- `TeamFootyCards` — 11,512 bytes
- `TeamFootyMarket` — 6,436 bytes

Both well under the 24,576-byte limit.

**⚠ Not verified:** runtime behaviour. There is no Solidity test suite
in this repo and no local chain to deploy against, so the contracts are
compile-checked and reasoned about, **not tested**. They need a proper
test suite and an audit before they hold real money.

## 43. Pack-purchase uniqueness lives in partial unique indexes

Migration 073 enforces "one Starter per account", "one UCL Pack per
account" and "one Transfer Booster per user per week" with partial
unique indexes, not application checks.

**Why:** an application-level check reads then writes, and two
concurrent requests both pass the read. A unique index is the only
version of the rule that holds under load — and these guard money now.

Refunded rows are excluded from the indexes, so a refund genuinely
frees the slot rather than permanently burning the user's one shot.

**REVERSAL COST:** low, but requires a migration.

## 44. Booster slots are reserved before payment, and released on failure

`claim_booster_slot` row-locks the week, inserts a `pending` purchase
and increments `claimed`. `release_booster_slot` reverses it.

**Why reserve first:** the alternative is taking payment and then
discovering the drop sold out, which means refunding a stranger.
Reserving first means the worst case is a held slot, not a debited
buyer.

**Why the release path exists:** without it, every abandoned checkout
permanently shrinks a scarce drop. The cap is small by design, so
leaking slots would be visible within a week.

The `claimed <= total_supply` CHECK makes overselling a constraint
violation rather than a silent overshoot — if the lock is ever bypassed,
it fails loudly.

**REVERSAL COST:** low.

## 45. Week keys are ISO-8601, computed in UTC

`weekKey()` returns `"2026-W34"`. Sortable, readable, and UTC-only.

**Why UTC matters here specifically:** the per-user-per-week unique
index is only as good as the week boundary. If the key were computed in
local time, someone in Auckland and someone in Los Angeles would
disagree about which week a purchase belongs to — and a user could buy
twice by changing timezone.

Proper ISO rules (weeks start Monday, belong to the year containing
their Thursday) are preserved rather than approximated. A naive
implementation gets the New Year boundary wrong, which is exactly the
window where someone could buy two boosters in one real week. Spec
covers it.

**REVERSAL COST:** trivial, but changing the format orphans existing
`week_key` rows.

## 46. `player_releases` empty means "everything released"

An empty table is the documented "release tracking not configured"
state, matching `filterPoolForSku`'s `releasedPlayerIds: null`.

**Why not fail closed:** unlike `participating_clubs` (where failing
open would silently score all of Europe), an unconfigured release table
just means the pre-drip behaviour — every seeded player available. That
is the correct dev and pre-launch state, and it keeps demo mode working.

Once *any* row exists, only listed players appear in packs. Documented
on the table so the transition isn't a surprise.

**REVERSAL COST:** n/a.

## 47. Settlement defers rather than fails

Removing `adminTransfer` broke every on-chain settlement path — the
cards contract no longer has it and USDG never did. Rather than leave
those paths throwing cryptic reverts, `settleTradeOnChain` and
`settleBarterOnChain` now return a **deferred** result and the row is
marked `pending_escrow` (migration 074).

**Why a third status instead of reusing one:**
- `settled` would claim a chain state that doesn't exist.
- `failed` would invite the admin retry sweeps to hammer a code path
  that cannot currently succeed.

`deferred` results carry `success: true` deliberately — nothing failed,
and returning false would light up every error surface in the app for a
state we chose.

**⚠ Consequence:** card ownership in the database is ahead of the chain
for any trade settled in this window. That was already possible when a
leg failed; the difference is it is now expected and labelled. Partial
indexes let the eventual backfill find those rows.

**REVERSAL COST:** n/a — this is a way-station, not a destination. The
destination is wiring the client-side buy flow to `TeamFootyMarket`.

## 48. Deleted the admin-transfer machinery outright

Gone rather than commented out:

- `transferCard`, `transferCardsBatch` (`chain-cards.ts`)
- `chain-usdc.ts` entirely — it wrapped MockUSDC's `adminTransfer`
- `/api/admin/diagnose-transfer` — a whole route whose only purpose was
  diagnosing why `adminTransfer` reverted
- `adminTransfer` / `adminBatchTransfer` from the cards ABI, and
  `mint`/`burnFrom`/`adminTransfer` from the USDG ABI

**Why remove from the ABIs too:** leaving them would let code compile
against functions that revert on the real contracts. Deleting them
turns runtime reverts into type errors, which is how I found every
call site.

**One fallback that is not coming back:** barter settlement used to
mint a fresh card when the sender didn't hold one on-chain. Under hard
per-player supply caps that inflates supply past the cap to paper over
a bookkeeping error — it breaks the scarcity guarantee to fix an
accounting mismatch. Noted in the module header.

**REVERSAL COST:** recoverable from git history, but reversing defeats
the custody model.

---

## Where to pick this up

Ranked by what blocks the most.

1. **Client-side buy flow against `TeamFootyMarket`.** Everything
   commercial waits on this. The contract is written and compiling; the
   missing piece is a checkout the user signs, plus a
   `setApprovalForAll` prompt at first listing. Until it lands, trades
   record `pending_escrow` and DB ownership runs ahead of the chain.

2. **Pack purchase.** `/api/pack` still hands out a pack without taking
   payment. The schema for this landed (migration 073 — purchases,
   weekly caps, release waves) and the maths is in `packs.ts`; the route
   that ties them together does not exist.

3. **Roster ingest.** `participating_clubs` is empty on every
   competition, and `isCardEligibleIn` treats that as "nothing is
   eligible". Nothing scores until the top-5 club list is loaded.

4. **Solidity tests.** Three contracts hold real money and none of them
   have a test suite. They compile and I have reasoned through them, but
   that is not the same thing. This wants a proper suite and an audit.

5. **Onboarding.** Still built around a free claim that no longer
   exists. First-run drop-off has moved from "did they claim?" to "did
   they fund?", which is a much harder step and worth instrumenting.

6. **The practice-tournament engine.** ~700 lines modelling a 9-matchday
   World Cup. Inert, but the largest piece of WC-era machinery left.
   Delete or rebuild — a product call, so untouched.

## Two things I'd want a second opinion on

- **Entry 28** — the card's headline slot is empty on any pre-season
  card now that ratings are gone. Removing the rating was right; leaving
  a hole where the dominant element was probably isn't. It wants a
  design pass, not an engineering one.

- **Entry 11** — migration 071 deletes historical $TF spend rows and
  rebases balances. Anyone who spent $TF on Forge tickets effectively
  gets those points back. Defensible given tickets never shipped, but
  it is destructive and worth a DB snapshot before applying.


## 49. Migration 071 broke on first run — ambiguous function name

**Symptom:** `ERROR: 42725: function name "claim_streak" is not unique`.

**Cause, mine:** migration 070 created
`claim_streak(UUID, TIMESTAMPTZ DEFAULT NOW())` — two arguments. My 071
wrote `DROP FUNCTION IF EXISTS claim_streak(UUID)`, which matches a
*different* signature, so it dropped nothing. The `CREATE` then added a
second overload, and every unqualified `COMMENT ON FUNCTION` /
`REVOKE ... ON FUNCTION` after it became ambiguous.

It would also have failed at call time: with both overloads live, a
one-argument call can't be resolved.

**Two more of the same bug, found while fixing the first:**

| Function | 070 created | 071 tried to drop |
|---|---|---|
| `purchase_tickets` | 5 args (`…, BIGINT, TIMESTAMPTZ`) | 3 args |
| `consume_tickets` | 3 args (`…, TIMESTAMPTZ`) | 2 args |

Neither would have matched. Both would have survived as functions
referencing the `forge_tickets` table that 071 drops — and `DROP TABLE`
would not have complained, because Postgres does not parse plpgsql
bodies for dependencies. Silently broken until something called them.

**Fix:** one `pg_proc` sweep drops all four legacy functions by name;
every `COMMENT` / `REVOKE` / `GRANT` carries an explicit argument list.
Applied to 071, and pre-emptively to 073.

**Confirmed by the state check:** `tf_transactions`, `forge_tickets` and
`rewards_pool` all still present and `points_transactions` absent — the
failed run rolled back cleanly. The Supabase editor sends a script as a
single query string, which Postgres wraps in an implicit transaction.

**Note:** older migrations (014, 015, 070) also use unqualified function
names. They worked because each function was unique when they ran, and
they are already applied — left alone rather than rewriting applied
history. The pattern is a latent trap for anyone adding an overload.

**Lesson worth keeping:** in Postgres a function's identity is name +
argument types. Any DDL that names a function without its arguments is
only correct while that name happens to be unique.

**REVERSAL COST:** n/a — bug fix.


## 50. Migration 074 broke on an assumed column name

**Symptom:** `ERROR: 42703: column "created_at" does not exist`.

**Cause, mine again:** 074 indexes `trades (created_at)`. The `trades`
table uses **`traded_at`** (migration 001). `open_barter_offers` does
use `created_at` (migration 009), so half the migration was right,
which is why it looked plausible.

Not a convention — just history. Two tables written at different times
named the same concept differently.

**Third failure of the same species in a row:** SQL written against a
schema I assumed rather than read. The first two were function
signatures guessed instead of looked up; this one is a column name.

**What I did about it beyond the fix:** added
`scripts/verify-migration-columns.py`, which parses every migration up
to 070 into a column inventory and checks `CREATE INDEX`,
`COMMENT ON COLUMN` and `INSERT INTO` in the newer migrations against
it. Run before applying anything.

It confirms 071–074 now reference only columns that exist. It is
regex over SQL text rather than a parser, so it catches the class of
mistake that has actually bitten and will miss cleverer ones — silence
means the column names resolve, not that the migration is right.

**Why this kept happening:** migrations are applied by hand in the
Supabase SQL editor, so there is no runner to fail fast locally. The
first feedback is an error partway through a script against a live
database. Anything that shortens that loop is worth more than it costs.

**REVERSAL COST:** n/a — bug fix.

## 51. Cron jobs: cut from 6 to 4, and moved entirely off Vercel

**Symptom:** Vercel deploys failing — too many cron jobs.

**Root cause, worse than the limit:** the same five crons were declared
**twice** — in `vercel.json` and again as GitHub Actions workflows. The
Actions were added because Vercel's Hobby plan caps crons at two and
only runs them once per day. Nobody removed the `vercel.json` block, so
anything that did run fired twice.

**Cut entirely:**

- **`practice-tournament`** — drives the 9-matchday WC practice
  tournament. WC-era machinery; nothing in a club season has that shape.
- **`fbref-sync`** — backfills FBref-only advanced stats
  (`chances_created`, `big_chances_*`, `errors_leading_to_goal`,
  `clearances`, `goals_in_box`, `freekick_goals`).

  Checked every active scorer before cutting: Cristiano's reads
  goals/penaltyGoals, Lionel's assists/keyPasses, Ngolo's
  tackles/interceptions/blocks, Thibaut's saves/penSaves/cleanSheet,
  and the lineup scorer explicitly dropped the Opta-only fields.
  **Not one active scorer touches a field this cron fetches.** The one
  comp that needed them — Luka's Lenses — was retired for exactly that
  reason. Took `fbref-scraper.ts` and `build-fbref-fixture-map.ts` with
  it; the cron was their only consumer.

**Kept (4), all on GitHub Actions:**

| Cron | Cadence | Why |
|---|---|---|
| `scoring` | hourly | The game does not work without it |
| `round-lock-reminders` | 15 min | Per-round locks are the retention loop |
| `player-status` | 6h | Injuries/suspensions — matters more in a rotation-heavy club season than in a tournament |
| `upcoming-matches` | hourly | Kickoff notifications. The most droppable of the four if you want to trim further |

**`vercel.json` crons is now an empty array**, not deleted — an explicit
empty list documents that scheduling lives elsewhere, where a missing
key would just look like an oversight.

**⚠ Caught while doing this:** `/api/scoring` was in `vercel.json` and
had **no** Actions workflow. Emptying that array without noticing would
have silently stopped all scoring — the failure would have shown up as
"leaderboards never update", days later. Added `scoring-cron.yml`.

**REVERSAL COST:** low for the config. The deleted crons are in git
history.

## 52. The eligibility chain was broken at both ends

Found while picking the next task, and it is worse than the rebuild doc
recorded.

`isCardEligibleIn` for domestic and continental comps is:

```ts
player.clubId != null && competition.participatingClubs.includes(player.clubId)
```

**Neither side existed.** `participating_clubs` is empty on every comp
(migration 072, by design, pending ingest) — and no player has a
`clubId` at all. Zero in `players.ts`, zero across the 1,000-player
JSON. The entire seed is national-team data keyed by nationality,
because it was built for a World Cup.

So every card was ineligible for every competition. Not "scoring is
incomplete" — no card could be picked for anything.

**Built to close it:**

- `src/data/leagues.ts` — the five domestic leagues and the UCL, with
  API-Football ids and matchday counts.
- `scripts/ingest-club-rosters.ts` — pulls club squads, writes
  `clubs.json` and a `clubId`-carrying player seed.
- `scripts/seed-competitions.ts` — fills `participating_clubs` from the
  club registry.
- `scripts/seed-competition-rounds.ts` — generates rounds from the real
  fixture list.

**Three judgement calls inside them:**

**Club ids are API-Football team ids, used verbatim.** Not remapped to
slugs. They are stable, they are what the squad and fixture endpoints
return, and a parallel id space is a mapping that can silently drift.

**Rounds are derived from fixtures, not a calendar.** Matchdays don't
land on tidy weekly boundaries — cups, international breaks and TV
scheduling move them, and the five leagues never align. A round's
window is the earliest kickoff of that matchday number across all five,
so a rescheduled match moves the lock with it instead of locking picks
before a game since pushed to Tuesday.

**Domestic comps share one round set.** A round is a scoring window,
and Pep's plus the four stat comps all score the same fixtures. Giving
each its own would be five copies of one truth.

**⚠ The class distribution will need hand-tuning.** `rankFromRating`
uses thresholds, and the supply model assumes roughly *equal counts per
class* — that is what makes every class exhaust together instead of
World Class running dry ~40x early. A threshold split over real ratings
will not produce equal counts. The ingest prints the distribution and
says so; expect to rebalance before the seed is usable.

**Not run.** These need `API_FOOTBALL_KEY` and write to a live
Supabase. Written, type-checked and linted; unrun.

**REVERSAL COST:** n/a — new capability.

---

## 53. A round is a gameweek, and about a third of the season isn't one

The previous entry built rounds by taking "the earliest kickoff of
matchday N across all five leagues". That is wrong, and it is wrong in
a way that only shows up against a real calendar.

The five leagues don't share one. The Bundesliga and Ligue 1 play 34
matchdays where the others play 38. Each loses different weekends to
its own domestic cup — an FA Cup weekend takes out England while Spain
and Italy play on. Winter breaks differ in length and start date.
Broadcasters move individual fixtures by days.

So "matchday 12" is five different weekends, and a round built from it
is a scoring window whose fixtures are scattered across a month, with
picks frozen an hour before the earliest of them.

**The rule now:** a round is a week in which ALL FIVE leagues play a
league matchday. Weeks where they don't align are skipped entirely —
the competition sits out rather than scoring a lopsided round. Roughly
20-25 gameweeks out of ~38 matchdays.

`src/lib/gameweeks.ts` holds the clustering, pure and tested against
hand-built calendars, because it cannot be eyeballed against a live
API. Per-league queues of matchday blocks; the earliest available head
seeds a window and absorbs other leagues' heads within three days,
median to median.

**Three decisions inside it:**

**A failed window still consumes what it gathered.** That is what
"skip the week" means. Leaving the blocks queued would let La Liga's
MD10 wait for a Premier League matchday a fortnight later and pair with
it — reproducing the exact scattered round this exists to prevent. It
is the single load-bearing line.

**Cluster on the median kickoff, not the minimum.** The minimum IS the
one fixture the broadcasters moved to a Tuesday. The median is the
weekend the round actually happened on.

**Lock off the earliest kickoff inside a four-day core window.** A
postponed match keeps its matchday number, so it still scores into its
gameweek — but it must not drag the lock. Outliers score without
defining the window.

Three days for the cluster span, not seven. A calendar week is the
wrong unit twice over: a Friday-to-Monday round straddles two ISO
weeks, and a Tuesday midweek round would swallow the following
Saturday.

**The rejected alternative** was five per-league competitions, each on
its own calendar. More faithful, and five prize pools, five
leaderboards, five eligibility sets. Not worth it before the game has
users — the user's call, and the right one.

**REVERSAL COST:** medium. `minLeagues` is an argument, so relaxing
"all five" to four is one line. Going back to matchday-numbered rounds
means re-seeding `competition_rounds` and dropping two tables.

---

## 54. Class comes from EA, and by quota rather than threshold

Two changes that turned out to be one.

**Where the rating comes from.** Entry 52's `deriveRating` invented a
number from goals, minutes and an average match rating. It sorted a
holding midfielder below a backup striker and produced a different
answer every run. It is gone. EA Sports FC's overall is opinionated but
stable, comparable across leagues and positions, and the number this
audience already argues about.

**How class is assigned.** The obvious implementation is
`if (ovr >= 87) return "world-class"`. It is wrong here, and entry 52
flagged that it would be without saying what to do instead.

The supply caps are 20/80/250/650 and the pull rates are
2%/8%/25%/65%. Each cap is exactly its rate × 1000, so a class holding
N players is exhausted after 1000 × N cards — the same number for every
class, but only if N is. A threshold split over real ratings produces a
pyramid: on the actual EA file it gives 32/55/108/5 for a 200-player
pool. World Class would run dry while grey cards sat untouched.

So the rating RANKS, and the ranks are cut into four equal parts. What
"world class" means becomes relative to the pool, which is the honest
reading: in 200 curated players, the top quarter are the pool's best
quarter.

**The remainder goes to the lowest class.** A pool of 202 giving 51
world-class against 50 squad players would invert the scarcity the caps
create.

**Ties break by id**, so two runs over the same pool produce the same
assignment. A player silently changing class between ingests would
change what has already been minted.

**The pool is spread, not skimmed.** `selectLaunchPool` guarantees
every club a floor and caps every club at a ceiling. Top-200-by-rating
would be eight clubs and no genuine bottom quarter — which makes
"squad player" mean an 84-rated international.

**REVERSAL COST:** low before launch, high after. Once cards are
minted, a player's class is baked into on-chain supply caps that the
contract refuses to re-register.

---

## 55. The free API tier is enough, because EA already knows the clubs

**Input needed:** the user said "use the free key for now, don't want
to pay for the paid tier yet".

Pulling squads club by club is ~98 requests against a 100/day
allowance. That is the entire budget for one season's players, with
nothing left for fixtures.

It is also unnecessary. EA's export already carries every player's
club, so the only thing needed from API-Football is the club list —
five requests, one per league, cached. Against the real file: 16,228
players in, 2,543 in the top five leagues, 96/96 clubs matched, a
200-player pool across 96 clubs with four equal classes, and zero
requests beyond the cached club list.

**Joining the two datasets** is the interesting part.
`src/lib/club-matching.ts` normalizes both sides and matches on token
containment within a league. Scoping to the league is what makes
containment safe: across Europe "Inter" is Milan, Miami and Turku.

**Exact matches outrank containment matches.** Paris Saint-Germain and
Paris FC are both in Ligue 1, and "Paris FC" normalizes to a single
token that is a subset of both. Banning single-token subsets would be
simpler and wrong — "Dortmund" against "Borussia Dortmund" is exactly
that shape and exactly right.

**Ambiguity is reported, never guessed.** A wrong club id attaches a
rating to the wrong player, which is worse than a missing one.
`data-raw/club-overrides.json` is the escape hatch.

**Two bugs found by writing the tests:**

`normalizeName` used NFD to strip accents. NFD does not decompose Ø, ł,
đ or ß — they are letters, not accented letters — so the non-ASCII
filter deleted them outright and "Ødegaard" became "degaard", matching
nothing.

The league alias table matched the Austrian "Ö. Bundesliga" to the
German Bundesliga, because stripping non-ASCII turned it into
"bundesliga". Three hundred Austrian players would have joined the top
five leagues.

**REVERSAL COST:** low. The paid tier is a key change, and `--link-ids`
already does the per-club pass when it's wanted.

---

## 56. Packs are bought in three steps, because they have to be

There is no custody. The server holds no privileged role on USDG and
cannot pull funds, so a purchase is necessarily: quote, the buyer signs
a transfer, the server verifies the hash and deals the cards.

**Everything the client says at the claim is a claim.** Token,
recipient, sender and amount all come off the receipt. The buyer's
wallet comes from the database — taking it from the request would let
anyone buy a pack by quoting a stranger's payment hash.

**Spent-ness is the one check the chain cannot do.** A replayed hash is
a genuinely valid payment every time it is verified: it happened, it
paid the treasury, this buyer sent it. Only our own records can say it
has already been used. Migration 076 makes `payment_tx_hash` unique and
claims it in the same statement that flips the status.

**Reservation happens before payment, not after.** The Transfer Booster
is capped at ~10% of active users and drops at a known moment. Letting
people pay first and allocating after means refunding whoever pressed
buy 341st. A reservation that expires costs nobody anything — which is
why 076 also adds an `expired` status and rebuilds the once-per-account
index to exclude it. Before that, opening a checkout and closing the tab
held your Starter Pack slot forever.

**The payment hash is written to localStorage before the claim is
attempted.** Between the transfer confirming and the cards arriving,
the buyer has paid and holds nothing, and that string is their only
proof. The shop shows a redeem banner for it on the next visit.

**REVERSAL COST:** high. This is the whole paid economy.

---

## 57. Marketplace trades settle FROM the chain, not into it

Buying was database-first: debit `users.balance`, move the card, then
make the chain agree via owner-only `adminTransfer`.

Both halves are gone. `adminTransfer` was removed because it could move
any holder's cards without their approval. And `users.balance` is a
faucet-funded in-app number — with USDG settlement, leaving that path
enabled would hand out real cards for a balance anyone can top up. It
now answers 410 with an explanation rather than being silently deleted,
so an old client gets told why.

The replacement inverts the order: the buyer signs
`TeamFootyMarket.buy`, which moves the card and splits the payment
atomically, and the database records it after verifying the `Sold`
event.

**This is strictly better than what it replaces.** Under the old scheme
the DB could commit a trade the chain then refused, and the two sat out
of step until someone noticed.

**Matched by listing id, not "the first sale in the transaction".** A
batched call can fill several listings, and the buyer is entitled to
one of them.

**`settle_onchain_purchase` does not re-check affordability.** The money
moved under the buyer's signature before it ran. Refusing there could
only strand a paid-for card.

**Migration 077 un-lists every pre-existing listing.** They have no
on-chain backing, so nobody could ever have filled them. Un-listed
rather than deleted — the card is untouched and its owner can re-list
through the flow that works.

**⚠ Not tested against a deployed contract.** The contracts compile and
the event parsing is tested against hand-encoded logs, but nothing here
has met a real chain.

**REVERSAL COST:** high.

---

## 58. The practice tournament is gone, and the fixtures page with it

A ~700-line engine simulating a World Cup on a cron: fixtures, scores,
injuries, bot accounts to fill the leaderboard, a parallel round set so
the picks UI could be exercised. It did its job. The tournament it
rehearsed has been played.

**Bot users are deleted, not unflagged.** They hold cards and squad
rows. Leaving them means a live leaderboard populated by accounts
nobody controls, holding supply real buyers cannot reach.

**The fixtures page had to go with it.** It served a static 48-nation
draw hydrated with `practice_matches` — deleting the engine left a
primary nav item pointing at nothing. Rather than leave that, it is
rebuilt around the season: `season_gameweek_fixtures` gained team
names, logos, goals and status, and `/api/fixtures` replaces
`/api/tournament`.

**The gameweek strip carries each gameweek's date.** The gaps between
gameweeks are the visible half of equalization; a bare number strip
would make a two-week jump look like missing data rather than a skipped
week.

Also deleted: `/dev/preview` and its 900-line mock layer, which modelled
group stages and knockout rounds. ~5,900 lines removed in total.

**REVERSAL COST:** high, and deliberately so. Migration 078 drops the
tables.

---

## 59. Onboarding leads with funding

The first coach mark was "claim your free pack" — one button away.
Between signing in and owning a card there is now a step that happens
somewhere else entirely: getting USDG onto Robinhood Chain.

It leads, and not as ceremony. It is the only part of onboarding that
can strand someone, since everything else is a link inside this app.
Discovering it at the checkout, after picking a pack, is the worst
available moment.

**No embedded on-ramp.** The audience already holds stablecoins
somewhere; they need a destination and an amount, not a KYC flow
they've done ten times. Address, chain named prominently, live balance
that completes the step when funds land.

**Forge tickets came off the shop.** A presentational row for a feature
outside launch scope reads as broken in a shop where everything else is
buyable.

**REVERSAL COST:** low.

---

# Where this stands

**Landed and verified in this session**

- Gameweek equalization, 21 tests, validated against a season-shaped
  calendar
- EA FC ratings + quota classes, run against the real 16,228-row export
- Free-tier ingest: 5 API requests for the whole club list
- Paid packs and on-chain marketplace settlement, with the receipt
  parsing tested against hand-encoded logs
- Practice engine deleted, fixtures page rebuilt on gameweeks
- Onboarding rebuilt around funding
- 291 tests, `tsc --noEmit` clean, ESLint 0 errors

**Not run, and it matters**

- Migrations 075-078 are written and column-verified but **unapplied**.
  Apply in order; 078 is destructive.
- `npm run fetch:eafc -- --verify <FC27 export>` then
  `npm run ingest:rosters --ratings <file>` — neither has met the real
  FC 27 file, because ea.com and sofifa are unreachable from the build
  sandbox. The CSV parser is verified against the FC 26 export, which
  has the same columns.
- `npm run seed:rounds` needs `API_FOOTBALL_KEY`. Six requests.
- No contract has been deployed. Nothing on-chain has been executed.

**The next real gap**

The live scoring pipeline is still World Cup shaped: it matches players
by `nationalityCode` against football-data.org TLAs and derives a
matchday from a bracket. It needs to read `season_gameweek_fixtures`
and match by club. Until then the equalized calendar is a schedule
nothing scores into.

---

## 60. The seed was written and never read

Found while answering a question about an unrelated file.
`npm run ingest:rosters` wrote `src/data/players-s2627.json`. Nothing
imported it. `ALL_PLAYERS` still came from `wc26-provisional.json` —
a thousand national-team players with no `clubId`.

So running the ingest changed nothing. Entry 52 identified exactly this
problem, built the whole pipeline to fix it, and left the last import
unchanged. Every card stayed ineligible for every competition.

**Fixed, and the fallback made loud.** The hand-typed roster survives so
the app renders without an ingest, but it warns at import that those
players have no club and nothing is eligible for anything. A silently
national roster in a club competition looks fine right up until nothing
scores — which is how this survived a whole session.

**The ingest now emits a complete `Player`.** The JSON is imported and
cast, so a missing field is a blank card rather than a type error:

- `nationalityCode` from a nation-name → ISO map covering all 105
  nationalities in the top five leagues. EA writes "Holland", "Korea
  Republic", "Congo DR", "Cape Verde Islands".
- `stats` from EA's six-stat block, with keepers read off the GK
  columns. EA leaves PAC…PHY blank for goalkeepers, so the naive read
  gives every keeper a row of zeros.
- `subPosition` from EA's granular code. Without it every midfielder
  defaults to CM and Salah renders as a central midfielder.

**REVERSAL COST:** n/a.

---

## 61. Scoring reads the calendar, and one function was eating the season

The live pipeline matched players by `nationalityCode` against
football-data.org's team codes and derived a round from a bracket. Both
had to go: players belong to clubs, and a round is a gameweek that
cannot be derived from a fixture at all.

**The bug underneath it.** `classifyMatchday` bucketed matchdays 1-3 as
group, 4-9 as knockout, and warned-and-discarded anything else. Fed
gameweek numbers it silently dropped every point earned from gameweek
10 onward out of users' totals — most of a season, gone, with a log
line.

There is no split to make. The domestic competitions are one long league
phase, and the only two-phase comp reads its round's real stage from
`competition_rounds`. The function is deleted. So is the
`qualified_to_knockouts_at` stamp, which would have marked every card
"qualified" in gameweek 4.

**A fixture with no gameweek scores nowhere, deliberately.** It fell in
a week the five leagues didn't align. The pass counts them and logs
them; making that an error would invite a "fix" that scores a lopsided
round.

**Player matching moved out of the provider** so it could be tested —
attributing a goal to the wrong player is exactly what needs tests. It
also revealed a second normaliser: the provider had its own copy that
didn't transliterate Ø, ł or đ, so Ødegaard failed to match while the
ingest's copy succeeded. Same bug as entry 55, in a file I hadn't
looked at.

**football-data.org is gone as a provider.** Its ids live in a different
space from every id in this app. Two providers would mean a translation
table nothing keeps honest — the drift the "use API-Football ids
verbatim" decision was taken to avoid.

**⚠ The UCL still scores nowhere.** `season_gameweek_fixtures` is
domestic-only by construction: it is keyed to the gameweek calendar,
and the UCL deliberately isn't equalized. Carlo's has rounds; nothing
maps a UCL fixture to one. That is the next gap.

**REVERSAL COST:** high.

---

## 62. Launch is 1 September, and the date is a data decision

The top-five leagues' summer transfer window shuts at the end of August.
Launching after it means the pool is settled: nobody buys a card on the
30th for a player who signs elsewhere on the 31st, and the roster
refresh against final squads happens once rather than daily.

**That refresh needed building.** A plain re-run of the ingest rebuilds
the pool and re-classes everyone — fine before launch, destructive
after. A card's class is baked into an on-chain supply cap the contract
refuses to re-register, so a player moving Elite → First Team leaves the
database and the chain permanently disagreeing about how many of that
card can exist.

`--refresh` keeps every returning player's class and quotas only the
newcomers. Counts drift uneven after a few windows; that is the right
trade, because uneven classes drain at slightly different rates and a
reclassified minted card is unfixable.

It reports who LEFT rather than acting. A player who dropped out of the
top five still has owned, tradable cards, and deciding their fate —
leave them, stop them scoring, offer a burn — is a product call, not
something an ingest should make quietly.

**REVERSAL COST:** low.

---

## 63. The front end was still describing a World Cup

A full audit of every user-facing surface against the rebuild. The
findings sorted into four kinds, and one of them was serious.

**Copy a regulated user was entitled to rely on.** The regional banner
told users in Germany, the UK and three US states that "TeamFooty is
free-to-play and awards no cash prizes during WC 2026." Packs cost USDG,
pools pay USDG, there is no WC 2026. A stale disclaimer is worse than
none. It now describes the model plainly and makes no claim about how
any jurisdiction classifies it — describing the product is something
that file can do; deciding whether it is a lottery in Lower Saxony is
not.

**Play money presented as real.** /cards rendered `users.balance` — the
faucet-funded ledger from the pre-USDG design — labelled "Cash / USDG
balance". The permanently-disabled Deposit and Withdraw buttons under it
were the tell nobody read. It reads the wallet now.

**A knockout bracket spliced into a league season.** `matchdayLabel`
mapped 4→R32, 5→R16, 6→QF, 7→SF, 8→F. Against gameweek numbers, every
player profile rendered `MD1 MD2 MD3 R32 R16 QF SF F MD9 MD10…`. Three
copies of it.

**The card was about the wrong team.** `getNationGradient` drove the
plate, the stripes and the wordmark, and the wordmark printed the
COUNTRY as the card's team label — Spain's red behind a Bayern
midfielder.

The replacement is **class, not club**, and that is the interesting
call. Club colours need 96 hand-picked pairs that stay legible under a
dark scrim and change with the kit deal — and a card coloured by club
says nothing about what it is worth, which is what a collection view
needs at a glance. Class already carries that and the palette exists.
A shelf of cards now reads as a distribution rather than a flag parade.

The club is on the card, in the wordmark, where a team name belongs.
`Player.club` had existed and been referenced in exactly one place in
the entire front end; it is now the identity line everywhere, and
searchable — typing "Arsenal" previously returned nothing.

**Two real bugs fell out of it:**

The lock banner approximated a round's end as firstKickoff + 28h, sized
for "a WC group day's spread". A club gameweek runs Friday to Monday, so
the banner reappeared on the Saturday counting down to the next
gameweek's lock while matches were still being played.

The injuries cron queried `league=1` — the World Cup. Every response was
empty, so every player looked fit.

**And one cost problem.** The scoring sweep is one request per league,
six a run at hourly cadence: 144/day against a 100/day free-tier cap,
spent mostly on days nobody played. It now reads the calendar first, for
free, and sweeps only leagues with a finished unscored fixture.

**REVERSAL COST:** low per item, high in aggregate.

---

## 64. Off-chain card movement is closed, not fixed

Three RPC functions still moved cards: `execute_card_purchase`,
`fill_open_offer`, and `execute_barter_swap`. Each updated
`player_cards.owner_id` in Postgres and settled the money against
`users.balance`.

Both halves of that are now wrong in a way that isn't a bug to patch.
The cards are ERC-1155 tokens in users' own wallets — a row update
moves nothing, so the DB and the chain disagree and the chain wins.
And `users.balance` is the retired faucet ledger, which means the
"payment" leg was free money. `fill_open_offer` was a reachable path to
acquiring a card someone else owned on-chain, in exchange for a number
that cost nobody anything.

The fix is not to make them settle in USDG. Migration 079 replaces
each function body with a RETIRED response, closes every standing offer
and barter, and comments `users.balance` as retired. The bodies are
gone rather than the functions, so an old client calling one gets a
refusal it can render instead of a 404 it can't.

**Offers and barter are refusals, not features awaiting a rewrite.**
`TeamFootyMarket` has no bid primitive and no two-way swap, and that is
deliberate. A bid is an escrowed commitment or it is a lie, and escrowed
bids across an ERC-1155 catalogue is a second market to build, secure
and test. A barter is two simultaneous transfers where neither side has
a price — there is no fee to take and no way to price the trade for a
tax basis. Both can come back as on-chain primitives when they earn
their own contract. Neither comes back as a database write.

**REVERSAL COST:** low. The functions still exist; restoring a body is
one migration. Restoring the *design* is not something we'd want.

---

## 65. Forge was disabled by accident, and is now disabled on purpose

Forge burns cards to mint a better one. It was gated on the World Cup's
`tournament_state` row, which the rebuild deleted — so the feature was
off because a lookup failed, not because anyone decided it should be.

That is one deploy away from being catastrophic. The gate was incidental
to code nobody was maintaining, and the moment something restored that
row, a feature that permanently destroys ERC-1155 tokens out of users'
own wallets would have come back on with no supply model behind it and
no tests.

`FORGE_ENABLED = false` is now an explicit constant. When forge returns
it needs a burn path the user signs, a cap-aware mint on the other side,
and a decision about what burning does to the destroyed card's scarcity
claim — `totalMinted` never decrements, so a forge that consumes three
cards permanently shrinks that player's circulating supply. That is a
good property. It should be a chosen one.

**REVERSAL COST:** none. It's a boolean, and turning it on is the part
that needs the work.

---

## 66. The contracts had never been run

Three deployed contracts holding real money, zero tests. Not
under-tested — untested. They were written, reviewed, reasoned about
carefully, and deployed on the strength of the reasoning.

93 tests now cover them. The reasoning turned out to be right almost
everywhere, which is the outcome that makes writing them feel optional
and is exactly why it isn't: the two things the suite corrected were
both cases where I had written down a belief about the contract that the
contract did not hold, and neither was visible by reading.

What the suite is actually for, in priority order: the fee split must be
exact at every price (USDG has six decimals, so a rounding error is a
real fraction of a cent that someone loses or is handed); supply caps
must be permanent in both directions, including that burning destroys
supply rather than freeing a slot; a merkle proof must not be replayable
across comps or redirectable to another address, because permissionless
claiming is the whole auto-drop UX and it is only safe if the leaf binds
the recipient; and both pool timelocks must hold on both sides — a
timelock that can be shortened isn't one.

Two deliberate choices in the harness. Reverts assert on the message,
not just on failure: every guard has its own string, and a test that
only checks "it reverted" passes when the transaction failed for a
completely unrelated reason. And the merkle tree is hand-rolled rather
than merkletreejs — a tree built by a library that shares the verifier's
assumptions proves nothing about the verifier, and the sorted-pair
detail is exactly where an off-chain tree and an on-chain
`MerkleProof.verify` come apart.

Deleted `TeamFootyPrizePool.sol` and `MockUSDC.sol` in the same pass.
Nothing referenced either. Both are hazards while they sit in
`contracts/`: MockUSDC is an owner-mintable ERC20 in a repo whose money
token is Paxos-issued and unmintable by us, and TeamFootyPrizePool is a
one-step-`Ownable` escrow with a season-end timestamp, superseded by the
multi-cycle rewards pool.

**REVERSAL COST:** n/a.
