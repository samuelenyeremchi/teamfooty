# TeamFooty · Roadmap

Future and shelved work, sequenced by phase. Replaces the prior
card-surface-only roadmap; broader scope (leagues UX, multi-competition,
mainnet, etc.) now lives here too so there's one source of truth.

Phases:

1. **Straight away** — pre-launch operational must-do's. Owned by ops,
   not on the v0 product critical path.
2. **Ahead of v0** — between now and WC kickoff (June 11, 2026). Things
   that ship for the launch experience.
3. **Ahead of v1** — between WC final (July 19) and S26/27 launch
   (~late summer 2026). Architecture and policy lift for the cash season.
4. **Later** — post-S26/27. Retention, polish, second-order features.

> Today: 2026-04-28 · WC launch target: mid-May · WC kickoff: June 11
> · WC final: July 19 · S26/27 target: late summer 2026.

Related files:
`src/components/ui/composite-card-modal.tsx`,
`src/components/ui/player-card.tsx`,
`src/data/player-meta.ts`,
`src/data/player-bios.ts`,
`src/lib/match-data/`,
`supabase/migrations/`.

---

## 1. Straight away (this week)

Pre-launch operational must-do's. If any of these slip, launch slips.

### Security finale (Day 10 leftovers)

- Execute admin-key rotation: transfer ownership of `TeamFootyCards`
  + `TeamFootyPrizePool` to the new EOA generated Day 0
- Verify with `owner()` reads on both contracts
- Update `ADMIN_PRIVATE_KEY` in Vercel env, smoke-test admin functions
- Revoke old key from 1Password (30-day emergency stash)

### Live data + on-chain wiring

- Real **API-Football / football-data.org** key wired and verified
  end-to-end against a live fixture (provider abstraction at
  `src/lib/match-data/` is already shipped — just needs the env var
  and a test-fixture scoring pass)
- **Gas sponsoring** (Base Paymaster) tested end-to-end across
  pack-mint and trade settlement
- **Reservoir API key** for real marketplace listings (or commit to
  demo listings only for v0)
- **Prize-pool distribution function** tested against a fake
  season-end snapshot

### Stress-test fix-order (per `STRESS_TESTING.md`)

- Run all 3 k6 scenarios against a Vercel preview
- Fix admin-wallet nonce collisions (serial mint queue / per-request
  nonce increment)
- Fix Supabase connection-pool exhaustion (tune pool or
  retry-with-backoff on service client)
- Fix rate-limiter false positives (userId bucketing)

### Pre-launch QA

- Final player database with **confirmed FIFA squads** (deadline
  May 25 — hot-swap via `scripts/sync-roster.ts`)
- End-to-end manual test on throwaway: signup → claim → squad → list
  → offer → barter → public profile → push notification
- Mobile responsiveness pass on real iPhone (top 5 pages)
- Final dead-link sweep + landing copy sweep ("compete, collect, trade,
  own" — no "win cash")
- 50–100 user beta test pass

### Roster ingestion infra

- `scripts/sync-roster.ts` smoke-tested with last year's squad JSON
  (so the FIFA-day playbook isn't a first run)
- README entry for "on FIFA squad announcement day, run this" +
  cut-player flagging contingency

---

## 2. Ahead of v0 (now → June 11)

Composite-card UI and feel polish. Many of these are "data wire" rather
than "build from scratch" — the slides exist, but values are seeded.

### Card-as-ledger — schema + data wire

The Stats slide already renders `Captained × N · MOTM × N · Best round`
in a "This card" block. Values come from `getCardStamps()` (deterministic
hash off `card.id`). Only the data layer is missing.

- New migration: `player_cards.captained_count`,
  `captain_bonus_points`, `motm_count`, `best_round_points`,
  `best_round_opponent`
- `scoring-pipeline.ts` increments these per matchday pass
- Replace `getCardStamps()` seeded values in
  `composite-card-modal.tsx` with real columns
- `KNOCKOUTS` badge on the card-instance once the player's team
  qualifies (and the card was held through qualification)
- Reset semantics for S26/27 rollover documented (not enforced yet)

### Match-log slide — replace seeded data with real

`getMatchLog()` is hash-seeded; `match_scores` rows already exist.

- Query joins user-card holdings ↔ `match_scores` ↔ fixtures
- Per-match table renders real G/A/Rtg/Pts
- Pre-tournament: render a "No matches yet" state instead of fake
  events

### Bring back the Story slide — bio for every card (UPDATED scope)

Slot is empty in the modal; data is partial (30 World Class entries
in `player-bios.ts`).

- Extend `PLAYER_BIOS` from 30 → all 169 players. AI-drafted with a
  curation pass on top 50, lighter on the long tail.
- Drop `funFacts` as a separate field — fold the strongest fact into
  the bio's closing sentence.
- Restore the Story content block to the FaceSlide **OR** add a 5th
  Story slide. Pick one based on whether bio + meta strip can
  co-exist on the Face slide without crowding.
- Card-back press-and-hold flip — natural alternative home; matches
  the physical TCG pattern. Pick one of {extra slide, card back} not
  both.

### Per-card narrative additions

- **Acquisition price** column on `player_cards` + unrealized P&L
  line on Market slide (`Bought $82 · floor $127 · +$45 (+55%)`).
  Pack-sourced cards show `Pack-sourced · floor $127`.
- **Pack-provenance chip** (`OPENED PACK #37`) for the first ~100
  packs platform-wide. Cosmetic early-adopter flex.
- **Captain-slot projection** on Stats slide
  (`IF CAPTAINED LAST ROUND: +18 PTS (×1.5)`)

### Card visual / material polish

- **Series branding** — replace the bare "World Cup 2026" cert strip
  with `TEAMFOOTY · SERIES 1 · WC26`. Sets up "SERIES 2 · EURO 28"
  continuation. One-line edit in `composite-card-modal.tsx`.
- **Slab cert label** — promote the existing rank-tinted shadow on
  slide 0 to a full slab frame trial ("TEAMFOOTY CERTIFIED" header
  + cert number). Trial subtle first.
- **Mouse-tilt + gyroscope foil parallax** — additive over the
  existing foil overlays in `player-card.tsx`. Desktop `mousemove`
  for transform3d rotation, iOS `DeviceOrientationEvent` permission
  prompt, `prefers-reduced-motion` guard. World Class shimmers most,
  Squad barely.

### UX gaps from sprint slippables

- **HelpButton** on the two missing routes (burn, landing). Six of
  eight already shipped (dashboard, team, marketplace, profile,
  rules, leaderboard).
- **TodoBar** dashboard component — dismissable chips for
  `{claim pack, build squad, set captain, offers expiring,
  unread notifications}`. Persists dismissals to a new
  `users.todos_dismissed` JSONB column.
- **Radar chart** option for the 6-stat grid in Stats slide
  (hand-rolled SVG, no new dependency, branches GK vs outfield)

### Match-day ops

- Burn-phase admin trigger rehearsal on staging — table + API +
  mechanic exist; rehearse the group → ro32 flip end-to-end
- iOS PWA "Add to Home Screen" polish for push notifications —
  desktop confirmed reliable, iOS is best-effort (PWA push only on
  iOS 16.4+)

---

## 3. Ahead of v1 (July 19 → S26/27 launch)

Architecture and policy lift for the cash season. Audit + legal lead
times mean some of these need to start while WC is still running.

### Multi-competition model (schema + helper landed, UI is the gap)

Bootstrap pieces shipped — the schema, types, and pure-function
eligibility helper are done. Remaining work is UI + per-competition
scoring scoping, none of which is needed until S26/27 actually has a
second competition to switch to.

**Done (schema + lib):**
- ~~`competitions` schema with `participating_clubs JSONB`,
  `parent_competition_id`, `phase` enum
  (`pre-start | group | knockouts | complete`)~~ — migrations 027 + 041
- ~~`competition_entries` table — users × competitions, backfilled
  with one wc2026 row per existing user~~ — migration 041
- ~~`isCardEligibleIn(player, competition)` helper (pure function,
  server + client) + Vitest spec~~ — `src/lib/competitions.ts`
- ~~`Player.clubId` optional field for S26/27 domestic eligibility~~ —
  unset during WC, populated at S26/27 seed refresh

**Remaining (S26/27 launch lift):**
- **Header competition toggle** in `Navbar` — re-contextualizes
  `/team`, `/leaderboard`, `/marketplace`. Persisted to Zustand + URL.
- Per-competition scoring pipelines (EPL / UCL / Bundesliga / Serie A
  / Ligue 1 sources)
- Per-competition leaderboards — one query template, scoped by
  `competition_id`
- "Join EPL 2026/27?" onboarding prompt at season start
- `MAX_CARDS_PER_USER` bump or remove cap — current 30 is tight for
  users in 2+ competitions

### S26/27 Season Pools (six parallel pools)

- Pools: EPL, La Liga, Bundesliga, Serie A, Ligue 1, UCL
- Fee routing table in trade-fee RPC (T5 / UCL-only / dual-eligible
  × phase)
- `player.ucl_status_this_season` view/computed column
  (`{not_in_ucl, group_stage, knockouts, eliminated}`)
- Fee-attribution unit tests (regression gate per row of the table)

### S26/27 pack mechanics

- **Pack 1 — League packs**: one per domestic league, user picks at
  purchase, composition = full league roster
- **Pack 2 — UCL pack**: ships at UCL group-stage kickoff,
  composition = every player on every UCL club this season
- Pricing $2–5 (anti-bot)
- Per-pack supply caps (hard number TBD)
- New-user catch-up: post-event signups can buy both
- Pack-2 revenue → 100% UCL pool

### S26/27 burn-for-equivalent-class (window-gated)

- `transfer_windows` config table (`season_id, window, opens_at,
  closes_at`)
- `isBurnWindowOpen()` helper consumed by burn UI
- Windows: summer + January transfer windows + 1-week grace each;
  closed otherwise
- Fully random same-rank replacement — no user pick, no reroll
- "Active-season" definition: clubs in any supported competition
- UI countdown to next open/close boundary

### Cross-season card persistence

- `is_active_this_season` computed from current club vs current
  competitions (not stored)
- Per-season pack supply cap logic (existing cards count toward
  total supply but don't reduce new-season allocations)
- Post-season recomputation job + notifications for newly-unsupported
  cards

### Carry-over rule (WC → S26/27) — schema landed, code TBD

- Post-WC seed refresh: populate `isPersistent` from top-5-club
  membership
- WC-only player cards become burn-only same-class exchange
  (`burn_type='season_carryover'`; slot exists in enum once added)
- Persistent player cards remain tradable cross-season as
  collectibles

### Private leagues — UX (full backend already exists)

This is the biggest "schema in, UI out" gap. Every API route already
returns 200; nothing renders.

- Create-league form (Casual / Open mode lock, max members, invite
  flow)
- League dashboard (members, sub-leaderboard, standings, recent
  activity)
- League card inventory view (separate from main collection)
- League marketplace scoped to members only
- Casual mode: barter-only UI (no list-price, no cash button)
- Open mode: cash + barter w/ MockUSDC settlement; on-chain tx hash
  captured, card flip DB-only
- Payout rules UI (Open mode 50/30/20 etc.)
- End-of-season league archive — freeze cards, export final standings

### Pre-mainnet hardening

- **Smart-contract audit** — start NOW (2–4 week lead time)
- Gnosis Safe multisig on contract ownership
- Real on-chain prize-pool deposits (per-trade or daily sweep,
  replacing DB-only accrual)
- Mainnet deploy of `TeamFootyCards` + `TeamFootyPrizePool` (Base,
  not Sepolia)

### Legal + compliance

- Full ToS + Privacy Policy
- Hard age-verification gate (replacing the WC-era informational
  banner)
- Jurisdiction-aware geo-blocking
- KYC-light for cash withdrawals (Sumsub or Persona)
- GDPR cookie banner

### Paid services swap-in

- **API-Football paid tier** — provider abstraction is shipped;
  flipping the env var + dropping "estimated" labels is the work
- Designer-commissioned silhouettes in jerseys (~200 at $3–5 each,
  naming convention preserved)
- AI portrait upgrade (Midjourney top-50, then gradual)

---

## 4. Later (post-S26/27)

### Retention loops

- In-app AI help agent (route-aware FAQ bot, escalates to human)
- Weekly digest email ("here's how your squad did this week")
- Streak rewards (consecutive days logged in)

### Multi-party barter

- 3-way barter (A → B → C → A) when bilateral barter can't find
  matches
- "Wants board" — users post wishlists, system suggests barters
- Mid-season faucet pack in casual leagues (one per member,
  anti-stuck)

### Content depth

- Stats history per player match-by-match (per-fixture breakdown
  view on profile, beyond the modal log)
- Bio quality pass on the long tail (catch-up where AI drafts need
  editorial polish)

### Operational hardening

- Backup DB strategy (currently no fallback if Supabase is down)
- Permanent serial queue in front of `getAdminWalletClient()`
  (replaces stress-test patches)
- Status-page automation (banner injection during incidents)

### Deeper testing

- Playwright E2E (pack-claim, team-save, buy-card)
- Scoring-pipeline integration test with recorded fixtures
- Full coverage on private-league flows once UI ships

### Pack mechanic experimentation

- Bundle deals across League + UCL packs
- Limited-time event packs (international breaks, Cup finals)

### Card visual second wave

- Iconic on-face stamp strip for prestigious thresholds (best round
  > 40, MOTM ≥ 3) — editorial only, don't clutter
- Foil parallax tuned per rank from analytics

---

## Removed / out of scope

- ~~First-ten badge (`FIRST TEN` accent chip for `mintNumber ≤ 10`)~~
- ~~Bio scoped to "top 30 World Class"~~ — superseded; new scope is
  every card

---

## Moved out of parked → in flight

_Track what graduates from this doc so we can kill it eventually._

- ~~RANK # on slide 1~~ — shipped
- ~~Slab-frame bleed / xl card variant~~ — shipped
- ~~Weight formula class multiplier~~ — shipped
- ~~Slide-label text removal~~ — shipped
- ~~In-modal barter builder with weight guide~~ — shipped
