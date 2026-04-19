# TeamFooty — Session State (for handoff to new agent)

> Created: April 11, 2026. Read this before writing any code.

## What This Project Is

**TeamFooty** — Fantasy football for the 2026 FIFA World Cup. Users claim a free pack of 11 player cards, build squads of 8 starters in a **1-3-3-1 formation**, earn fantasy points from real match performance, and trade/barter cards on a marketplace. Cards are ERC-1155 on Base L2 (Sepolia for WC 2026), UX hides all crypto (Privy embedded wallets, gas sponsored).

**WC 2026 = "Season Zero" (non-cash).** Rewards are exclusive packs + guaranteed Elite cards. The Season Pool ($ visible in-app, 50% of marketplace fees) accumulates during WC as a **transparent preview** of the S26/27 mechanic — it pays out cards only for WC, cash starting S26/27.

**Product thesis:** fun over commerce. Squad-building, barter craft, leaderboard competition. Private leagues support two modes: **Casual** (barter only, free) and **Open** (cash + barter, 5% fee on cash). League cards are off-chain (Supabase), main-collection cards stay on-chain. See `SPRINT_PLAN.md` for the architecture split.

**Launch target:** Mid-May 2026 (kickoff June 11, 2026)

## Tech Stack

- **Next.js 16** (App Router, TypeScript) — `npm run dev`
- **Tailwind CSS v4** — CSS-based config (`@theme inline` in `globals.css`), no `tailwind.config.js`
- **Zustand** — client state, persisted to localStorage via `persist` middleware
- **Supabase** — Postgres DB (`https://pvrwgjrihzyxumbgzite.supabase.co`), RLS enabled, realtime subscriptions
- **Privy** — Auth (`NEXT_PUBLIC_PRIVY_APP_ID=cmnibuu2w009s0cl2v2vyxs1u`), embedded wallets, email/Google/Apple login
- **Base Sepolia** (chain ID 84532) — contracts deployed here for now
- **Framer Motion** — Pack opening animation
- **Reservoir SDK** — Marketplace (wired but needs API key for production)

## Repository & Branch

- Repo: `wizardroyal/teamfooty`
- Working branch: `claude/teamfooty-fantasy-football-wfkQF`
- **Always push to this branch**

## What's Been Built (Complete)

### Infrastructure
- Privy auth → Supabase user sync (`src/lib/auth-sync.ts`, `src/lib/auth.ts`)
- Zustand store with all app state (`src/lib/store.ts`)
- `useAuthFetch` hook — attaches Privy JWT to all API calls (`src/lib/auth-fetch.ts`)
- `verifyAuth()` — server-side auth check for all protected API routes (`src/lib/api-auth.ts`)
- `supabase-server.ts` — service-role Supabase client for server actions
- All API routes: `/api/user`, `/api/pack`, `/api/squad`, `/api/marketplace`, `/api/balance`, `/api/barter`, `/api/burn`, `/api/notifications`, `/api/scoring`, `/api/price-history`, `/api/mint`, `/api/collection`, `/api/debug`
- Supabase migrations 001–012 (needs manual run in Supabase SQL Editor if schema is stale)

### Frontend Pages (`src/app/(app)/`)
- `/profile` — card collection view, pack claiming + opening animation (PackOpening component overlay), rarity breakdown, squad stats, action buttons. **Pack page is collapsed here** — `/pack` redirects to `/profile`
- `/team` — Visual 1-3-3-1 pitch formation, slot assignment, captain pick (1.5x), bench, save squad with auth
- `/marketplace` — Search/filter/sort cards, buy/sell/offer/barter, URL filter persistence via `useSearchParams`
- `/leaderboard` — Live Supabase rankings with realtime subscription
- `/burn` — Burn eliminated team cards → get knockout team card (post-group-stage mechanic)
- `/rules` — Game rules and scoring breakdown page

### Key Components
- `src/components/ui/player-card.tsx` — FIFA-style card with rarity glow, captain badge, stats
- `src/components/ui/navbar.tsx` — Desktop top nav + mobile bottom nav
  - **Mobile nav order:** Home → Team → Market → Ranks → Profile (Profile is LAST — intentional)
- `src/components/ui/button.tsx` — Button variants: primary/secondary/outline/ghost
- `src/components/pack/pack-opening.tsx` — 3-phase animation: sealed → shake → card-by-card reveal (600ms delay, 900ms for rare)
- `src/components/team/team-builder.tsx` — Formation pitch UI
- `src/components/marketplace/marketplace.tsx` — Full marketplace with Suspense wrapper
- `src/components/dashboard/dashboard.tsx` — Dashboard for logged-in users

### Smart Contracts (Base Sepolia)
- `TeamFootyCards`: `0xD37B7BbB31C5A9DC53fdd0e2FaD57C8276eB8746` — ERC-1155 player cards
- `TeamFootyPrizePool`: `0xE89c36da373aA52f185158036A0c8A69dd2aEa3e` — Fee accumulation + payouts
- 80 players registered on-chain
- ABIs and chain config: `src/lib/contracts.ts`

### Game Logic
- Pack generation: `src/lib/pack-generator.ts` — positional guarantees, rarity curves
- Scoring engine: `src/lib/scoring.ts` — position-specific scoring
- Scoring pipeline: `src/lib/scoring-pipeline.ts` — API-Football → scoring → Supabase
- Burn mechanic: `src/lib/burn.ts` — `isEliminatedPlayer`, `generateBurnRewardCards`
- Reservoir: `src/lib/reservoir.ts` — marketplace queries
- Minting: `src/lib/minting.ts` — on-chain pack mint flow

## Data Model

### Player Card Ranks (NOT "rarity" — the terminology is "rank")
- `world-class` (2% pull rate) — yellow gold glow
- `elite` (8%) — purple glow
- `first-team` (25%) — blue glow
- `squad-player` (65%) — slate glow

### Squad Formation: 1-3-3-1
- Slots: `gk`, `def1`, `def2`, `def3`, `mid1`, `mid2`, `mid3`, `fwd1`
- Extra slots for flexible formations (unused in default): `def4`, `mid4`, `fwd2`, `fwd3`
- Bench: 3 slots (`bench[0]`, `bench[1]`, `bench[2]`)
- Captain earns 1.5x points

### Zustand Store Shape (`src/lib/store.ts`)
```ts
{
  userId: string | null,       // Supabase UUID
  privyId: string | null,
  displayName: string | null,
  isAuthenticated: boolean,
  hasClaimed: boolean,
  userPoints: { total, group, knockout, weighted },
  cards: PlayerCard[],
  squad: {
    formationId: string,
    gk/def1-4/mid1-4/fwd1-3: string | null,  // card IDs
    bench: (string | null)[],
    captainCardId: string | null
  },
  currentPack: Pack | null,
  packOpened: boolean,
}
```

## Key Design Decisions

1. `/pack` route redirects to `/profile` — pack claiming and opening happens on profile page
2. Auth token attached to all squad/pack API calls via `useAuthFetch` hook (not plain `fetch`)
3. `saveSquad()` in the Zustand store still uses plain fetch (no auth) — **do not call it from UI** — team page calls `authFetch("/api/squad", ...)` directly
4. Mobile nav has 5 items: Home, Team, Market, Ranks, Profile — Profile is intentionally last
5. Marketplace uses `useSearchParams` and must be wrapped in `<Suspense>` in its page component
6. Demo mode: app works without Privy/Supabase keys (falls back to localStorage-only)

## Supabase Schema (Migrations 001-012)

Key tables:
- `users` — id, privy_id, display_name, wallet_address, pack_claimed_at, total_points, group_points, knockout_points, weighted_points
- `player_cards` — id, player_id, mint_number (UNIQUE with player_id), owner_id, is_listed, list_price, acquired_at
- `squads` — user_id (PK), formation_id, gk..fwd3 (card IDs), bench (jsonb), captain_card_id
- `marketplace_offers` — buyer_id, card_id, offer_price, expires_at (filter with `.gt("expires_at", now)`)
- `open_offers` — open monetary offers for any card of a player
- `barter_threads` — barter negotiation state
- `notifications` — user_id, type, title, message, read
- `balance_transactions` — userId, amount, type, description
- `prize_pool` — singleton row tracking pool balance (auto-updated via trigger on trades)

Migration 012 (integrity): UNIQUE on `(player_id, mint_number)`, composite indexes for performance. **Needs manual run if schema is fresh.**

## Current State After Last Session

### Last commit: `4c0a6f7`
> "UI polish: move Profile tab to last in navbar, clean up save toast"

### Completed in most recent sessions:
1. ✅ Marketplace offer expiration filtering (`.gt("expires_at", ...)`)
2. ✅ Squad API ownership validation (403 if cards don't belong to user)
3. ✅ Captain tooltip ("C (1.5x)", `title` attribute)
4. ✅ Marketplace URL filter persistence (`useSearchParams` + `router.replace`)
5. ✅ Marketplace empty states with CTAs
6. ✅ Slower pack reveal animation (600ms / 900ms rare)
7. ✅ `/pack` page redirects to `/profile`; pack opening animation integrated into profile page
8. ✅ Profile mobile layout: compact header, responsive grid, short rarity badges (WC/FT/SP)
9. ✅ Team save: full-page "Squad Saved!" replaced with minimal floating toast
10. ✅ Team save auth: now uses `useAuthFetch` — squad saves work correctly
11. ✅ Navbar: Profile moved to last position (Home, Team, Market, Ranks, **Profile**)
12. ✅ Save toast redesigned: minimal `bg-card` with SVG icons, subtle colored borders/text

### What's NOT done (future work):
- Smart contract mainnet deploy (currently Base Sepolia only)
- Real API-Football key wired for live scoring during tournament
- Gas sponsoring tested end-to-end
- Reservoir API key for real marketplace listings
- Beta testing / QA pass
- Final player database with confirmed 2026 World Cup squads (FIFA deadline May 25)
- Social share card polish
- Prize pool distribution function testing

## File Index (Key Files)

```
src/
├── app/
│   ├── page.tsx                          # Landing (guests) / Dashboard (logged in)
│   ├── globals.css                       # Tailwind v4 theme, animations
│   └── (app)/
│       ├── layout.tsx                    # App layout with Navbar
│       ├── pack/page.tsx                 # redirect("/profile")
│       ├── profile/page.tsx              # Collection, pack claim, card reveal
│       ├── team/page.tsx                 # Team builder + auth squad save
│       ├── marketplace/page.tsx          # Marketplace (wrapped in Suspense)
│       ├── leaderboard/page.tsx          # Leaderboard
│       ├── burn/page.tsx                 # Burn mechanic
│       └── rules/page.tsx               # Rules page
├── components/
│   ├── ui/
│   │   ├── player-card.tsx              # FIFA-style card
│   │   ├── navbar.tsx                   # Nav (mobile order: Home,Team,Market,Ranks,Profile)
│   │   ├── button.tsx                   # Button variants
│   │   ├── share-card.tsx               # Social share
│   │   └── error-boundary.tsx           # Error boundary
│   ├── dashboard/dashboard.tsx          # Dashboard for auth users
│   ├── pack/pack-opening.tsx            # Animated pack reveal
│   ├── team/team-builder.tsx            # Formation pitch UI
│   ├── marketplace/marketplace.tsx      # Marketplace component
│   └── leaderboard/leaderboard.tsx      # Leaderboard component
├── lib/
│   ├── store.ts                         # Zustand store
│   ├── auth.ts                          # useAuth hook (wraps Privy)
│   ├── auth-fetch.ts                    # useAuthFetch — attaches Bearer token
│   ├── auth-sync.ts                     # Privy → Supabase user sync
│   ├── api-auth.ts                      # verifyAuth() for API routes
│   ├── supabase.ts                      # Supabase client (anon)
│   ├── supabase-server.ts               # Supabase client (service role)
│   ├── pack-generator.ts                # Pack generation algorithm
│   ├── scoring.ts                       # Scoring engine
│   ├── scoring-pipeline.ts              # API-Football → scoring → DB
│   ├── contracts.ts                     # Contract ABIs + addresses
│   ├── minting.ts                       # On-chain minting helpers
│   ├── reservoir.ts                     # Reservoir SDK marketplace
│   ├── burn.ts                          # Burn mechanic logic
│   ├── env.ts                           # Env validation + demo mode guard
│   └── use-prize-pool.ts                # On-chain prize pool hook
├── data/players.ts                      # 158+ player seed data
└── types/index.ts                       # All TS types
```

## Common Pitfalls for New Agent

1. **Don't use plain `fetch()` for protected API routes** — always use `useAuthFetch()` or include `Authorization: Bearer <token>`
2. **Don't call `store.saveSquad()`** — it doesn't attach auth headers. Team page calls `authFetch("/api/squad", ...)` directly
3. **Marketplace page needs `<Suspense>` wrapper** — `useSearchParams` requires it in Next.js App Router
4. **Tailwind v4** — no `tailwind.config.js`. All theme variables in `globals.css` under `@theme inline`. Custom colors like `bg-card`, `text-muted`, `border-card-border` come from there
5. **Read `node_modules/next/dist/docs/`** before writing Next.js-specific code — Next.js 16 has breaking changes
6. **Player "rank" not "rarity"** — the terminology in this codebase uses `rank` (world-class/elite/first-team/squad-player)
7. **Pack page redirects to profile** — any links to `/pack` should go to `/profile` instead
8. **Supabase migration 012** may need manual run if setting up fresh schema
