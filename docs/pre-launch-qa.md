# Pre-launch QA — TeamFooty WC 2026

Operator walkthrough before flipping the prod domain live. Walk top-to-bottom on a Vercel preview (or staging) account separate from your dev account. Anything marked ⚠ blocks launch; ✓ is nice-to-have.

Target green-light date: **May 26, 2026** (≥2 weeks before June 11 kickoff).

---

## 0. Pre-flight (5 min)

Confirm in Vercel env vars (Production + Preview):

| Var | Source / why |
|---|---|
| `API_FOOTBALL_KEY` | Paid Pro tier — needed for `/fixtures/players` + `/injuries` |
| `CRON_SECRET` | Auto-set by Vercel — verify it's present and matches GH Actions secret |
| `ADMIN_API_SECRET` | For burn-mechanic + register-players + any admin route |
| `SCORING_API_SECRET` | Manual scoring trigger fallback |
| `NEXT_PUBLIC_PRIVY_APP_ID` | Privy auth |
| `PRIVY_APP_SECRET` | Privy server verification |
| `ADMIN_PRIVATE_KEY` | EOA that mints + transfers on Cards contract |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` | Rate-limit + cache |
| `SUPABASE_SERVICE_ROLE_KEY` + `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` | DB |
| `VAPID_PRIVATE_KEY` + `NEXT_PUBLIC_VAPID_PUBLIC_KEY` + `VAPID_CONTACT` | Web push |
| `NEXT_PUBLIC_REWARDS_POOL_CONTRACT` + `PLATFORM_TREASURY_ADDRESS` | On-chain pool |

Supabase: all migrations applied (latest = 061). Re-run `060_user_soft_delete.sql` if you hit "deleted_at does not exist" — it's idempotent now.

---

## 1. Data pipeline verification (10 min)

```bash
git pull
npm install
npm run seed:api-football        # writes ~1000 players to wc26-provisional.json
npm run enrich:sofifa            # ~50 min — overwrites heuristic ratings with FIFA data
```

Spot-check after each:
- After seed: `wc26-provisional.json` should be ~1MB+, mention all 48 nations, every player has `apiFootballId`
- After enrich: top-tier players (Messi, Mbappé, Haaland, Vinícius) should have rating ≥ 88. If they're stuck at 70-something the sofifa enrich was blocked — check `data-raw/sofifa-enrich-report.json` for the `unmatchedRows` list.

Then register on-chain:
```bash
curl -X POST https://teamfooty.vercel.app/api/admin/register-players \
  -H "Content-Type: application/json" \
  -d '{"secret":"<ADMIN_API_SECRET>"}'
```
Response should show `newlyRegistered: <delta>`. Idempotent — safe to re-run.

⚠ **Block launch if:** Vercel deploy fails post-seed (build size?), or seed file has < 800 players.

---

## 2. Smoke-test flow (30-45 min)

Use a throwaway email + a fresh Privy wallet. Run on Vercel preview, not local — only the deployed env exercises the real Privy callbacks + Base Sepolia paths.

### Signup → pack
1. Visit `/`, click "Get Started"
2. Sign up with throwaway Google / email → land on `/dashboard`
3. Age gate appears → confirm → dismissed
4. Geo banner appears (depending on IP) → dismiss
5. Visit `/pack` → "Claim Pack" → animation runs → 11 cards revealed
6. Verify in Privy: ERC-1155 tokens minted to embedded wallet
7. Visit `/team` → empty squad, 11 cards in inventory

⚠ Block if: pack mint fails (admin wallet out of gas?), Privy wallet doesn't show tokens, or cards don't appear in inventory.

### Squad build (1-3-3-1)
1. Drag 1 GK + 3 DEF + 3 MID + 1 FWD into formation slots
2. Set captain (1.5× multiplier)
3. Save squad
4. Refresh — squad persists

⚠ Block if: position constraints don't enforce (e.g., DEF allowed in FWD slot), or save doesn't persist.

### Marketplace
1. Visit `/marketplace`
2. **List**: pick a card → list for sale at 0.001 ETH equivalent → slide-up modal works on mobile
3. **Buy**: switch to another throwaway account → buy the listed card → settlement on-chain → both users' inventories update
4. **Offer**: third account makes an offer → seller accepts → settles
5. **Barter**: card-for-card barter proposal → counterparty accepts → both inventories swap
6. Verify 5% platform fee accrued on cash sales (check `prize_pool_balance` table)

⚠ Block if: settlement leaves cards orphaned (neither party has them) or duplicated.

### Notifications
1. In `/settings` enable web push → grant permission
2. Trigger a notification (e.g., have another account make an offer on your listing)
3. Confirm push lands on desktop OR mobile
4. Check `/inbox` — same notification appears in-app

⚠ Block if: push token registers but no delivery, OR push works but `/inbox` is empty.

### Mobile PWA install
1. On phone: visit prod URL in Safari/Chrome
2. "Add to Home Screen" → app icon installs
3. Open from home screen → loads in standalone mode (no browser chrome)
4. Bottom tab bar renders at 90px clearance above iOS home indicator

✓ Polish if: chrome reappears in standalone, OR home-screen icon is generic Vercel placeholder.

### Live scoreboard (only verifiable if a friendly is live)
1. Visit `/fixtures` → Matches tab
2. If a friendly is happening: the row should pulse and show minute counter
3. Refresh every 30s — score should update without page reload

✓ Skip if no live matches in your window.

---

## 3. Cron health-check (10 min)

All 6 crons verified wired (Vercel + GH Actions mirrors). Confirm each fires once:

| Cron | Schedule | Verify by |
|---|---|---|
| `/api/scoring` | daily (Vercel) | Run manually: `curl -H "Authorization: Bearer $SCORING_API_SECRET" /api/scoring?mock=true` — should return `{success: true}` with player score writes |
| `/api/cron/upcoming-matches` | hourly | Check `notifications` table for `match_starting` rows around match windows |
| `/api/cron/round-lock-reminders` | 15-min | `competition_rounds.lock_*_notified_at` columns get stamped |
| `/api/cron/fbref-sync` | 30-min | `match_scores` rows for completed fixtures get written |
| `/api/cron/practice-tournament` | 30-min | `practice_runs.last_advanced_matchday` increments |
| `/api/cron/player-status` | 6-hourly | `player_status` table has fresh `updated_at` |

Vercel Hobby caps cron at daily, so the sub-daily ones run via GH Actions. Check `.github/workflows/<cron-name>.yml` runs in Actions tab.

⚠ Block if: scoring cron returns 401 (wrong secret), or `match_scores` doesn't populate after a finished fixture.

---

## 4. Burn-mechanic rehearsal (20 min)

End-of-group-stage flip. Required to validate before real-world fire on **June 25, 2026** (group stage ends).

### Endpoint
```
POST /api/admin/set-tournament-phase
Content-Type: application/json

{
  "secret": "<ADMIN_API_SECRET>",
  "tournamentId": "wc2026",
  "phase": "ro32",
  "eliminatedTeams": ["IRN", "QAT", "JOR", ...],
  "advancingTeams": ["BRA", "ARG", "FRA", ...]
}
```

Phase values: `pre-start | group | ro32 | ro16 | qf | sf | final | complete`. Codes are FIFA TLAs (`fifaTLA` field from `WC_2026_NATIONS`).

### Rehearsal procedure (staging)
1. Confirm `tournament_state.phase = "group"` in supabase
2. Build a fake elimination list (any 16 nations) + advancing list (the other 32)
3. POST the endpoint — response should be `{success: true, phase: "ro32", eliminatedCount: 16, advancingCount: 32}`
4. Check `tournament_state` row updated
5. Check `admin_audit_log` for the POST entry with IP + payload hash
6. On a test account holding cards from an eliminated team: visit `/profile` → cards should show "burnable" state with a swap-to-knockout-team CTA
7. Click the swap → user trades eliminated card → gets advancing-team card
8. **Rollback**: POST again with `phase: "group"` and `eliminatedTeams: []`, `advancingTeams: []` → state reverts

### Idempotency check
- Re-run the same POST twice → no duplicate writes (upsert on same row)
- Auto-compute mode: POST with `autoComputeFromScores: true` and no team lists → it ranks nations by group-stage points and splits top 32 / bottom 16 automatically

⚠ Block if: rollback doesn't restore "group" phase, or admin_audit_log doesn't capture the call, or auto-compute returns wrong totals.

---

## 5. Go / no-go checklist

Before flipping prod DNS:

- [ ] All env vars set in Production (not just Preview)
- [ ] `wc26-provisional.json` has all 48 nations + enriched ratings on the top ~30 stars
- [ ] `/api/admin/register-players` returned success, all tokenIds registered on Sepolia
- [ ] Throwaway-account full flow passed: signup → pack → squad → trade → settle → notification
- [ ] PWA installs cleanly on iOS + Android
- [ ] All 6 crons fired ≥1 time successfully (check logs)
- [ ] Burn rehearsal completed + rollback verified
- [ ] Sentry catching errors (`sentry.io/projects/teamfooty/issues`)
- [ ] Privy webhook delivery verified
- [ ] Prize pool contract holds 0 USDC at launch (intentional — accrual via marketplace fees)
- [ ] Terms + Privacy pages link from footer + age-gate
- [ ] `/dev/preview` 404s in production (gated)

If any line above is unchecked at the May 26 review, push launch to early June and revisit. The May 5-19 buffer exists for exactly this.

---

## Useful curl snippets

Register all players (idempotent):
```bash
curl -X POST https://teamfooty.vercel.app/api/admin/register-players \
  -H "Content-Type: application/json" \
  -d '{"secret":"<ADMIN_API_SECRET>"}'
```

Manual scoring trigger (mock data):
```bash
curl -X POST "https://teamfooty.vercel.app/api/scoring?mock=true" \
  -H "Authorization: Bearer <SCORING_API_SECRET>"
```

Tournament phase flip (burn trigger):
```bash
curl -X POST https://teamfooty.vercel.app/api/admin/set-tournament-phase \
  -H "Content-Type: application/json" \
  -d '{"secret":"<ADMIN_API_SECRET>","phase":"ro32","autoComputeFromScores":true}'
```

Force player-status refresh:
```bash
curl "https://teamfooty.vercel.app/api/cron/player-status?secret=<CRON_SECRET>"
```
