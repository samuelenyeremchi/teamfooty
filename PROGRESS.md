# TeamFooty Build Progress

> This file is the project's memory. Updated every session.
> Read this first to know where we are and what's next.

**Last updated:** April 3, 2026
**Current phase:** Week 1 — Foundation
**Build deadline:** May 5, 2026
**Launch window:** May 12-19, 2026

---

## What's Been Built (Done)

### Session 1 — April 3, 2026
- [x] Next.js 16 project initialized (TypeScript, Tailwind v4, App Router)
- [x] Project structure created (components, lib, data, types)
- [x] Design system: dark theme, pitch-green accents, card glow animations, custom CSS
- [x] **Player Card Component** — FIFA-style card with rarity borders (gold/silver/bronze), 6-stat display, flag emoji, mint numbers, captain badge
- [x] **Player Database** — 80+ real players seeded: 30 Elite (Mbappé, Haaland, Bellingham...), 26 Standard (Rice, Osimhen, Barella...), 21 Common (McKennie, Xhaka, Lookman...)
- [x] **Pack Generator** — Algorithm with positional guarantees (1 GK/DEF/MID/FWD min), rarity curves (front-loaded scarcity), nationality caps (max 2 per team), supply tracking
- [x] **Scoring Engine** — Full position-specific scoring matching the spec (GK saves, DEF tackles, MID chances, FWD shots)
- [x] **Landing Page** — Hero with 3 showcase cards, live countdown to June 11, how-it-works 4-step, card tier explainer, prize pool banner
- [x] **Pack Opening** — 3-phase animation (sealed → shake → card-by-card reveal), rarity breakdown summary
- [x] **Team Builder** — Visual 1-3-3-1 pitch with slot assignment, captain selection (C badge), bench management, position-locked slots
- [x] **Marketplace** — Search/filter by position/rarity/price, sort options, trending players carousel, card detail modal with buy/offer buttons, price display
- [x] **Leaderboard** — Overall/group/knockout tabs, weighted score display, "your position" card, prize tier indicators, 50-row mock data
- [x] **Navigation** — Desktop top nav + mobile bottom nav with icons
- [x] Build passing, all pages compile

---

## What's Next (Prioritized)

### Week 1 Remaining (April 4-6)
- [ ] Integrate Privy auth (`@privy-io/react-auth`) — sign-up flow, embedded wallets
- [ ] Set up Supabase project — user profiles, cards, squads, scores tables
- [ ] Connect pack claiming to Supabase (persist cards to DB)
- [ ] Connect team builder to Supabase (persist squad selections)

### Week 2 (April 7-13) — Core Game + Marketplace
- [ ] Smart contract development (ERC-1155 via thirdweb on Base testnet)
  - PlayerCard contract (minting, metadata, supply caps)
  - PrizePool contract (fee accumulation)
- [ ] Integrate Reservoir SDK for marketplace (OpenSea orderbook)
- [ ] Wire marketplace UI to real on-chain listings
- [ ] Gas sponsoring setup via Base Paymaster
- [ ] "Current Prize Pool" reads from PrizePool contract
- [ ] Card minting flow: claim pack → mint 11 ERC-1155 tokens

### Week 3 (April 14-20) — Scoring + Data
- [ ] Integrate API-Football — verify 2026 World Cup coverage
- [ ] Build data ingestion pipeline (match results → player stats → scoring)
- [ ] Scoring engine connected to real API data
- [ ] Leaderboard reads from Supabase (real rankings)
- [ ] Push notifications (match results, scoring updates)
- [ ] User profile page (collection, team, points, trade history)
- [ ] Burn mechanic (burn eliminated cards → knockout mini-pack)

### Week 4 (April 21-27) — Polish + Pre-Launch
- [ ] Stress-test scoring against 2022 World Cup data (5-10 matches)
- [ ] Social share cards (screenshot-worthy card images, team displays)
- [ ] Pack opening animation polish (make it feel premium)
- [ ] Landing page CTA → actual sign-up flow
- [ ] Mobile responsiveness pass
- [ ] Error handling for all critical flows
- [ ] Game rules page (full scoring breakdown, prize pool mechanics)
- [ ] Performance optimization (<2s page loads, <100KB card images)

### Buffer (April 28 - May 5)
- [ ] QA, bug fixes, edge cases
- [ ] Finalize player database with confirmed World Cup squads
- [ ] Prize pool distribution function testing

### Pre-Launch (May 5-19)
- [ ] Internal testing with 50-100 beta users
- [ ] Public launch — packs available, marketplace opens
- [ ] Monitor contracts, gas costs, API stability

---

## Blockers & Risks

| Blocker | Status | Notes |
|---------|--------|-------|
| Smart contract developer needed | OPEN | Need experienced Solidity dev for PlayerCard + PrizePool contracts |
| API-Football 2026 WC coverage | UNVERIFIED | Must confirm stat depth before building scoring pipeline |
| Legal review on prize pool | NOT STARTED | Prize pool funded by fees, not entry fees — needs counsel review |
| Card artwork upgrade | DEFERRED | Using silhouette templates for MVP, upgrade to AI portraits post-launch |
| Final squad lists | WAITING | FIFA deadline May 25, 2026 — preliminary squads available earlier |

---

## Architecture Decisions Log

| Date | Decision | Rationale |
|------|----------|-----------|
| Apr 3 | Use Reservoir SDK, not custom marketplace | Saves 2+ weeks. OpenSea liquidity + trust built-in |
| Apr 3 | ERC-1155 over ERC-721 | Multiple copies of same player = cleaner with 1155 |
| Apr 3 | Supabase over custom backend | Postgres + realtime out of box. No WebSocket infra |
| Apr 3 | thirdweb for contracts | Pre-audited, free, handles minting + metadata |
| Apr 3 | Template cards (Option A) for MVP | Ship fast, upgrade art later. Gameplay > visual polish for v1 |
| Apr 3 | Tailwind v4 CSS-based config | Next.js 16 default, no tailwind.config.js needed |

---

## Key Metrics to Track Post-Launch

- Users signed up / packs claimed
- Marketplace volume (trades per day, total volume)
- Prize pool size
- DAU / retention
- Avg cards per user
- Most traded players

---

## Session Notes

### Session 1 (April 3)
- Built entire frontend MVP in one session
- All 5 pages functional with mock data
- Build passes clean (TypeScript + production build)
- Pushed to `claude/teamfooty-fantasy-football-wfkQF`
- Next session: Privy auth + Supabase integration
