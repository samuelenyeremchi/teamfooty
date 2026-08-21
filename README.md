# TeamFooty

Year-round fantasy football with tradeable player cards on Robinhood Chain.

Buy a Starter Pack, build a squad, and compete across six parallel
competitions that score the same matchdays through different lenses.
Marketplace fees fund per-competition rewards pools that pay out in
USDG at season-end.

**Currently being rebuilt for the 2026/27 club season.** The original
build targeted the 2026 World Cup and stalled a few weeks before
kickoff. See **`docs/REBUILD_S2627.md`** for what is changing and why,
and **`docs/DECISION_LOG.md`** for calls made during the rebuild that
are worth a second opinion.

## Stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | Next.js 16 (App Router, TS) | Turbopack dev, Server Components where possible |
| Styling | Tailwind v4 | CSS-based config in `globals.css`, no `tailwind.config.js` |
| Auth + wallets | Privy | Embedded wallets, or connect your own |
| Blockchain | Robinhood Chain (Arbitrum Orbit L2) | ERC-1155 cards, viem for client calls |
| Settlement | USDG | Paxos-issued, natively on Robinhood Chain |
| Gas | Sponsored (ERC-4337 / EIP-7702) | Users hold USDG only |
| DB | Supabase (Postgres) | RPC transactions for marketplace + scoring |
| Cache + rate limits | Upstash Redis | |
| Sports data | API-Football | Squads, fixtures, per-player match stats |
| Hosting | Vercel | |
| Errors | Sentry | |

## Competitions

Two lineup comps and four stat comps, all scoring the same real
matches:

| Comp | Format | Scope |
|---|---|---|
| **Pep's Madness** | 8 starters + 3 bench, captain ×1.5 | Top 5 European leagues, unified |
| **Carlo's Stoicism** | Same lineup format | UEFA Champions League |
| **Cristiano's Verdict** | Pick 3 | Goals |
| **Lionel's Needle** | Pick 3 | Assists |
| **Ngolo's Shield** | Pick 3 | Tackles / interceptions / blocks |
| **Thibaut's Wall** | Pick 2, GK-only | Saves / pen saves / clean sheets |

One collection plays all six — a card in your Pep's XI still counts in
Cristiano's, and in Carlo's if their club is in Europe.

## Economy

- **Packs** — Starter (11 cards, 5 USDG, once), UCL Pack (11 UCL-club
  cards, 5 USDG, once), Transfer Booster (4 cards, 3 USDG, Thursdays,
  supply-capped). Nothing is free.
- **Card supply is hard-capped per player**: 20 World Class / 80 Elite
  / 250 First Team / 650 Squad. Caps are permanent once a player is
  registered on-chain.
- **Marketplace fee** — 10% per cash trade, paid by the seller. 90%
  funds the rewards pools, 10% is operator revenue.
- **Points** are a separate loyalty ledger — award-only, never spent or
  converted, and deliberately not the same thing as competition scores.

Run `npm run model:economy` to see supply, pool-size and revenue
projections against the current constants.

## Project layout

```
src/
├── app/                            # Next.js App Router
│   ├── page.tsx                    # Landing page
│   ├── (app)/                      # Authenticated routes share a navbar/sidebar
│   │   ├── pack/                   # Pack claiming + opening
│   │   ├── team/                   # 1-3-3-1 builder + captain pick
│   │   ├── marketplace/            # Browse / sell / barter / offers
│   │   ├── leaderboard/            # Per-comp rankings
│   │   └── profile/                # Cards + earnings + forge
│   ├── players/[playerId]/         # Curated per-player profile page
│   └── api/                        # Route handlers — admin, marketplace, scoring, push
├── components/
│   ├── ui/                         # Primitives (button, modal, sheet, player-card, …)
│   ├── dashboard/ marketplace/ team/ pack/ leaderboard/ profile/  # Feature areas
│   ├── landing/                    # Marketing surfaces
│   ├── notifications/ onboarding/  # Cross-cutting flows
│   └── providers/                  # Theme + auth-sync providers
├── lib/                            # Server + isomorphic helpers
│   ├── scoring.ts + scoring/       # Per-comp scorers (lineup, Cristiano's, Lionel's, …)
│   ├── chain.ts contracts.ts       # viem wrappers
│   ├── marketplace.ts              # Client-side marketplace API wrapper
│   ├── api-auth.ts admin-auth.ts   # JWT verify + admin secret check + audit log
│   ├── rate-limit.ts               # Upstash-backed rate limit presets
│   └── …                           # See file headers — every file documents its purpose
├── data/                           # Player seed (curated + scraped)
└── types/                          # Cross-module types

contracts/                          # Solidity (TeamFootyCards, RewardsPool, MockUSDC)
scripts/                            # One-off jobs (deploy, scrape, sync)
supabase/migrations/                # Postgres schema
docs/                               # Design specs, roadmap, runbooks
```

## Game rules quick reference

- Starter Pack: 11 cards, 5 USDG, one per account
- Max 30 cards per user (anti-hoard cap)
- Lineup comps: 8 starters + 3 bench. Only starters earn points.
- Captain pick: 1.5× points (lineup comps only)
- Marketplace fee: 10% per cash trade → 9% rewards pools + 1% operator
- Six comps run in parallel; each scores the same matches through a different lens
- Stage weighting is per-competition: flat for league comps, 40/60
  league-phase/knockout for Carlo's

The full scoring formulas live in `src/lib/scoring/*.ts` — one file per comp, with the file header explaining what that comp rewards.

## Running locally

Prerequisites:

- Node 20+
- A Supabase project (free tier works)
- A Privy app id (free tier works)

```bash
cp .env.local.example .env.local
# Fill in Supabase + Privy keys (the file is heavily commented;
# every var either points to a free dashboard or has a sane default)

npm install
npm run dev
```

Open http://localhost:3000.

The app boots in **demo mode** if Supabase isn't configured — you can navigate the UI but no data persists. This is intentional: it lets contributors see the surface without setting up a database.

### Other commands

```bash
npm run build           # Production build (also runs in CI)
npm run lint            # ESLint
npm run test            # Vitest run
npm run test:watch      # Vitest interactive
npm run test:ui         # Vitest UI

npm run compile             # Hardhat — compile Solidity contracts
npm run deploy:cards        # Deploy TeamFootyCards
npm run deploy:rewards-pool # Deploy TeamFootyRewardsPool

npm run model:economy       # Supply / pool-size / revenue projections
npm run seed:api-football   # Refresh the player seed
```

`scripts/` holds one-off operational jobs; they're standalone `tsx` scripts, not part of the runtime app.

## Branching + deploys

- `main` — protected. PRs only.
- Feature branches: `<author>/<topic>`.

Vercel deploys preview builds on every PR push. `main` deploys to production.

## Documentation pointers

- `CONTRIBUTING.md` — code conventions, commit format, PR rules
- `DEPLOY.md` — production deploy runbook
- `OPERATIONS_RUNBOOK.md` — incident playbooks (settlement, payout, recovery)
- `docs/REBUILD_S2627.md` — what the 2026/27 rebuild changes, and why
- `docs/DECISION_LOG.md` — calls made without sign-off during the rebuild
- `docs/ROADMAP.md` — phase-by-phase build plan (WC-era; historical)
- `docs/DESIGN_SPECS.md` — design system + token reference
- `docs/REWARDS_POOL.md` — pool mechanics + per-comp split math

When in doubt: open the file, read the comment block at the top. Every non-trivial file documents what it does and why.

## License

Proprietary. All Rights Reserved during the build window. License terms TBD before public launch.
