# Stress Testing

Three k6 scenarios live in `stress/` for pre-launch load verification.
Written for Day 9 of the WC 2026 sprint; the plan was to run them against
a Vercel preview, triage the breakpoints, and ship fixes before launch.

## Setup

1. Install [k6](https://k6.io/docs/get-started/installation/):
   ```
   # macOS
   brew install k6
   # Linux
   sudo gpg -k && sudo gpg --no-default-keyring \
     --keyring /usr/share/keyrings/k6-archive-keyring.gpg \
     --keyserver hkp://keyserver.ubuntu.com:80 --recv-keys C5AD17C747E3415A3642D57D77C6C491D6AC1D69 \
     && echo "deb [signed-by=/usr/share/keyrings/k6-archive-keyring.gpg] https://dl.k6.io/deb stable main" \
     | sudo tee /etc/apt/sources.list.d/k6.list \
     && sudo apt-get update && sudo apt-get install -y k6
   ```

2. Provision test accounts. Each scenario needs pre-captured Privy bearer
   tokens. Grab one from DevTools → Network tab of a logged-in session
   (same drill as Day 8 API testing) for each throwaway account, then
   build the fixture JSONs.

3. Fixture files (git-ignored — these hold tokens). Sizes below match
   the scaled-down diagnostic variants in `stress/*.js`:
   - `tokens.json` — `[{ userId, bearer }]` × 5 throwaway accounts
   - `buyers.json` — `[{ userId, bearer }]` × 5 pre-funded buyers
   - `listings.json` — `[{ cardId, sellerId, price }]` × 3 live listings
     from 3 different sellers
   - `players.json` — array of ~10 player_id strings
     (e.g. `["e-fwd-1", "e-mid-2", ...]`)

## Scenarios

### 1. Pack claim burst — `stress/pack-claim.js`

500 concurrent pack claims, ramping from 0 → 500 VUs over 2 min.
Targets: connection-pool exhaustion, admin-wallet nonce collisions on the
on-chain mint, and rate-limit false positives from shared-IP buckets.

```sh
BASE_URL=https://teamfooty-preview.vercel.app \
TOKENS_FILE=./tokens.json \
  k6 run stress/pack-claim.js
```

**Expected failure modes:**
- Supabase connection pool → 500s with timeout messages. Fix: raise pool
  or add a retrying wrapper on the service client.
- Admin wallet nonce races in `mintCardsForUser` → some cards land with
  `token_id` but no on-chain presence. Fix: serialize chain writes
  through a queue, not `Promise.all`.
- Too many 429s → rate preset too tight OR IP bucketing despite the userId
  fix from Day 7. Inspect Upstash logs.

### 2. Marketplace contention — `stress/marketplace-buy.js`

Scaled-down diagnostic: 15 VUs across 3 listings → ~5 concurrent buyers
per card, exactly-one-winner invariant. Tests whether
`execute_card_purchase` RPC serializes correctly without needing a
hundred pre-funded throwaway accounts. Per-status counters split `200
won` from `200 lost` (RPC returning `{success:false}` at 200 vs the
preferred 409) and a first-body-per-status log surfaces Vercel ACM
intercepts in the first 3 seconds.

```sh
BASE_URL=... BUYERS_FILE=./buyers.json LISTINGS_FILE=./listings.json \
  k6 run stress/marketplace-buy.js
```

The `handleSummary` output highlights if observed wins exceed expected
wins — that's a double-buy bug in the RPC. Check `SELECT card_id, COUNT(*)
FROM trades GROUP BY card_id HAVING COUNT(*) > 1;` as a post-run sanity.

**Expected failure modes:**
- Multiple wins per cardId → `FOR UPDATE` lock missing in the RPC.
- All 5xx losses → exception path in RPC instead of structured `{success:
  false, code: "PRICE_CHANGED"}`.

### 3. Offer-create write pressure — `stress/offer-create.js`

Scaled-down diagnostic: 5 buyers, ~10 players, peak 20 VUs ramping over
~50s. Enough volume to push each buyer past the trade preset's 20/min
rate limit — 429s from there are EXPECTED; the `status_429_with_retry_after`
counter asserts they come back with a clean `Retry-After` header. Tests
the `create_open_offer` RPC and the `(buyer, player)` uniqueness index
(collisions should surface as `400 duplicate`, never a 23505 bubble-up).

```sh
BASE_URL=... BUYERS_FILE=./buyers.json PLAYERS_FILE=./players.json \
  k6 run stress/offer-create.js
```

**Expected failure modes:**
- 5xx from the uniqueness index → RPC should return `code: "DUPLICATE"`
  with 400, not bubble the 23505 up. (See `create_open_offer` migration.)
- Rate-limit responses missing `Retry-After` → Upstash wrapper not
  setting the header. Check `src/lib/rate-limit.ts`.

## Fix-order guidance

The sprint plan called out the three most likely breaks:

1. ~~Admin-wallet nonce collision (scenario 1)~~ — **shipped**.
   `runOnAdminWallet(label, fn)` in `src/lib/chain.ts` serializes every
   admin-wallet writeContract through a single process-wide promise
   chain. Wraps submit only (not the receipt wait) so concurrent
   submits get sequential nonces without blocking on uncommitted
   mempool state. Per-serverless-instance — for true cross-instance
   correctness on mainnet we'd add a Redis lock or move to a
   dedicated tx relayer.
2. Supabase pool exhaustion (scenario 1 + 3) — tune the pool or add
   retry-with-backoff on service-role queries.
3. Rate-limiter false positives (all scenarios) — ensure every
   mutation-class endpoint buckets by userId when auth is present.

Past those three, anything surfaced by the scenarios is fair game.
Capture the `summary.json` and open a followup rather than patching
live during the test run.
