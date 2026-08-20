# TeamFooty Operations Runbook

Launch-week incident response. Each scenario is: **symptoms → diagnosis →
remediation**. Copy-paste the diagnosis commands into your terminal or the
Supabase SQL Editor; the remediation step lists the action + expected
recovery time.

Keep this file open during launch window. First place to check on any
alert.

---

## 1. Scoring pipeline fails

**Symptoms:**
- Leaderboard doesn't update after match day.
- Vercel cron logs show errors from `/api/scoring`.
- Users report "my points never moved."

**Diagnosis:**
```sh
# Check the cron's last run. Vercel dashboard → Cron → history for /api/scoring.
# OR manually trigger and watch the response:
curl -H "Authorization: Bearer $CRON_SECRET" \
  https://teamfooty.vercel.app/api/scoring
```
Response shape: `{ success: true, matchesProcessed: N, scoresComputed: M, cleanup: {...} }`. If you see a 500 with a structured error, read the `code` field — `PGRST*` codes = Supabase, `42703` = missing column (schema drift; check `/api/health`).

**Remediation:**
- Transient network blip → retry the curl 2-3× with a 30s gap. Pipeline is idempotent (uses `UPSERT` on `match_scores(player_id, match_id)`).
- Schema drift → apply the missing migration from `supabase/migrations/`, then re-run.
- football-data.org rate-limited us → check the API's status page; we're on their free tier (10 req/min). Back off 1h then retry.
- Genuine bug → `logger.error` lines land in Sentry. Hot-fix branch, not an ad-hoc patch against prod.

Recovery window: scoring is append-only, no state lost. A delayed run just catches up on the next tick.

---

## 2. Pack-mint stuck on-chain

**Symptoms:**
- User claims pack → sees 11 cards in DB/UI.
- `/api/pack` response includes `onChain.error: "wallet_not_synced"` OR `failedTokenIds: [...]`.
- Users report "my cards aren't showing on-chain" / "my wallet looks empty."

**Diagnosis:**
```sql
-- How many cards lack on-chain presence? (token_id set but never confirmed
-- via the remint reconciliation pass.)
SELECT COUNT(*) FROM player_cards
 WHERE token_id IS NOT NULL
   AND owner_id IN (
     SELECT id FROM users WHERE wallet_address IS NOT NULL
   );
```

**Remediation:**
- First, check `ADMIN_PRIVATE_KEY`'s balance on Robinhood Chain. If < 0.01 ETH → out-of-gas on admin wallet; refill and retry (see scenario 6).
- Run the admin reconciliation pass:
  ```sh
  curl -X POST -H "Content-Type: application/json" \
    -d '{"secret":"'"$ADMIN_API_SECRET"'"}' \
    https://teamfooty.vercel.app/api/admin/remint-cards
  ```
  This is safe to re-run — it checks on-chain `balanceOf` before minting, so it skips cards that are already present.
- If admin wallet has balance but mints still fail → RPC instability. Check endpoint health and swap `RPC_URL` in Vercel env if needed.

Recovery window: mints go out at ~1/sec due to nonce serialization. 500 backlogged cards = ~10 min.

---

## 3. Trade settlement

**Current state: on-chain settlement is deliberately deferred.**

Trades commit in the database and record
`on_chain_status = 'pending_escrow'`. This is not a failure — it is the
expected state until the client-side buy flow is wired to
`TeamFootyMarket`. See `docs/DECISION_LOG.md` entries 47–48.

**What this means during an incident:** card ownership in the database
is ahead of the chain for these rows. The app is internally consistent;
the chain simply hasn't caught up. Do **not** try to "fix" a
`pending_escrow` row — there is no admin transfer function any more, and
the old `retry-on-chain-trade` action cannot succeed.

```sql
-- How many trades are waiting on the escrow backfill
SELECT count(*), min(created_at), max(created_at)
  FROM trades
 WHERE on_chain_status = 'pending_escrow';
```

**If you see `on_chain_status = 'failed'`:** that is a genuine failure
from a path that tried and broke, not a deferred one. Inspect
`on_chain_error`, which is the aggregated per-leg string from
`settleTradeOnChain`.

### Once escrow is live

Settlement will be a single user-signed transaction against
`TeamFootyMarket.buy()`, so the failure modes change completely:

- **`Seller no longer holds card`** — the seller moved or sold the card
  after listing. The listing is stale; `isFillable()` should have greyed
  it out client-side. No remediation needed beyond refreshing listings.
- **`Seller approval revoked`** — the seller withdrew their
  `setApprovalForAll`. Same as above: the listing is dead, not broken.
- **ERC-20 transfer failures** — the buyer's USDG allowance or balance
  is insufficient. Client-side problem; the transaction reverts and
  nothing moves.

None of these leave a half-settled trade, which was the entire point of
moving to escrow. A reverted `buy()` moves neither the card nor the
payment.

---

## 4. Supabase down

**Symptoms:**
- Every `/api/*` endpoint returns 500 with `code: "PGRST*"` or a connection timeout.
- `/api/health` returns 503 with `no_db_client` or probe failures across every table.
- Users see a blank state or error toasts everywhere.

**Diagnosis:**
1. Check Supabase status: https://status.supabase.com
2. If that's green, check the project dashboard for paused/suspended project (free tier pauses after 7 days of inactivity).
3. `curl https://teamfooty.vercel.app/api/health` — if you get a response at all, Next.js is healthy and it's purely DB.

**Remediation:**
- Supabase incident → wait. We have no backup DB this sprint. Post a status notice via `app/page.tsx` banner if the outage exceeds 15 min.
- Project paused → unpause in the Supabase dashboard; takes ~30s to warm up.
- Connection pool exhausted → restart is instantaneous via Supabase dashboard → Project → Restart. Will drop in-flight requests but brings everything back.

Recovery window: typically 5-30 min for Supabase incidents. Our app is entirely DB-dependent so there's no graceful-degradation path.

---

## 5. Privy down

**Symptoms:**
- New users can't sign up (login modal spins forever).
- Existing users can't refresh their session (gets logged out on every page load).
- `verifyAuth()` returns `"Invalid token"` for all requests.

**Diagnosis:**
1. Check Privy status: https://status.privy.io
2. Try a fresh incognito sign-in yourself. If you can't complete the Google OAuth round-trip, it's Privy.
3. Sentry should show a spike in `"Invalid token"` errors from `api-auth.ts`.

**Remediation:**
- Privy incident → post a status notice on the landing page. **Do not** swap auth providers mid-incident; the data model is Privy-ID-keyed and there's no rollback path.
- Existing signed-in sessions should still work if their Privy JWT hasn't expired (typically 1h) — the `verifyAuth` call is only slow/failing against Privy's server, not the stored token. If sessions keep getting dropped, that's the client-side `getAccessToken()` failing to refresh.

Recovery window: depends on Privy. Historical incidents typically resolve in <2h.

---

## 6. Admin wallet runs out of gas

**Symptoms:**
- Pack-mint calls start failing with `insufficient funds for gas`.
- `settleTrade` USDC transfers fail with the same error.
- Sentry floods with `transferMockUsdc failed` / `mintCardToUser failed`.

**Diagnosis:**
```sh
# Check admin wallet balance on Robinhood Chain.
# Substitute the admin EOA address you rotated to on Day 10.
curl -X POST https://sepolia.base.org \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_getBalance","params":["0xADMIN_ADDRESS","latest"]}'
```
Response is hex wei; anything below `0x2386f26fc10000` (~0.01 ETH) means we're in the danger zone.

**Remediation:**
- Fund the admin wallet with ETH on Robinhood Chain (testnet: faucet.testnet.chain.robinhood.com). L2 gas is cheap — a small balance covers thousands of mints.
- Once funded, queued mints auto-retry via `/api/admin/remint-cards` on the next cron tick. Or run it manually to drain the backlog faster (see scenario 2).

**Nonce collision variant:** if you see `nonce too low` / `replacement transaction underpriced`, two writes raced. Every admin-wallet writeContract is now wrapped in `runOnAdminWallet(label, fn)` which serializes submits through a single process-wide promise chain (`src/lib/chain.ts`). If you still see this error, two Lambda instances are likely running concurrent admin work — the queue is per-instance. Single-fix: run `remint-cards` and `retry-on-chain-trade` sequentially. Long-term fix for mainnet: Redis-backed lock or dedicated tx relayer.

Recovery window: funding the wallet is instant; draining a backlog runs at ~1 tx/sec.

---

## 7. Leaderboard goes stale

**Symptoms:**
- `/leaderboard` shows rankings that don't match what users are earning on the pack/squad page.
- `users.weighted_score` disagrees with `sum(match_scores) × captain multiplier × stage weight`.

**Diagnosis:**
```sql
-- Compare stored weighted_score against a re-computation
SELECT u.id, u.display_name, u.weighted_score AS stored, u.total_points, u.group_stage_points, u.knockout_points
  FROM users u
 WHERE u.weighted_score > 0
 ORDER BY u.weighted_score DESC
 LIMIT 20;
```
Sample 3-5 of those users and walk through their squads:
```sql
SELECT * FROM match_scores WHERE player_id IN (
  SELECT DISTINCT player_id FROM player_cards WHERE id IN (
    SELECT gk_card_id FROM squads WHERE user_id = '<uuid>'
    UNION ALL SELECT def1_card_id FROM squads WHERE user_id = '<uuid>'
    -- etc.
  )
);
```

**Remediation:**
- Trigger a scoring re-run (idempotent):
  ```sh
  curl -X POST -H "Authorization: Bearer $SCORING_API_SECRET" \
    https://teamfooty.vercel.app/api/scoring
  ```
- If the numbers are still off, the captain multiplier or stage weight might be misapplied. Check `src/lib/scoring-pipeline.ts` — the weighting math is in `calculateWeightedScore`.
- Worst case: truncate `match_scores` for the affected matchday and re-process. Users' `weighted_score` is recomputed from scratch each pipeline run, so no manual cleanup needed.

Recovery window: a full re-score takes ~2 min.

---

## 8. Offers expired but not cleaned up

**Symptoms:**
- Users see offers they thought were expired in their "incoming offers" list.
- Sellers can still accept long-past offers from buyers who have no balance anymore.
- `/api/marketplace` GET returns listings with stale `highestOffer` values.

**Diagnosis:**
```sql
-- Count stale offers not yet marked expired
SELECT COUNT(*) FROM offers
 WHERE status = 'pending' AND expires_at < NOW();

SELECT COUNT(*) FROM open_offers
 WHERE status = 'open' AND expires_at < NOW();
```

**Remediation:**
- The daily `/api/scoring` cron runs `cleanupExpiredOffers()` as a side-job. If it's been >24h since the last cron fire and stale offers are building up, trigger it manually:
  ```sh
  curl -H "Authorization: Bearer $CRON_SECRET" \
    https://teamfooty.vercel.app/api/scoring
  ```
- Listings that have expired (`list_expires_at < NOW()`) are filtered out on read in `/api/marketplace` GET, so stale listings aren't visible — but the `is_listed = TRUE` flag stays set until a user explicitly cancels. Optional cleanup pass:
  ```sql
  UPDATE player_cards
     SET is_listed = false, list_price = null, list_expires_at = null
   WHERE is_listed = true AND list_expires_at < NOW();
  ```

Recovery window: cleanup is O(N) over the offer rows; takes seconds.

---

## 9. Prize pool — distribution at season end

The prize pool is an on-chain merkle-claim escrow (`TeamFootyPrizePool.sol`).
USDC accumulates in it from the 2.5% pool-share of every trade. At season
end, the platform multi-sig publishes a merkle root of `(address, cumulative)`
leaves and recipients pull-claim. This section covers the operational steps.

### Pre-conditions

- `TeamFootyPrizePool` is deployed; address in `NEXT_PUBLIC_PRIZE_POOL_CONTRACT`.
- `owner()` of the pool is the Safe multi-sig (NOT an EOA).
- `seasonEndTimestamp()` is in the past — claims are blocked before this.
- The trades table reflects the final settled state (all trades on-chain, no
  pending settlements).

### Roles + sign-off

- **Distribution prep** (engineer): pulls scoring data from Supabase, computes
  the per-address payout, generates the merkle tree, hands the root + the full
  leaf list to the multi-sig signers for review.
- **Multi-sig signers** (M-of-N): independently spot-check leaves against the
  leaderboard, sign + execute `setMerkleRoot(root)` via the Safe UI.
- **Users**: claim individually with their proof from the Distribution UI.

### Distribution checklist

```bash
# 1. Snapshot the final leaderboard. Stop accepting new trades first.
psql $SUPABASE_DB <<SQL
SELECT user_id, weighted_score
FROM users_with_weighted_score   -- or whatever the season-final view is
ORDER BY weighted_score DESC;
SQL

# 2. Compute payouts off-chain. Each row -> (wallet_address, amount_in_usdc_units).
#    Confirm sum(amount) <= prize_pool.balance() on-chain.

# 3. Build the merkle tree. Each leaf = keccak256(abi.encodePacked(addr, cumulativeAmount)).
#    Use OpenZeppelin's StandardMerkleTree builder for matching verify semantics.

# 4. Hand the root + the full leaf list to multi-sig signers in a shared doc.
#    Signers spot-check 5-10 leaves before signing.

# 5. Multi-sig executes setMerkleRoot(root) via Safe UI:
#    Safe -> New Transaction -> Contract Interaction
#    Contract: <PRIZE_POOL_ADDRESS>
#    Method:   setMerkleRoot
#    Args:     <root>

# 6. Publish the per-user proofs to the claim UI. Users self-serve.
```

### Amending a published distribution

Wrong leaf? Off-by-one in payouts? Publish a NEW root with corrected
*cumulative* amounts. The contract uses cumulative-claim semantics: a user
who already withdrew $X under the old root can withdraw the *difference*
under the new one. No double-payments, no resets.

### Emergency rescue

Used only if the contract becomes permanently unusable (corrupt scoring
data, protocol shutdown, found bug). Rescue is gated by a 30-day timelock
to give users time to react.

```
1. Multi-sig: proposeRescue()      # starts the 30-day clock
2. Wait 30 days. Anyone can verify rescueProposedAt() on-chain.
3. Multi-sig: executeRescue(to)    # sweeps all USDC to `to`
   OR
   Multi-sig: cancelRescue()       # if the issue was resolved
```

### Recovery window

Distribution prep + sign-off is hours-to-days. Once `setMerkleRoot` lands,
claims are immediate per user. If a user's wallet changes between accrual
and claim time, treat as a one-off — a new merkle root with the corrected
address gets published.

---

## 10. Burn-phase trigger rehearsal (pre-launch)

The burn mechanic unlocks when the tournament flips from group stage to
knockouts. The flip is operator-triggered, not automatic — we want
human eyes on the standings before users start permanently destroying
cards. Rehearse the flip end-to-end on staging at least once before
launch so the live trigger isn't a first run.

### Pre-conditions

- Migration 025 applied (creates `tournament_state` + `prize_distributions`).
- Mock tournament generator (`/api/scoring` with `mock=true`) available
  and seeded enough match data that group-stage standings exist.
- A throwaway test account with a built squad on staging.
- `ADMIN_API_SECRET` set in staging Vercel env.

### Rehearsal steps

1. **Verify default state.** `tournament_state.phase` should be `group`
   on a fresh DB — the burn UI on staging shows the "Burn opens after
   group stage" countdown.

   ```sql
   SELECT phase, eliminated_teams, advancing_teams, updated_at
     FROM tournament_state WHERE id = 'wc2026';
   ```

2. **Score group-stage matches.** Hit `/api/scoring?mock=true` (or run
   the mock tournament endpoint) to populate `match_scores` so the
   standings have data to compute eliminated/advancing teams.

3. **Trigger the phase flip.** Auto-compute mode reads standings:

   ```sh
   curl -X POST -H "Content-Type: application/json" \
     -H "Authorization: Bearer $ADMIN_API_SECRET" \
     -d '{"phase":"ro32","auto":true}' \
     https://staging.teamfooty.vercel.app/api/admin/set-tournament-phase
   ```

   Or override with explicit lists for a controlled rehearsal:

   ```sh
   curl -X POST -H "Content-Type: application/json" \
     -H "Authorization: Bearer $ADMIN_API_SECRET" \
     -d '{
       "phase":"ro32",
       "advancingTeams":["FRA","BRA","ENG","ESP", ...],
       "eliminatedTeams":["JPN","SAU","TUN", ...]
     }' \
     https://staging.teamfooty.vercel.app/api/admin/set-tournament-phase
   ```

4. **Verify the row updated.**

   ```sql
   SELECT phase, jsonb_array_length(advancing_teams), updated_at
     FROM tournament_state WHERE id = 'wc2026';
   ```
   Phase should be `ro32`, `updated_at` should be within seconds.

5. **Verify the burn UI unlocks.** Sign in as the test account, open
   `/profile?tab=forge`. The Burn (downward) and Replace (retirement)
   options should now be enabled. The "Burn opens after group stage"
   countdown should be gone.

6. **Run a test burn.** Combine three Squad Player cards via the
   forge. Confirm:
   - The action succeeds with a result card.
   - Burnt cards are removed from `player_cards`.
   - `burn_log` has a fresh row with `burn_type = 'upward'`.

7. **Roll back state.** Reset to `group` so the staging environment is
   back to its starting state for the next rehearsal:

   ```sh
   curl -X POST -H "Content-Type: application/json" \
     -H "Authorization: Bearer $ADMIN_API_SECRET" \
     -d '{"phase":"group","advancingTeams":[],"eliminatedTeams":[]}' \
     https://staging.teamfooty.vercel.app/api/admin/set-tournament-phase
   ```

   Optionally clear the test burn:

   ```sql
   DELETE FROM burn_log WHERE created_at > NOW() - INTERVAL '1 hour';
   ```

### Live cutover (during the actual tournament)

Same steps 1–5 against production. **Do not** roll back state in step 7;
the live flip is one-way for the tournament duration. If you need to
amend (e.g. wrong eliminated team list), call the same endpoint with
the corrected lists — it overwrites in place.

Recovery window: the flip is instant on the DB; UI picks up on the
next page load (the burn page reads `tournament_state` server-side).

---

## General response pattern

1. **Verify the blast radius** — is this one user, one feature, or everyone? SQL counts tell you fast.
2. **Check `/api/health`** first — it surfaces schema drift in one GET.
3. **Check Sentry** — the structured-error sweep means every 5xx has `code`, `message`, `details`, `hint` fields.
4. **Retry the idempotent path** before anything destructive.
5. **Post a status note** on the landing page if the incident will take >15 min to resolve.

Out-of-band channels if the app itself is down: ops communication happens in `team-incident` Slack (or wherever you set it up). Runbook lives in git so it's always readable via GitHub even with prod down.
