# WC Competition Pivot — Build Plan

> **Today:** 2026-04-30 · **Soft launch target:** ~2026-05-22 · **WC kickoff:** 2026-06-11
> **Build window:** 6 weeks total = ~3w build + 1w buffer + 2w beta

## Scope

6 active competitions for WC + 2 greyed placeholders.

| Comp | Type | Picks | Scoring focus |
|---|---|---|---|
| Vicente's Patience | Lineup | 8 starters + 3 bench, captain (1.5×) | Position-based fantasy scoring (see rules page) |
| Cristiano's Verdict | Stat | 3 + 2 bench | 4pt open-play goal, 2pt penalty goal |
| Lionel's Needle | Stat | 3 + 2 bench | 4pt assist, 1pt key pass |
| Sergio's Gamble | Stat | 3 + 2 bench | 2pt yellow card, 5pt red card |
| Ngolo's Shield | Stat | 3 + 2 bench | 1pt tackle, 1pt interception, 1pt block |
| Thibaut's Wall | Stat | 2 + 1 bench (GK supply) | 1pt save, 5pt pen-save, 3pt CS |
| Juninho's Gambit | Stat (placeholder) | — | Greyed out, S26/27 |
| Luka's Lenses | Stat (placeholder) | — | Greyed out, S26/27 |

**Cross-cutting:**
- One pack, one inventory, one marketplace. Cards multi-use across comps.
- Captain only in Vicente's. No captain in stat comps.
- Submission deadlines per round: 1h before first match. WC = 8 lock windows (3 group + 5 KO).
- Stat-comps pre-fill from heuristic on pack-open. Vicente's user-driven.
- Eligibility: Thibaut's GK-only; all other stat comps open to any position.
- Bench = pre-match injury substitution only.
- Card cap stays 22 for WC.

**Fees:** 6% on cash trades = 1% platform + 1.5% lineup pool (Vicente's) + 0.5% × 7 stat-comp pools. Placeholder buckets accrue but settle to mock platform rev at end-of-final (mock-USDC has no continuity to real-money S26/27 pool).

**Settlement:** End of group stage = 10% of pool per comp. End of final = remaining 90%. Stepped top-N curve, weighted distribution, $1 floor per payout.

### Top-N curve (per comp, applied per `active_users_in_comp`)

| Active in comp | Places paid |
|---|---|
| ≤ 1,000 | 10 |
| 1,001 – 2,500 | 50 |
| 2,501 – 5,000 | 200 |
| 5,001 – 10,000 | 500 |
| > 10,000 | 10% of active |

### Within-N distribution

| Place | Share |
|---|---|
| 1st | 22% |
| 2nd | 14% |
| 3rd | 10% |
| 4th – 10th | 5% each (35% total) |
| 11th – 50th (when applicable) | 0.45% each |
| 51st – 500th (when applicable) | 0.025% each |
| 501st+ | residual flat split |

If $1 floor would be violated, contract paid places until each receives ≥ $1.

---

## Phase 0 — Pre-work (~2 days · April 30 – May 2)

**Goal:** unblock data layer before product work.

- Procure API-Football paid tier key. Add to Vercel env (`API_FOOTBALL_KEY`).
- Verify all needed stat fields populate end-to-end against a recent fixture via `src/lib/match-data/api-football-provider.ts`:
  - `penaltyGoals` (Cristiano's — penalty subset of total goals)
  - `keyPasses` (Lionel's, Vicente's MID/FWD)
  - `tacklesWon`, `interceptions`, `blocks` (Ngolo's, Vicente's DEF/MID)
  - `yellowCards`, `redCards` (Sergio's, Vicente's universal)
  - `saves`, `penaltySaves`, `cleanSheet` (Thibaut's, Vicente's GK)
- If any field is missing or inconsistent: decide swap-out (estimate from other signals, drop scoring rule, or change provider).
- **Hard gate** — don't proceed to Phase 1 until verified.

## Phase 1 — Schema (~3 days · May 3 – 5)

**Goal:** all DB shapes exist before any code references them.

- **Migration 042 — `competitions` seed.** Insert 8 rows: `wc2026-vicentes`, `wc2026-cristianos`, `wc2026-lionels`, `wc2026-lukas`, `wc2026-ngolos`, `wc2026-thibauts`, `wc2026-juninhos` (placeholder), `wc2026-sergios` (placeholder). Add column `competitions.is_active BOOLEAN` so placeholders are visible-but-disabled in UI.
- **Migration 043 — `competition_rounds`.** `(id, competition_id, round_label, lock_at, first_kickoff_at)`. Seed 8 WC rounds (MD1, MD2, MD3, R32, R16, QF, SF, F) per active comp = 48 rows. `lock_at = first_kickoff_at - 1h`.
- **Migration 044 — `competition_picks`.** `(user_id, competition_id, round_id, position_slot, card_id, is_bench, bench_order)`. Unique on `(user_id, comp_id, round_id, position_slot)`. RLS: users read/write own picks until lock.
- **Migration 045 — `competition_scores`.** `(competition_id, user_id, round_id, points, rank, updated_at)`. PK `(comp_id, user_id, round_id)`. Index on `(comp_id, round_id, points DESC)` for LB queries.
- **Migration 046 — `competition_prize_pools`.** `(competition_id, accrued_usdc, last_settled_at, pending_payout_usdc)`. Seed 8 rows.
- **Migration 047 — fee trigger update.** Replace fee-split logic in migration 037 trigger. New split per trade: 1% platform + 1.5% Vicente's + 0.5% × 7 stat-comp pools = 6%. Placeholder buckets accrue but settle to `platform_revenue` at end-of-final.

## Phase 2 — Scoring engine extension (~4 days · May 6 – 9)

- Refactor `src/lib/scoring.ts` into `src/lib/scoring/`:
  - `scoring/vicentes.ts` — existing `calculateMatchPoints` renamed.
  - `scoring/cristianos.ts` — 4pt open-play, 2pt penalty.
  - `scoring/lionels.ts` — 4pt assist, 1pt key pass.
  - `scoring/sergios.ts` — 2pt yellow, 5pt red.
  - `scoring/ngolos.ts` — 1pt tackle, 1pt int, 1pt block.
  - `scoring/thibauts.ts` — 1pt save, 5pt pen-save, 3pt CS.
  - Each exports `score(stats: RawMatchStats): number`.
- New `src/lib/competition-heuristic.ts`:
  - `pickBestForComp(inventory, compId, statsHistory): { starters: Card[], bench: Card[] }`.
  - Heuristic per comp: highest recent stat-of-interest from prior fixtures. Pre-tournament fallback: player base rating + position match.
  - Eligibility filter: Thibaut's only GKs; others open.
- Vitest specs alongside each scorer + heuristic. ~20 cases per comp covering edges.
- Update `src/lib/scoring-pipeline.ts`:
  - For each scored fixture, loop over 6 active comps.
  - For each user with picks past lock for that round, sum stats from picked players, write `competition_scores` row.
  - Vicente's writes for all users with a saved squad; stat comps write only for users who submitted picks.

## Phase 3 — Picks API + pack-open pre-fill (~3 days · May 10 – 12)

- `GET /api/picks?compId=X&roundId=Y` — return user's picks for a comp+round.
- `PUT /api/picks` — upsert picks. 410 Gone if `now > round.lock_at`. Validate slot, eligibility, ownership.
- `POST /api/picks/prefill` — internal-only, called by mint flow after pack-open. Runs heuristic for the 5 stat comps, seeds round-1 picks.
- Update `src/lib/store.ts` `claimPack` action: after mint completion, fire `/api/picks/prefill` for the 5 stat comps. Vicente's stays user-driven.
- Round-lock utility `isRoundLocked(roundId)` consumed by API + UI.

## Phase 4 — Team page UI (~6 days · May 13 – 18)

- **Comp selector** at top of `/team`. Default = Vicente's. Active comps clickable; placeholders greyed and unclickable.
- **Vicente's view:** existing `team-builder.tsx`, no logic changes.
- **Stat-comp view** (new `src/components/team/stat-comp-picker.tsx`):
  - 3+2 grid (2+1 for Thibaut's). Starters above, bench below with B1/B2 order.
  - Inventory grid sorted by best-fit-for-this-comp (heuristic score descending).
  - Position-eligibility filter (Thibaut's locks to GK; others open).
  - Click-to-select; click-selected to remove.
  - "Heuristic picked these" indicator on cards from pre-fill, fades when user manually swaps.
  - Round selector (default: next unlocked round). Lock-countdown.
  - Save button → `PUT /api/picks` → toast on success.
- **Comp summary card** above the picker: comp name, scoring rules summary, current round, lock-in time, current rank.

## Phase 5 — Leaderboard + prize-pool widgets (~4 days · May 16 – 19, can overlap Phase 4)

- `/leaderboard` gets a comp dropdown above the existing tab strip. Tabs become Round-1/2/3/.../Total within the selected comp.
- Refactor `leaderboard.tsx`: read `competition_scores` filtered by `competition_id`, aggregate by user. Realtime channel per comp.
- New `<PrizePoolWidget compId>` on `/leaderboard` and on the team-page comp summary card. Reads `competition_prize_pools.accrued_usdc`. Shows test-USDC accruing live.
- Top-N curve display: "Top X paid this stage" — uses the stepped-tier function based on active-users-in-comp.

## Phase 6 — Settlement + test-USDC airdrop (~4 days · May 20 – 23)

- `src/lib/settlement.ts`:
  - `computePayouts(compId, stage): Array<{ userId, place, amountUSDC }>`.
  - Snapshot LB. Apply top-N curve. Apply distribution. Apply $1 floor — contract paid places until each gets ≥ $1.
  - Pure function; doesn't mutate.
- `POST /api/admin/settle` (gated by `ADMIN_API_SECRET`):
  - Per comp: invoke `computePayouts` → write `prize_distributions` rows with `reward_type='usdc'`, `reward_ref=<amount>`, `status='queued'`.
  - Group-stage call uses 10% of accrued pool. Final-stage call uses remaining 90%.
- Worker: `src/lib/payout-worker.ts`:
  - Read queued `usdc` rows → batch MockUSDC `transfer` to top-N wallets (admin-signed, gas sponsored) → mark `delivered`.
  - Idempotent — re-running with same rows is a no-op.
- **Migration 048.** Extend `prize_distributions.reward_type` CHECK to include `'usdc'`.
- Settlement E2E test: 3 fake users, simulated WC, verify totals from accrual = totals paid + $0 floor losses + 1% platform.

## Phase 7 — Onboarding + landing reframe (~3 days · May 24 – 26)

- Landing page: replace "fantasy points" headline with comp showcase. Show 6 active + 2 greyed. Each comp gets a one-line description and rule summary.
- Onboarding tour (post-pack-open): walk new users through (a) Vicente's lineup builder, (b) "We pre-filled your stat-comp picks — customize anytime", (c) 1-h round-lock rule.
- Help copy: per-comp scoring rules in `src/lib/help-copy.ts`, keyed by `compId`.
- Marketing copy: "TeamFooty has competitions. Vicente's Patience is the headline. 5 more side-comps reward goalscorers, assisters, creators, defenders, and busy GKs."

## Phase 8 — Push notifications + QA (~5 days · May 27 – June 8)

- Push notifications:
  - "Round X locks in 2h" / "1h" — per round, per user with toggle on.
  - "Settlement complete — you placed #N in [comp], earned $X test USDC."
- Soft-launch with 50-100 beta users (~ May 27 – 30).
- Real-fixture stress test against an early WC group-stage match (June 11 – 13).
- Bug fixes, copy fixes.

---

## Risk register

| Risk | Likelihood | Mitigation |
|---|---|---|
| Paid API missing a stat field | Medium | Phase 0 hard gate; fallback rules per missing field documented |
| Heuristic produces dumb pre-fills | Medium | Ship dumb-but-honest (highest recent stat). Iterate post-launch on user data. |
| Settlement engine bugs lose user trust | Low | E2E test with synthetic full-WC simulation before launch |
| 6-week scope blows | High | Phase 7 (landing reframe) + placeholder greying are first cuts. Phases 1-6 are non-negotiable. |
| Round-lock enforcement race condition | Low | DB-level CHECK + API-level guard with `now()` + idempotent retries |

## Punted to post-WC

- Live Lineup Fill cron (heuristic ships day 1; cron + toggle don't).
- Juninho's Gambit + Sergio's Gamble activation.
- Per-match-window submission (currently per-round/matchday).
- In-match injury subs (currently pre-match only).
- League-context expansion: Pep's Madness × 5 leagues, Carlo's Stoicism for UCL.
- Real-money KYC / ToS / age-gate hardening (only relevant when cash starts S26/27).

## Recommended cut order if scope slips

1. **Phase 7** (landing reframe + onboarding tour) — defer to post-launch hot-fix.
2. **Greying out Juninho/Sergio** — hide them entirely instead.
3. **Push notifications for round-lock approach** — start with email only.
4. **Per-comp PrizePoolWidget on team page** — keep on leaderboard only.

If still over budget: drop Luka's or Cristiano's (Verdict needs the most paid-API stats — most fragile if Phase 0 is wobbly).
