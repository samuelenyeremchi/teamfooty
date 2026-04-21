# TeamFooty — 10-Day Launch Sprint

> **Anchor date:** Friday April 17, 2026
> **Day 0 (rest + rotation):** Saturday April 18
> **Sprint Day 1:** Sunday April 19
> **Sprint Day 10:** Tuesday April 28
> **WC kickoff:** Thursday June 11 (55 days out at sprint start, 44 at sprint end)
> **Launch target:** 3+ weeks before WC kickoff — sprint-end + buffer
> **Mode:** Solo founder + Claude Code. Elon-push timeline — slippage expected, non-slip items flagged.

---

## North Star

Ship a **credible V1 for World Cup 2026** that earns the right to Season 26/27. The goal is not "perfect" — it is *hardened, honest, and retentive enough* that a fan who lands on it during the group stage chooses to come back for matchday 2.

---

## Product Thesis

Games are about fun, not commerce. The fun in TeamFooty is:

- Building a smart squad you believe in.
- Spotting undervalued players nobody else saw — rewarded by real match performance.
- Captain picks that pop off on matchday.
- Topping the leaderboard of your group chat.

Every major web3 game that died optimized for token velocity over engagement. We will not repeat that mistake. The marketplace exists because *trading adds craft*; fees exist because they *fund rewards without entry fees*. Neither is the point.

**Design and copy implications threaded through the sprint:**

- Lead with skill, not dollars. "Find the players your rivals missed." Not "Win the prize pool."
- Barter is a **first-class mechanic**, not a secondary feature. Free, social, skill-expressive. Promote it accordingly.
- Leaderboard competition — especially private-league competition — is the retention lever. Build for it.
- Where a choice is between "more economic friction" and "more fun," pick fun.

---

## Locked Decisions

| Area | Decision |
|---|---|
| Product thesis | **Fun over commerce.** Copy and design foreground the craft (squad-building, barter, leaderboard) over trading mechanics. |
| Prize pool (WC 2026) | **Non-cash** — free packs + guaranteed Elite cards. No money in, no money out. |
| Prize pool (S26/27+) | **Cash** via 50% of marketplace fee revenue, per the existing spec. |
| League modes | Two modes, chosen at league creation, **locked for the season**: **Casual** (barter only, no cash, no fees) and **Open** (cash + barter, 5% fee on cash trades). Default for new leagues = Casual. |
| League card boundedness | Cards minted inside a private league are season-bound AND league-bound. They cannot leave that league's internal marketplace. Enforced architecturally: **league cards are off-chain** (Supabase `league_cards`), **main-collection cards remain on-chain** (ERC-1155). No migration path between the two systems. |
| Private-league money | When a league opts into Open mode, cash settlements still move **on-chain** (MockUSDC on Sepolia, eventual USDC on mainnet). Card ownership flip is DB-only. Money stays verifiable; league cards stay cheap to mint. |
| Multi-competition model (S26/27+) | **Option A — unified cards, per-competition rosters.** One player = one card, one marketplace. Users enter as many competitions as they want (EPL, La Liga, Bundesliga, Serie A, Ligue 1, UCL, private leagues). Each competition has its own squad + leaderboard. A header toggle switches the app's view between competitions the user is in. Cards are eligible for a competition if the player's club participates — computed, not stored per-card. Entering more competitions naturally requires a larger collection (each competition needs its own 8-card starting squad with zero cross-league player overlap at the domestic level). |
| Chain | **Base Sepolia** through WC 2026. Mainnet decision deferred. |
| Paid services | **Suspended** this sprint — no API-Football paid tier, no designer hire, no audit spend. Free tiers only. Integrations stubbed for swap-in later. |
| ToS / Privacy Policy | **Deferred post-launch.** Focus on product. |
| Art | Self-designed silhouette + representative (non-licensed) national-team colors. Upgrade post-sprint when budget lands. |
| Match data | Keep **football-data.org free tier**. Be honest in-UI about which stats are estimated. Abstract behind interface so paid swap-in is a one-file change. |
| Legal posture | Age gate + geo warning for obvious jurisdictions (DE/UK/US). Don't break big laws. Ignore small ones for now. |

---

## Architecture: On-Chain vs Off-Chain Split

Two distinct card systems, designed to never mix:

**Main collection (on-chain, ERC-1155):**
- Every card claimed from the global free pack or bought/bartered on the open marketplace.
- Lives in the existing `TeamFootyCards` contract. Tradeable anywhere (in-app, OpenSea eventually).
- Persistent across seasons (per the top-5-leagues carry rule).
- Real ownership. Verifiable.

**League cards (off-chain, Supabase):**
- Minted freely into private leagues. No gas, no contract interaction.
- Season-bound AND league-bound: cannot leave the league they were minted into. Burned or archived at season end.
- Live in the `league_cards` table. No on-chain counterpart exists.
- In an Open-mode league, cash trades for these cards still settle **on-chain** (MockUSDC transfer) — only the card flip is DB-only. Money stays verifiable.

**Why this split:**
- League cards are ceremonial NFTs for users who won't ever sell them externally. On-chain minting would be a tax on casual play, counter to the "fun over commerce" thesis.
- Keeps the main contract immutable and shippable (no redeploy / migration).
- Legal shield stays intact: a Casual-mode league with pure barter and off-chain cards is unambiguously just a game.
- Leakage prevention is trivial — the two systems share no code path.

**What this rules out:** users *cannot* "bring" a main-collection card into a private league to use as a tradeable asset. If you want a player in your league, you mint them into the league's supply. This is deliberate. Private leagues are self-contained economies.

---

## Architecture: The Competitions Model (S26/27+)

WC 2026 runs a single implicit competition. Starting S26/27, multiple competitions run concurrently: the five domestic top leagues (EPL, La Liga, Bundesliga, Serie A, Ligue 1), UCL, and every active private league. The architecture treats them all uniformly.

**One collection, many rosters:**
- A user owns a single collection of cards (`player_cards`).
- For every competition they enter, they build an independent starting squad (`competition_squads`).
- The same card can appear in multiple squads simultaneously if the player is eligible for each competition (Man City's striker is eligible for both EPL and UCL).
- Zero friction to enter more competitions — but entering more competitions naturally demands a larger collection (EPL and La Liga share zero players, so each needs its own 8 starters).

**Eligibility is computed, not stored:**
- `isEligible(card, competition) := card.player.club ∈ competition.participating_clubs`
- No per-card per-competition row. Participating clubs are a property of the competition, updated when seasons turn over.

**One marketplace:**
- Every main-collection card trades in one unified market regardless of which competitions it's eligible for.
- Liquidity stays deep. A Ligue 1 player is tradeable whether the buyer plays Ligue 1 or UCL or neither (collector demand).
- The marketplace UI shows eligibility tags on cards ("EPL · UCL · ...") so buyers know what their purchase unlocks for them.

**The competition toggle:**
- Global header control: "Currently viewing: EPL ▾".
- Dropdown lists every competition the user has entered (domestic leagues, UCL, private leagues).
- Switching re-contextualizes `/team` (their squad for that competition), `/leaderboard` (that competition's standings), and filters `/marketplace` (highlights cards eligible for the active competition while keeping the full market visible).
- `/profile` stays universal — shows the whole collection + total points across competitions.

**Private leagues as child competitions:**
- Every private league references a parent competition (`leagues.parent_competition_id`). Scoring uses the parent's match data.
- A private EPL league with 10 friends is an EPL sub-competition — its leaderboard ranks members by their EPL points.
- Casual vs Open mode is orthogonal; applies equally to any parent competition.

**Rewards scope per competition:**
- Each public competition accumulates its own Season Pool from its own marketplace activity (to be decided — could also be one unified pool that pays out across all competitions). Deferred to S26/27 prize-pool design.
- Private leagues distribute per their own `payout_rules` set at creation.

**Sprint implication (now, not post-sprint):** Day 8 adds `competition_id TEXT NOT NULL DEFAULT 'wc2026'` to the `squads` table. WC squads become "squads in the wc2026 competition." S26/27 launch = insert new competition rows + users create new squads. Zero migration pain when we flip.

---

## Carry-Over Rule (Post-WC → S26/27)

When S26/27 opens, WC-era main-collection cards (`player_cards`) are bound to their `season_id = 'wc2026'` and do NOT compete in S26/27 scoring. The carry-over mechanic:

- **Persistent players** (on a top-5 league roster — Premier League, La Liga, Bundesliga, Serie A, Ligue 1 — AND on the WC roster): card stays tradable cross-season. The player appears in S26/27 packs with a new `season_id`, but the WC-era card is not automatically re-seasoned — it's a collectible. `players.isPersistent = true` in seed data.
- **WC-only players** (national team only, no top-5 league club): post-WC, their cards become **burn-only for same-class exchange**. Hold them as a keepsake or burn one → get a random same-rank persistent card. No cash path. `players.isPersistent = false` (or unset).

Ship order:
1. WC 2026 (now): `isPersistent` field exists on the Player type but unpopulated — every card is equally live during WC, so the flag is inert.
2. Post-WC seed refresh (S26/27 prep): re-seed players with club data; set `isPersistent` based on top-5-club membership.
3. S26/27 launch: enable the burn-only exchange path for non-persistent WC cards. Uses existing burn machinery with a new `burn_type = 'season_carryover'`.

This is a schema-now-code-later shape: migration 032 adds `season_id` to `player_cards`, the type adds the flag. Actual exchange logic is post-sprint.

---

## What We Are NOT Building This Sprint

Moved to the post-sprint queue so we stop worrying about them:

- Full private-league UX (schema primitives only this sprint)
- In-app AI onboarding agent
- Smart-contract audit (Sepolia only, so not needed yet)
- Gnosis Safe multisig on admin ownership (post-sprint, pre-mainnet)
- Full test coverage (money-path minimum only)
- On-chain prize-pool deposits (non-cash WC = DB-only accrual is fine)
- ToS / Privacy Policy / GDPR cookie banner
- AI-gen player portraits
- Designer-hired jersey templates
- Paid match-data API integration
- Mainnet deploy
- Full geo-blocking / jurisdiction compliance
- Stats history per player match-by-match

---

## Non-Slip vs Slippable

**Non-slip (must ship by Day 10, no exceptions):**
- Auth-bypass fix (`api-auth.ts` unverified prod path)
- Server-side squad validation
- Admin secret decoupled from admin private key
- Prize pool reframing copy + one-time faucet semantics
- Rate limiting on every mutating route
- Orphan cleanup on burn / sale
- Burn-phase admin trigger
- Stress test + runbook

**Slippable (nice to have, acceptable post-sprint):**
- Referral system
- Public profiles
- Composite-card bio slide
- Private-leagues schema (design matters more than code)
- Push notifications
- Onboarding coach marks
- Share-card wiring

If Day 1 or Day 2 (security) slips, *everything else slips with them*. Non-negotiable sequencing.

---

## Day 0 — Saturday April 18 (Rest + Rotation)

Goal: walk into Day 1 with a clean, secure baseline and a clear head.

**Security rotation (2–3h, do it early):**
- [ ] `git log --all --full-history -S "PRIVATE_KEY"` + same for `SUPABASE_SERVICE_ROLE_KEY`, `PRIVY_APP_SECRET`. Any hit = that secret is burned, rotate.
- [ ] Rotate `PRIVY_APP_SECRET` in Privy dashboard. Update Vercel env.
- [ ] Rotate `SUPABASE_SERVICE_ROLE_KEY` in Supabase dashboard. Update Vercel env.
- [ ] Rotate `SCORING_API_SECRET` to a fresh 32-byte hex. Update Vercel env.
- [ ] Rotate `CRON_SECRET` to a fresh 32-byte hex. Update Vercel env.
- [ ] Generate **fresh admin EOA** (MetaMask). Store the seed phrase in a password manager. Do NOT rotate contract ownership yet — we do that Day 10 after staging the script.
- [ ] Generate a new `ADMIN_API_SECRET` (32-byte hex, fully independent of the admin private key). Add to Vercel env.
- [ ] Verify `.gitignore` covers `env.local`, `.env`, `.env.*`.
- [ ] Delete any local `.env.local.bak` / copies.

**Free-tier accounts (30 min):**
- [ ] Upstash Redis free tier — grab `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`.
- [ ] Confirm Sentry free tier still active + DSN valid.
- [ ] Confirm football-data.org free tier key works (`FOOTBALL_DATA_API_KEY` already in env.local).

**Housekeeping (1h):**
- [ ] Create a `sprint/day-1` branch off `main` for Sunday's work.
- [ ] Clear laptop notifications, silence Slack / email, pre-plan meals.
- [ ] Rest. Sleep 8 hours. Day 1 is long.

---

## Day 1 — Sunday April 19 (Security Quick Wins + Copy)

Theme: harden the base and flip the narrative (non-cash prize framing).

**Security (non-slip):**
- [ ] **Auth bypass fix** — `src/lib/api-auth.ts:40–43`. In production, if Privy client is not configured, return `{ authenticated: false }` — never `"unverified"`. Add explicit `NODE_ENV` guard. (30 min)
- [ ] Remove any code paths that special-case `privyId === "unverified"` to skip ownership checks. (30 min)
- [ ] Admin gate rewrite — all `/api/admin/*` routes must check `ADMIN_API_SECRET` only. Drop any "first 10 chars of admin private key" comparison. (30 min)

**Correctness (non-slip):**
- [ ] Rename `applyCapitalMultiplier` → `applyCaptainMultiplier` in `src/lib/scoring.ts` + all refs. (5 min)
- [ ] **Server-side squad validation** in `src/app/api/squad/route.ts`: enforce exactly 1 GK / 3 DEF / 3 MID / 1 FWD, each card's position matches its slot, captain is one of the 8 starters, no duplicate card IDs. Return 400 with clear error. (1.5h)
- [ ] Matchday classification — replace `matchday <= 3` numeric check in `src/lib/scoring-pipeline.ts` with a `stage` enum (`'group' | 'ro32' | 'ro16' | 'qf' | 'sf' | 'final'`). Map from API-Football / football-data response. (1h)

**Copy + reframing (non-slip):**
- [ ] Drop **"free-to-play"** everywhere. Grep: `free.to.play`, `free-to-play`, `Free to Play`. Replace with "free during Season Zero (World Cup 2026)". (30 min)
- [ ] Landing page — rewrite prize-pool CTA. From "Win prizes" → "Compete for exclusive Elite cards + free packs". Copy update only, no new components. (1h)
- [ ] Rules page — add clear "Season Zero (WC 2026) is non-cash. Future seasons will award cash from marketplace fees." paragraph. (30 min)
- [ ] Faucet semantics — change from daily to **one-time per user, ever**. Flag on `users` table (`has_claimed_faucet BOOLEAN DEFAULT FALSE`). Update `/api/balance` + UI. (1.5h)

**UX fixes (slippable but cheap):**
- [ ] Buyer-side fee disclosure — `src/components/ui/composite-card-modal.tsx` around line 551. Show `Total: $X.XX (seller receives $Y after 5% platform fee)`. (1h)
- [ ] Unbury barter — add to primary nav (mobile bottom nav + desktop top nav). Update `how-it-works.tsx` with a 5th step: "Barter cards directly — no cash needed". (1.5h)
- [ ] Unify burn — delete `/burn` route, keep Profile Forge tab, add redirect from `/burn` → `/profile#forge`. Remove the duplicate rendering. (1h)
- [ ] Guest landing nav — lock `/marketplace` and `/leaderboard` behind sign-in interstitial. Current state is a rage-click. (1h)

**Ship:**
- [ ] Deploy. Smoke test every page signed-out + signed-in. (30 min)
- [ ] Commit message: `Day 1: security + reframing`.

**Day 1 estimate:** ~10h of work. Aggressive. Cut buyer-fee disclosure or barter promotion to Day 2 if time runs out.

---

## Day 2 — Monday April 20 (Observability + Rate Limiting + Admin Hardening)

Theme: stop flying blind.

**Rate limiting (non-slip):**
- [ ] Install `@upstash/ratelimit` + `@upstash/redis`. (15 min)
- [ ] Replace in-memory `checkRateLimit` in `src/lib/api-auth.ts` with Upstash-backed sliding-window limiter. Keyed on `userId` when authed, `ip` when not. (2h)
- [ ] Apply to every mutating route: `/api/pack`, `/api/balance`, `/api/mint`, `/api/user`, `/api/squad`, `/api/marketplace`, `/api/barter`, `/api/burn`, `/api/admin/*`. Per-route limits: `/api/pack` 1/hour, `/api/balance` 1/day, admin 30/min, others 60/min. (1.5h)
- [ ] Add rate-limit error UI — toast with "Slow down — try again in X seconds". (30 min)

**Observability (non-slip):**
- [ ] Request ID middleware — generate UUID per request, attach to log context + return as `x-request-id` response header. (1h)
- [ ] Sentry `beforeSend` PII scrubber — drop `email`, `walletAddress`, `privyId` from breadcrumbs. (45 min)
- [ ] Sentry dashboard — three tiles: pack-claim success rate, trade-settlement success rate, scoring-pipeline success rate. Alerts at <95% over 15 min. (1.5h)

**Admin hardening (non-slip):**
- [ ] New `admin_audit_log` table: `id, admin_actor, endpoint, payload_hash, ip, user_agent, result, created_at`. Migration. (30 min)
- [ ] Wrap every `/api/admin/*` handler with `logAdminAction()` helper. (1h)
- [ ] Remove `adminAddress` from `/api/admin/diagnose-transfer` response. (10 min)
- [ ] Draft (do not execute) contract-ownership rotation script: `scripts/rotate-admin.ts`. Reads new EOA from env, calls `transferOwnership` on both contracts. Dry-run mode default. Execute Day 10. (1.5h)

**Migration safety net:**
- [ ] Add startup assertion in `src/lib/supabase-server.ts` that probes for required columns (`trades.on_chain_status`, `users.has_claimed_faucet`, `admin_audit_log` table). Fail fast with clear error if missing. (1h)

**Ship:**
- [ ] Deploy. Verify Upstash limits by hammering `/api/pack` from a throwaway account. (30 min)

**Day 2 estimate:** ~10h. If slipping, push migration safety net to Day 3.

---

## Day 3 — Tuesday April 21 (State Hygiene + Prize Pool + Burn Trigger)

Theme: fix the cracks where data drifts. Build the pieces that WC-night operators need.

**Orphan cleanup (non-slip):**
- [ ] Extend `cleanup_card_refs` RPC (Supabase) — on burn, atomically: clear squad slots, cancel listings (`is_listed = false`), cancel open offers for that card, settle pending barter offers referencing that card. Single transaction. (2h)
- [ ] Extend the buy RPC (`execute_card_purchase`) — on successful transfer, auto-clear any squad slot the seller had for that card. Already partially handled, verify it's atomic. (1h)
- [ ] Regression test harness — given a card in {squad, listing, barter, open offer}, burn it, assert all references gone. Single Vitest file. (1.5h)

**Rank history (slippable):**
- [ ] Populate `rank_history` at pack mint: write `{season: 'wc2026', rank, acquired_at, source: 'pack'}`. (45 min)
- [ ] Populate `rank_history` on burn-for-reissue: source `'forge'`. (30 min)
- [ ] Surface in composite modal Details slide — collapse to "No history yet" when empty. (45 min)

**Prize pool v1 (non-slip, but non-cash flavor):**
- [ ] New `prize_distributions` table: `id, tournament_id, phase ('group' | 'final'), rank, user_id, reward_type ('pack' | 'elite_card'), reward_ref, status ('queued' | 'delivered'), awarded_at`. (30 min)
- [ ] Admin function `distributeGroupStageRewards()` — reads leaderboard at end of group stage, queues top-N packs + one guaranteed-Elite pack for top 10. (2h)
- [ ] Delivery worker — on next user load, if they have queued rewards, auto-deliver via existing pack-mint flow + notification. (1.5h)
- [ ] Documented: WC 2026 prizes = packs + Elite cards. Cash model wired but disabled for WC via feature flag `PRIZE_MODEL = 'non_cash' | 'cash'`. (30 min)

**Burn trigger (non-slip):**
- [ ] New `tournament_state` table: `id, phase, eliminated_teams JSONB, advancing_teams JSONB, updated_at`. (20 min)
- [ ] `/api/admin/set-tournament-phase` — accepts either explicit lists OR auto-computes from `match_scores` standings when phase flips from `'group'` to `'ro32'`. (2h)
- [ ] Rewrite `src/lib/burn.ts` `isBurnMechanicActive` to read `tournament_state` instead of hardcoded constants. (30 min)

**Ship:**
- [ ] Deploy. Smoke test: manual `set-tournament-phase` call on staging, verify burn unlocks. (30 min)

**Day 3 estimate:** ~11h. Aggressive. Rank history slips to Day 7 if needed.

---

## Day 4 — Wednesday April 22 (Honest Match Data + GK Stat Schema)

Theme: no paid API this sprint. Be honest. Build the abstraction so the swap is trivial later.

**Match-data abstraction (non-slip):**
- [ ] New interface `src/lib/match-data/provider.ts`: `getFixtures(tournamentId)`, `getFixturePlayerStats(fixtureId)`, `getCompletedFixtures(since)`. (1h)
- [ ] Implement `FootballDataProvider` (current free tier) against the interface. (1.5h)
- [ ] Implement `StubApiFootballProvider` — same interface, no-op/throw, ready for a 1-line swap when budget arrives. (30 min)
- [ ] Scoring pipeline reads from the provider, not from direct `football-data.ts` calls. (1h)

**Honesty in UI (non-slip):**
- [ ] Every defensive / technical stat that comes from `buildMatchStatsFromBasicData` (RNG-backed) gets tagged `source: 'estimated'` in the points breakdown. (1h)
- [ ] Scoring breakdown modal — show `Real stats` vs `Estimated stats` split. "We'll upgrade to full per-player data when our data partner comes online." (1.5h)
- [ ] Rules page — add "Data sources" section naming football-data.org + the known gaps. (30 min)

**GK vs outfield stats (non-slip):**
- [ ] Extend `Player` type: discriminated union on `position`. GK gets `{diving, handling, kicking, reflexes, speed, positioning}`. Outfield keeps `{pac, sho, pas, dri, def, phy}`. (1h)
- [ ] Migration for existing seed data — map current outfield stats onto GK schema for existing GK cards (reflexes ← pac, handling ← def, etc.). One-shot migration script. (1h)
- [ ] `PlayerCardComponent` branches on position to render the right stat grid. (1.5h)
- [ ] Composite modal Details slide — same branching. (1h)

**Roster ingestion (non-slip prep):**
- [ ] Script `scripts/sync-roster.ts` — given a JSON of FIFA-announced squads, upserts players + registers new ones on-chain in batches. Dry-run default. (2h)
- [ ] README entry for "on FIFA squad announcement day, run this". Include contingency for players cut (their existing cards stay tradable but flagged "Did Not Make Final Squad"). (30 min)

**Ship:**
- [ ] Deploy. Verify scoring breakdown renders correctly for GK and outfield. (30 min)

**Day 4 estimate:** ~12h. Heavy. Roster sync script slips to Day 8 if needed.

---

## Day 5 — Thursday April 23 (Notifications + To-Dos + Free-Tier Push)

Theme: the single highest-leverage retention feature. All free-tier.

**Web push infra (non-slip):**
- [ ] Generate VAPID keys (free). Store public in env, private in Vercel env. (15 min)
- [ ] Service worker `public/sw.js` — register, listen for push events, show notification with click-to-deep-link. (2h)
- [ ] `user_push_subscriptions` table — `user_id, endpoint, p256dh, auth, created_at, disabled_at`. RLS: user can read/write own only. (30 min)
- [ ] Subscription prompt — after first pack claim, modal "Get notified when your players score?". Toggle in settings. (2h)
- [ ] Dispatcher — extend `notifyUser()` in `src/lib/notifications.ts` to also iterate push subscriptions and send via `web-push` package (free, no external service). (1.5h)

**Notification types (non-slip):**
- [ ] `offer_received`, `offer_accepted`, `offer_countered`, `offer_expiring_soon` (1h left)
- [ ] `barter_offer_received`, `barter_counter_received`
- [ ] `match_starting` (60 min before a fixture with any user-squad player)
- [ ] `captain_scored` (immediate during/after match when scoring pipeline runs)
- [ ] `pack_available` (if we ever re-open claim)
- [ ] Each type has a deep-link. (2h total)

**Match-starting cron (non-slip):**
- [ ] Vercel cron — hourly `GET /api/cron/upcoming-matches` gated by `CRON_SECRET`. Finds fixtures in next 60 min, loads all squads containing those players, fires push. (1.5h)
- [ ] Deduplication — `notifications.external_ref = 'fixture_<id>_<user_id>'` + unique constraint. (30 min)

**In-app to-do panel (slippable):**
- [ ] `TodoBar` component on dashboard: dismissable chips for `{claim pack, build squad, set captain, 2 offers expiring, 3 unread notifications}`. Reads from user state + notifications. (2.5h)
- [ ] Dismissal persists per-user in `user_todos_dismissed` JSONB column. (45 min)

**Ship:**
- [ ] Deploy. Subscribe + self-test push from desktop Chrome + iOS Safari. (45 min)

**Day 5 estimate:** ~13h. Heaviest day. If iOS push is flaky, desktop-only is acceptable for V1.

---

## Day 6 — Friday April 24 (Onboarding + Per-Page Help + Public Profiles)

Theme: the casual fan lands, understands, stays.

**First-run walkthrough (slippable):**
- [ ] Coach marks — 4 steps on first authenticated visit: (1) claim pack, (2) build squad, (3) pick captain, (4) visit marketplace. Dismissable. (2.5h)
- [ ] `users.onboarding_completed_at` column + migration. (15 min)
- [ ] State per step persisted; user can resume if they close mid-flow. (1h)

**Per-page help (slippable):**
- [ ] Question-mark icon next to settings gear on every route. Click opens a per-page modal with a short "What is this page for?" plus 3–5 bullet hints. (2h)
- [ ] Seed copy for 8 routes: profile, team, marketplace, leaderboard, rules, forge (burn), dashboard, landing. (1.5h)
- [ ] Architecture note: the icon is a single shared component reading from a `HELP_COPY` map keyed on route. Easy to extend. (20 min)

**Public profiles (slippable):**
- [ ] Handle uniqueness — unique index on `users.display_name` (case-insensitive). Add conflict UI on first-sign-in display-name form. (1h)
- [ ] `/u/[handle]` page — read-only collection, squad preview, rank, points. Reuse `/api/collection` with a public flag. (2.5h)
- [ ] Share button on own profile: copies `/u/you` URL. (30 min)
- [ ] Noindex on default. Allow user to opt-in to indexing post-launch. (15 min)

**Share card wiring (slippable):**
- [ ] Verify `share-card.tsx` actually fires somewhere — wire to pack-opening completion + rank-achievement moments + squad-saved. (1.5h)
- [ ] Open-Graph images — `@vercel/og` server-rendered card image at `/api/og/pack?user=X&cards=...`. Renders a shareable image for Twitter/WhatsApp previews. (2h)
- [ ] Copy-to-clipboard fallback for browsers without Web Share API. (30 min)

**Ship:**
- [ ] Deploy. Create throwaway account and run through onboarding end-to-end. (45 min)

**Day 6 estimate:** ~12h. If onboarding is time-constrained, ship coach marks + help icon only; defer public profiles to Day 8.

---

## Day 7 — Saturday April 25 (Composite Card Redesign + Bio Content + Referrals)

Theme: make silhouette cards feel special. Build the growth loop.

**Composite card — bio / fun fact slide (slippable but high-impact):**
- [ ] Extend `Player` type with `bio: string | null`, `funFacts: string[]`. (15 min)
- [ ] `players_bios.json` seed file — write bios for top 50 players (Mbappé, Haaland, Bellingham, etc.). ~100 words each. Mix stats + personality + World Cup moments. Do this yourself (no designer). (3h)
- [ ] Composite modal — either a 4th slide ("Story") or merge into Details slide with a collapsible "About" section. Pick the 4th slide option (cleaner gesture). (2h)
- [ ] Show a random fun fact as a micro-banner at the top of the Story slide. (45 min)

**Attribute visualization (slippable):**
- [ ] Radar chart for the 6-stat grid — hand-rolled SVG (no new dependency). (2h)
- [ ] Branches on GK vs outfield stat labels (from Day 4). (30 min)

**Referral system (slippable):**
- [ ] `user_referrals` table — `referrer_id, referee_id, created_at, first_trade_at, reward_delivered_at, reward_ref`. (30 min)
- [ ] Privy sign-up pipeline reads `?ref=<code>` from URL, resolves to `referrer_id`, writes the row. (1.5h)
- [ ] Reward hook — on referee's first completed trade, queue a bonus pack for both referrer and referee. Both receive notification. (2h)
- [ ] Invite UI on profile — copyable link with ref code, share buttons, progress meter showing `3 of 5 friends joined → unlocks Squad Slot badge`. (2h)
- [ ] Tier rewards: 1 ref = badge, 3 refs = extra squad-slot visual, 5 refs = captain-slot unlock, 10 refs = guaranteed-Elite bonus pack. Badges-only for this sprint; actual squad-slot logic post-sprint. (1h)

**Ship:**
- [ ] Deploy. Self-test: sign up with a ref link on a throwaway account, complete a trade, verify both get a pack. (45 min)

**Day 7 estimate:** ~13h. Bio writing is the biggest variable — seed only top 20 if time is tight.

---

## Day 8 — Sunday April 26 (Private-League Primitives + Art Pass)

Theme: get the data model right so post-WC private leagues don't require a migration. Self-design the art.

**League schema (non-slip, design matters most):**

Two league modes, locked at creation. Schema must support both without migrations.

- [ ] `leagues` table — `id, name, slug, created_by, season_id, mode TEXT CHECK (mode IN ('casual', 'open')) NOT NULL, is_public, invite_code, max_members, payout_rules JSONB, created_at`. Default new leagues to `mode = 'casual'`. (30 min)
- [ ] `league_members` table — `league_id, user_id, joined_at, role ('owner' | 'member')`. (20 min)
- [ ] `league_invites` table — `id, league_id, code, created_by, used_at, used_by, expires_at`. (20 min)
- [ ] `league_cards` table — **off-chain league-bound cards.** `id, league_id, owner_id, player_id, rank, mint_number, acquired_at, is_listed BOOLEAN DEFAULT FALSE, list_price NUMERIC, source TEXT ('pack' | 'barter' | 'cash_trade')`. No on-chain counterpart — these cards exist only in Supabase. Unique index on `(league_id, player_id, mint_number)`. (45 min)
- [ ] `league_trades` table — records barters and (in Open-mode) cash trades. `id, league_id, card_id, from_user, to_user, type ('barter' | 'cash'), amount_usdc NUMERIC NULL, onchain_tx_hash TEXT NULL, settled_at`. Cash trades in Open-mode leagues reference an **on-chain MockUSDC transfer** via `onchain_tx_hash`; the card flip is DB-only. (30 min)
- [ ] RLS on all four — members can read their league's rows; only owner can modify league settings; only members can create trades / list cards. Non-members get zero visibility. (1h)
- [ ] API stubs (return `201` but UX is post-sprint):
  - `POST /api/leagues` — create with `{ name, mode, max_members }`
  - `POST /api/leagues/join` — join by invite code
  - `GET /api/leagues/:id` — read league + members + standings
  - `POST /api/leagues/:id/barter` — propose a barter within the league
  - `POST /api/leagues/:id/trade` — cash trade (Open-mode only; fails with 400 in Casual)
  (2h)
- [ ] Seed script — create one Casual and one Open league on localhost for testing. (30 min)
- [ ] Documented boundary: main-collection `player_cards` and `league_cards` share **no code path**. A user cannot "bring" a main-collection card into a league; leagues mint their own supply. Write this as a comment on both tables. (15 min)

**Season-bound cards (non-slip for future migration safety):**
- [ ] Add `season_id TEXT NOT NULL DEFAULT 'wc2026'` to `player_cards`. Backfill. (30 min)
- [ ] Add `is_persistent BOOLEAN` to `players` (top-5 leagues + WC roster = persistent). Backfill. (30 min)
- [ ] Document the carry-over rule: post-WC, non-persistent players' cards become burn-only for same-class exchange. No code yet, just a MD note. (15 min)

**Competition model bootstrap (non-slip — defensive schema for S26/27):**

Making the WC squad competition-aware now means S26/27's multi-competition launch is a data-only migration — no code change to the squad API. See the Architecture: Competitions Model section.

- [ ] Add `competition_id TEXT NOT NULL DEFAULT 'wc2026'` to `squads`. Backfill existing rows. Update PK or add unique index to `(user_id, competition_id)`. (30 min)
- [ ] Update `src/app/api/squad/route.ts` and the squad Zustand store to always include/read `competition_id`, defaulting to `'wc2026'` client-side. (1h)
- [ ] Update the scoring pipeline (`src/lib/scoring-pipeline.ts`) to scope "find the user's squad" by `competition_id = 'wc2026'` so it works unchanged once more competitions exist. (30 min)
- [ ] Seed a single `competitions` table row for `wc2026` (minimum: id, name, start_date, end_date). Don't build the full competitions table schema yet — just enough that the foreign key can point somewhere. (15 min)
- [ ] Document in SPRINT_PLAN post-sprint queue: S26/27 adds `competition_entries`, `competition_squads` (separate per-competition roster table, or union with `squads` via composite PK), and the header toggle UI. (5 min)

**Art self-pass (slippable, time-boxed):**
- [ ] Card background: national-team color gradient (flag colors, not kit colors). Store per-nation in a `NATION_COLORS` map. (2h)
- [ ] Silhouette treatment: single shared SVG silhouette with a stylized crest placeholder (geometric badge derived from flag pattern, not federation logo). (2h)
- [ ] Card front — show player number + short name prominently. If no photo, the card reads as a "kit + number" instead of "missing portrait". (1.5h)
- [ ] Rarity glow — verify it still reads against the new backgrounds (gold/purple/blue/slate). (45 min)

**Stretch — minimal league UI (slippable):**
- [ ] Create-league form on a hidden `/leagues/new` route. Not linked in nav. Proof-of-concept only. (1.5h)

**Ship:**
- [ ] Deploy. Self-review card visuals against the previous design. (30 min)

**Day 8 estimate:** ~11h. Art self-pass is the riskiest — time-box to 6h and ship whatever state it's in. Ugly-but-shipped beats pretty-but-blocked.

---

## Day 9 — Monday April 27 (Money-Path Tests + Stress Test)

Theme: earn the right to launch.

**Test setup (non-slip):**
- [ ] Install Vitest + @vitest/ui (dev deps only, no runtime cost). (15 min)
- [ ] `vitest.config.ts` with a `src/**/*.spec.ts` glob. (10 min)
- [ ] CI stub — add `npm test` to `package.json`. Plain node test runner. (10 min)

**Money-path tests (non-slip):**
- [ ] `pack-generator.spec.ts` — asserts for: 2/8/25/65 distribution over 10k packs (within tolerance), 1 GK minimum, no more than 2 from same nation, correct position counts. (2h)
- [ ] `scoring.spec.ts` — one known-case per position × event: FWD goal = 4, MID goal = 5, GK clean sheet = 4, captain 1.5×, weighted group 35 / knockout 65. Pull from the 10 known cases in prior stress tests (2022 WC reconstructions). (2.5h)
- [ ] `marketplace.spec.ts` — direct call to `execute_card_purchase` RPC via supabase-js: happy path, insufficient balance, card already sold. Integration test against a test schema. (2.5h)
- [ ] `barter-flow.spec.ts` — giver offers → receiver accepts → cards swap, ownership flipped, rows locked. (1.5h)

**Stress test (non-slip):**
- [ ] `k6` or Artillery (free, open-source). Write 3 scenarios: (1) 500 concurrent pack claims, (2) 100 concurrent buys of 10 different cards, (3) 200 concurrent offer creations. (2h)
- [ ] Run against a staging Vercel preview. Record breaking points. (1h)
- [ ] Fix the top 3 things that break — expected: admin-wallet nonce collision, Supabase connection pool exhaustion, rate-limiter false positives. (3h)

**Ship:**
- [ ] Deploy. Re-run stress test after fixes. (45 min)

**Day 9 estimate:** ~13h. If pack-generator tests pass on first run, redirect time to marketplace coverage — that's where money is actually moving.

**Day 9 actual (scope cut):** Vitest setup + `pack-generator.spec.ts` + `scoring.spec.ts` (46 assertions, all pure-function) shipped. `marketplace.spec.ts` + `barter-flow.spec.ts` deferred to post-sprint — they require a parallel test Supabase schema since the logic lives in Postgres RPCs (`execute_card_purchase`, `fill_open_offer`, `execute_barter_swap`), and standing that up is half a day on its own. Stress-test scenarios (`stress/pack-claim.js`, `stress/marketplace-buy.js`, `stress/offer-create.js`) + `STRESS_TESTING.md` committed; running them against a Vercel preview is a solo-ops step. The sprint-plan's "top 3 fixes" list (admin nonce, pool exhaustion, rate-limit FPs) is documented in `STRESS_TESTING.md` for the first real run.

**Post-sprint queue (testing):**
- `marketplace.spec.ts` — happy-path + contention + insufficient-balance against a seeded test Supabase instance.
- `barter-flow.spec.ts` — end-to-end swap, covering direct accept + counter-accept paths.
- Hook `npm test` into CI (GitHub Actions) once the integration tests exist — currently it only runs pure-function specs which we can run locally.

---

## Day 10 — Tuesday April 28 (Final Hardening + Launch Prep)

Theme: ship-ready by end of day.

**Security finale (non-slip):**
- [ ] Execute admin-key rotation script from Day 2 — transfer ownership of `TeamFootyCards` + `TeamFootyPrizePool` to the new EOA (generated Day 0). (45 min)
- [ ] Verify with `owner()` read calls on both contracts. (15 min)
- [ ] Update `ADMIN_PRIVATE_KEY` in Vercel env. Smoke-test admin functions. (30 min)
- [ ] Revoke old key (delete from 1Password, note on a separate stash in case of emergency for 30 days). (15 min)

**Age gate + geo warning (non-slip, light):**
- [ ] Sign-up flow — checkbox "I am 18 or older" + "I understand Season Zero is a free-to-play trading-card game with no cash prizes". Stored in `users.tos_accepted_at`, `users.age_confirmed_at`. (1.5h)
- [ ] Geo-IP lookup via Vercel's `x-vercel-ip-country` header — for DE, show a one-time banner "Germany: Gambling laws require age verification. TeamFooty is free-to-play and awards no cash prizes during WC 2026." No hard block. (1h)
- [ ] Same pattern for UK. For US states (GA, AZ, NY), same banner. (30 min)
- [ ] These are shipped as informational warnings only — no legal review this sprint per your call. (0 min)

**Runbook (non-slip):**
- [ ] Single `OPERATIONS_RUNBOOK.md` — 8 scenarios with 1-paragraph response each: (1) scoring pipeline fails, (2) pack-mint stuck on-chain, (3) trade settlement repeatedly reverts, (4) Supabase down, (5) Privy down, (6) admin wallet runs out of gas, (7) leaderboard goes stale, (8) offer expired but not cleaned up. Each scenario: symptoms, diagnosis command, remediation. (3h)

**Final UI sweep (slippable):**
- [ ] Landing rewrite — remove any remaining "prize", "winnings", "cash" copy. Reframe to "compete, collect, trade, own". (1h)
- [ ] Mobile pass — top 5 pages on a real iPhone: landing, profile, team, marketplace, leaderboard. Fix anything obviously broken. (2h)
- [ ] Final dead-link sweep — every link in the footer + nav + help resolves. (30 min)

**QA (non-slip):**
- [ ] End-to-end manual test: fresh Privy signup → claim pack → build squad → list a card → accept offer → barter → view public profile → receive push notification. Record any friction. (2h)
- [ ] Fix top 3 friction points. (2h)

**Launch ready:**
- [ ] Tag `v1.0.0-rc1`. Announce internally (self) the sprint is done. (15 min)
- [ ] Reflect. What slipped. What to pull in during the buffer week. (1h)

**Day 10 estimate:** ~14h. Heaviest. If mobile pass is rough, ship desktop-first and flag mobile as a buffer-week priority.

---

## Post-Sprint Queue (Buffer Week: April 29 – May 5)

Items ready to tackle if budget lands or sprint items slipped:

**Paid-service swap-ins (day-of when budget lands):**
- [ ] **API-Football / SportMonks paid tier** — drop key in Vercel env, swap `FootballDataProvider` for `ApiFootballProvider`. Expected delta: per-player defensive stats become real. UI can drop "estimated" labels.
- [ ] **Designer — silhouette in jerseys** — brief a designer on Dribbble/Behance for ~200 silhouettes at $3–5 each. Swap SVG assets into `public/players/silhouettes/`. Zero code change if the file naming convention is kept.
- [ ] **AI portrait upgrade** — Midjourney run for top-50 players. Replace silhouettes on a per-player basis. Can be gradual.

**Private leagues UX (post-sprint):**
- [ ] Create-league form: pick mode (Casual / Open), max members, invite flow.
- [ ] League dashboard: members list, sub-leaderboard, standings, recent activity.
- [ ] League card inventory view — separate from main profile collection.
- [ ] League marketplace — listings + barter UI scoped to league members only.
- [ ] Casual mode: barter-only interactions (no cash button, no list-price field).
- [ ] Open mode: both cash and barter, with on-chain MockUSDC settlement for cash trades.
- [ ] Payout rules UI (Open mode): owner can set split (50/30/20 etc.) for league-internal rewards.
- [ ] End-of-season archive: freeze league cards, export final standings.

**Multi-party barter + coincidence-of-wants (post-sprint):**
- [ ] 3-way barter (A→B→C→A) UI for the case where bilateral barter can't find matches.
- [ ] "Wants board" — users post what they're looking for; system auto-suggests matching barters.
- [ ] Mid-season faucet pack in casual leagues (one per member) — keeps people unstuck when all their cards are wrong positions.

**S26/27 multi-competition build-out (target: July–August 2026):**
- [ ] `competitions` table full schema — `id, name, type ('domestic' | 'continental' | 'world_cup' | 'private'), season_id, start_date, end_date, participating_clubs JSONB, is_public, parent_competition_id NULL`.
- [ ] `competition_entries` table — `user_id, competition_id, joined_at`. Users can enter unlimited public competitions; private leagues enforce membership separately.
- [ ] Refactor `squads` → `competition_squads` (or keep the composite-PK shape from Day 8 and add behaviour on top). A user has N squads — one per competition they've entered.
- [ ] Eligibility helper `isCardEligibleIn(card, competition)` on both server and client — computed from `player.club_id ∈ competition.participating_clubs`.
- [ ] Header competition toggle component: persistent dropdown in `Navbar`, stores active competition in Zustand + URL, re-contextualizes `/team`, `/leaderboard`, filter on `/marketplace`.
- [ ] Per-competition leaderboards — one query template, `competition_id` is the scope.
- [ ] Per-competition scoring pipelines — pick match data source per competition (EPL fixtures vs UCL fixtures vs Bundesliga), run weighted scoring per source.
- [ ] MAX_CARDS_PER_USER bump — current 30 is tight for users in 2+ domestic competitions. Scale with number of active entries, or lift the cap entirely for public competitions.
- [ ] Onboarding for new competitions — "Join EPL 2026/27?" prompt on home at season start.

**S26/27 Season Pool mechanics (locked):**

Six pools run in parallel (EPL, La Liga, Bundesliga, Serie A, Ligue 1, UCL). Trade fees route by player's "primary competition" per the attribution rules below. Platform subsidy floor for UCL = wait-and-see after one full season of fee data.

- [ ] **Fee routing table** implemented in the trade-fee RPC. Each trade computes the player's current competition status and splits the fee accordingly:

  | Player class | UCL phase | Domestic pool | UCL pool |
  |---|---|---|---|
  | Pure T5 (club not in UCL) | any | 100% | 0% |
  | UCL-only (non-T5 club) | any | 0% | 100% |
  | Dual-eligible (T5 + in UCL) | pre-UCL / post-final | 100% | 0% |
  | Dual-eligible | UCL group stage | 80% | 20% |
  | Dual-eligible | UCL knockouts (R16+) | 60% | 40% |
  | Dual-eligible, **club eliminated from UCL** | post-elimination | 100% | 0% |

- [ ] `player.ucl_status_this_season` view / computed column — enum `{not_in_ucl, group_stage, knockouts, eliminated}`. Updated by the scoring pipeline whenever UCL fixtures resolve. Consumed by the trade-fee RPC.
- [ ] `competitions.phase` column (enum: `pre-start`, `group`, `knockouts`, `complete`) — single source of truth for the UCL phase used in the fee table.
- [ ] Fee-attribution unit tests — one case per row of the table above. Regression gate for any future tweak.

**S26/27 pack mechanics (locked):**

Two paid pack events per season. Supply-capped. One purchase per user per event. Post-event buyers (new signups) can catch up by buying both on signup.

- [ ] **Pack 1 — League packs.** One per domestic league (EPL, La Liga, Bundesliga, Serie A, Ligue 1). User picks their league when buying. Composition = full roster of clubs playing in that league this season.
- [ ] **Pack 2 — UCL pack.** Ships at UCL group-stage kickoff (~weeks after pack 1). Composition = every player on every club competing in UCL this season, regardless of T5 membership. Single selection criterion: "plays UCL this season."
- [ ] Pack pricing — cheap but non-zero (~$2–5). Anti-bot by design.
- [ ] Per-pack supply cap per season. Hard number TBD based on projected signups; once sold out, only barter/trade to get more. Cards persist across seasons so supply compounds if uncapped.
- [ ] New-user catch-up: signups after pack 1 or pack 2 has shipped can buy both on signup — one league pack (their choice) + UCL pack. Limited to one-of-each ever per user.
- [ ] Pack-2 revenue direction: **100% to UCL pool** (first UCL-pool-beef mechanic; revisit if data shows UCL pool still thin after pack-2 ship).

**S26/27 burn-for-equivalent-class (locked, window-gated):**

Cards whose player is no longer in T5 or UCL (transferred out, retired, club relegated/eliminated from all supported competitions) can be burned for a random same-rank active-season player. Burn is gated to transfer-window periods to match the real-world rhythm of support-status changes and prevent mid-season speculation.

- [ ] Burn window schedule:
  - **Summer transfer window** (typically June–August in Europe): burn OPEN.
  - +1 week after summer window closes: burn still OPEN (catch-up grace).
  - From ~late August through December: burn **CLOSED**.
  - **January transfer window**: burn OPEN.
  - +1 week after January window closes: burn still OPEN.
  - From ~early February through late May: burn **CLOSED**.
  - Cycle repeats each season.
- [ ] `isBurnWindowOpen()` helper, driven by a `transfer_windows` config table (`season_id, window ('summer' | 'january'), opens_at, closes_at`). Burn UI reads from this; shows "Burn window opens on {date}" when closed.
- [ ] Burn replacement = **fully random** from active-season players of the same rank. No user pick, no reroll. Keeps the mechanic unexploitable.
- [ ] "Active-season" definition: players whose club participates in any supported competition (T5 or UCL) this season. A World-Class burn can return any active-season WC regardless of competition — the owner then uses the card wherever eligible.
- [ ] UI: burn page shows a countdown to the next open/close boundary. During open windows, show list of user's unsupported cards with "Burn for random replacement" CTA per rank.

**S26/27 cross-season card persistence:**

- [ ] Cards minted in season N carry to season N+1 with `season_id` unchanged (reflecting the season they were minted in) but `is_active_this_season` computed from the player's current club vs current season competitions.
- [ ] Pack supply caps are set per season — existing cards count against effective "total supply of this player" but don't reduce new-season pack-1/pack-2 allocations. Rare players get rarer over time because base supply doesn't churn.
- [ ] Post-season scheduled job: recompute every card's `is_supported_this_season` based on the new season's T5 + UCL club lists, notify users whose cards became unsupported so they can burn at the next open window.

**Deeper tests:**
- [ ] Increase coverage to scoring-pipeline integration test with recorded fixtures.
- [ ] Add Playwright E2E for three critical flows: pack-claim, team-save, buy-card.

**Content:**
- [ ] Bios for remaining players past top-50.
- [ ] Stats history per player (match-by-match breakdowns).
- [ ] Fun facts expansion.

**Retention loops:**
- [ ] In-app AI help agent — starts as simple FAQ bot with route-awareness.
- [ ] Weekly digest email ("here's how your squad did this week").
- [ ] Streak rewards (consecutive days logged in).

**Pre-mainnet (for Season 26/27 planning):**
- [ ] Smart-contract audit. Start conversations now; typical lead time 2–4 weeks.
- [ ] Gnosis Safe multisig on contract ownership.
- [ ] Real on-chain prize-pool deposits (per-trade or daily sweep).
- [ ] ToS + Privacy Policy + age-verification hard gate + jurisdiction-aware geo-blocking.
- [ ] KYC-light for cash withdrawals (Sumsub or Persona integration).

---

## Risks + Honest Notes

**1. 10 days is a lot.** 11h–14h/day solo. My estimate: 70% of this lands, 30% slips. That is normal and acceptable. What's NOT acceptable: security items (Day 1–2) slipping silently. If Sunday–Monday run long, push *everything* else back; do not deprioritize Days 1–2.

**2. free-tier match data is genuinely inferior.** Defensive stats are RNG. The honest-UI labeling on Day 4 is a stopgap. Users who care about scoring accuracy will notice within a week. Be ready to swap providers the moment budget lands — the provider abstraction makes it a 1-file change.

**3. Self-designed art will not be great.** Accept this. The bio slide (Day 7) is the load-bearing piece that makes cards feel owned-worthy even with plain visuals. Prioritize bio content over art polish when torn.

**4. Solo cadence is brittle.** One bad day = whole sprint slips. Build a buffer habit: if a day runs >12h, stop, sleep, and move that day's remainder to the buffer week. No heroics at 2am.

**5. FIFA roster announcement timing.** Unknown. Historically mid-May — which means data *might not be in* by sprint end. The `sync-roster.ts` script (Day 4) exists to handle same-day ingestion when announcement lands. Current player seed stays as a pre-announcement placeholder.

**6. Push notifications on iOS.** PWA push only works on iOS 16.4+ and requires the user to "Add to Home Screen" first. Desktop push is reliable; iOS is flaky. V1 targets desktop-reliable; iOS is best-effort.

**7. Non-cash framing is the legal shield.** Do not break it during the sprint. No copy anywhere that says "win cash" or "prize pool" in dollar terms. Every mention of pool rewards → "exclusive packs + guaranteed Elite cards". Holding this line is non-negotiable until Season 26/27 lawyer-reviewed launch.

---

## Pre-Sprint Checklist (Before Sunday Morning)

**Friday (today, April 17):**
- [ ] Confirm Upstash Redis free tier account ready.
- [ ] Verify football-data.org key still works.
- [ ] Decide: ship with current 158-player seed or wait for FIFA announcement? (Rec: ship with current; refresh on announcement day.)

**Saturday (Day 0, April 18):**
- [ ] Full secret rotation per Day 0 checklist above.
- [ ] New admin EOA generated + seed in password manager.
- [ ] `git log` for historical secret leaks.
- [ ] `sprint/day-1` branch created.
- [ ] 8h sleep before Day 1.

**Sunday morning (Day 1 start):**
- [ ] Coffee. Laptop on. Claude Code open. First task: auth bypass fix.

---

## Daily Cadence (Stick To This)

| Time | Activity |
|---|---|
| Start of day | Re-read the day's section in this file. Confirm non-slip items. |
| Every 2h | Commit + push to `sprint/day-N` branch. |
| End of day | Merge to `main`. Deploy. Smoke test. Update this file's checkboxes. |
| End of day (last 15 min) | Write 3 bullets in `PROGRESS.md`: what shipped, what slipped, what's first tomorrow. |

---

## Success Criteria

Sprint is a success if, by end of Day 10, a fresh user can:

1. Sign up, claim a pack, see 11 cards they understand (with stats + bio).
2. Build a squad with server-enforced validation.
3. List, buy, offer, and barter cards without hitting a trust-breaking UI bug.
4. Receive push notifications when their captain scores.
5. See a leaderboard that updates from real football-data.org match results (with estimated-stats labeled honestly).
6. Understand that Season Zero (WC 2026) is non-cash; future seasons will be cash.
7. Invite a friend via referral link and have both get a bonus pack.
8. Burn eliminated players for new cards after the group stage (admin-triggered).

If all 8 work end-to-end on a throwaway account on April 28, the sprint shipped.

---

## Appendix — Quick Links

- `CLAUDE.md` — project bible
- `PROGRESS.md` — session-by-session progress log (daily sprint updates go here)
- `SESSION_STATE.md` — handoff notes for new Claude sessions
- `TESTING.md` — manual test checklist (update as tests go from manual → automated)
- `DEPLOY.md` — deployment steps
- `OPERATIONS_RUNBOOK.md` — (to be created Day 10)






