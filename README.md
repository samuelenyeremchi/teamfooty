# TeamFooty

Fantasy football for the FIFA World Cup 2026, with tradeable player cards on Base L2.

Claim a free pack, build a squad of 8 starters in a 1-3-3-1, and compete across six parallel competitions ("comps") that score the same matchdays through different lenses — total points, in-form last round, goals, assists, passing, defending, etc. Marketplace fees fund a rewards pool that pays out at end-of-tournament in exclusive packs and 1-of-1 Elite cards.

WC 2026 is "Season Zero" — non-cash. Players see a $ figure as a preview; payouts ship as cards. From the 2026/27 club season onwards the same pool starts paying out cash.

**Launch target:** late May 2026, ~1–2 weeks before kickoff (June 11, 2026).
**Repo:** `wizardroyal/teamfooty` (private during build).

## Stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | Next.js 16 (App Router, TS) | Turbopack dev, Server Components where possible |
| Styling | Tailwind v4 | CSS-based config in `globals.css`, no `tailwind.config.js` |
| Auth + wallets | Privy | Embedded wallets, gas sponsored via Base Paymaster |
| Blockchain | Base Sepolia (testnet for WC) | ERC-1155 cards, viem for client calls |
| DB | Supabase (Postgres) | RPC transactions for marketplace + scoring |
| Cache + rate limits | Upstash Redis | |
| Sports data | football-data.org (free) → API-Football (paid post-WC) | Goals + assists + cards from API; per-player defensive stats estimated until paid tier |
| Hosting | Vercel | |
| Errors | Sentry | |

The crypto layer is invisible by design — users sign in with email or Google, never see a wallet address, gas is sponsored. Cards are real ERC-1155 tokens but the marketplace lives in the app.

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
│   ├── scoring.ts + scoring/       # Per-comp scorers (Vicente's, Cristiano's, Lionel's, …)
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

- 1 free pack per user (11 cards, auto-opens 2h after claim)
- Max 30 cards per user (anti-hoard cap; was 22, expanded post-pivot)
- 1-3-3-1 starting XI + 3 bench. Only starters earn points.
- Captain pick: 1.5× points
- Marketplace fee: 6% per cash trade → 1% platform + 5% rewards pool
- Six comps run in parallel; each scores the same matches through a different lens
- Group stage 35% / knockout 65% weighting in lifetime leaderboards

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
npm run deploy:prize-pool   # Deploy the (legacy) prize pool contract
npm run deploy:rewards-pool # Deploy TeamFootyRewardsPool

npm run scrape:wc-squads    # Refresh WC2026 player seed from public sources
```

`scripts/` holds one-off operational jobs; they're standalone `tsx` scripts, not part of the runtime app.

## Branching + deploys

- `main` — protected. PRs only.
- `deployprizepool` — current active integration branch.
- Feature branches: `claude/<topic>` (when AI-assisted) or `<author>/<topic>`.

Vercel deploys preview builds on every PR push. `main` deploys to production.

## Documentation pointers

- `CLAUDE.md` / `AGENTS.md` — agent-facing project facts (read by Claude Code; humans can use them too)
- `CONTRIBUTING.md` — code conventions, commit format, PR rules
- `DEPLOY.md` — production deploy runbook
- `OPERATIONS_RUNBOOK.md` — incident playbooks (settlement, payout, recovery)
- `TESTING.md` / `STRESS_TESTING.md` — test strategy + load-test scripts
- `docs/ROADMAP.md` — phase-by-phase build plan
- `docs/DESIGN_SPECS.md` — design system + token reference
- `docs/REWARDS_POOL.md` — pool mechanics + per-comp split math
- `docs/SESSION_HANDOFF.md` — most recent session handoff notes

When in doubt: open the file, read the comment block at the top. Every non-trivial file documents what it does and why.

## License

Proprietary. All Rights Reserved during the build window. License terms TBD before public launch.
