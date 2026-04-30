@AGENTS.md

# TeamFooty: World Cup 2026

> Fantasy football with tradeable player cards on Base L2.
> Claim free packs. Build squads. Compete for exclusive cards.

## Project Summary

TeamFooty is a fantasy football game for the 2026 FIFA World Cup (June 11 - July 19, 2026). Users claim free packs of 11 player cards, build squads of 8 starters in 1-3-3-1 formation, earn fantasy points from real match performance, and trade/barter cards on a marketplace.

**WC 2026 is "Season Zero" — non-cash.** Rewards are exclusive packs + guaranteed Elite cards, not money. Starting with the 2026/27 club season the Season Pool begins paying out cash to top performers (50% of marketplace fees). The $ value visible in-app during WC is a **preview** of the S26/27 mechanic — it accumulates but pays out in cards only.

**Fun over commerce.** Core loop is squad-building, spotting undervalued players, barter craft, and leaderboard competition (especially in private leagues). Marketplace fees fund the pool, not the point.

5% fee on cash trades. 0% fee on barters. Cards are on-chain (Base L2 Sepolia for WC 2026, ERC-1155) but the UX hides all crypto — wallets via Privy, gas sponsored.

**Launch target:** Late May 2026 (1-2 weeks before kickoff)
**Build window:** April 7 - May 5, 2026 (4 weeks) + buffer to May 12-19

## Tech Stack

| Layer | Choice |
|-------|--------|
| Framework | Next.js 16 (App Router, TypeScript) |
| Styling | Tailwind CSS v4 (CSS-based config, no tailwind.config.js) |
| Animation | Framer Motion |
| Auth + Wallets | Privy (embedded wallets, email/Google/Apple sign-in) |
| Blockchain | Base Sepolia (ERC-1155), minting via viem |
| Database | Supabase (Postgres + RPC transactions) |
| Marketplace | Built-in (buy/sell/offers/barter — 5% fee funds prize pool) |
| Sports Data | football-data.org (free tier — goals/assists/cards; other stats estimated) |
| Hosting | Vercel |

## Project Structure

```
src/
├── app/
│   ├── page.tsx                    # Landing page (hero, countdown, features)
│   ├── layout.tsx                  # Root layout (metadata, fonts)
│   ├── globals.css                 # Tailwind v4 theme, animations, design tokens
│   └── (app)/                      # Authenticated app routes (shared navbar)
│       ├── layout.tsx              # App layout with Navbar
│       ├── pack/page.tsx           # Pack claiming + opening experience
│       ├── team/page.tsx           # Team builder (1-3-3-1 formation)
│       ├── marketplace/page.tsx    # Marketplace browse/buy/sell
│       └── leaderboard/page.tsx    # Leaderboard + rankings
├── components/
│   ├── ui/                         # Shared UI components
│   │   ├── button.tsx              # Button with variants (primary/secondary/outline/ghost)
│   │   ├── navbar.tsx              # Desktop top nav + mobile bottom nav
│   │   └── player-card.tsx         # FIFA-style player card with rarity glow
│   ├── landing/                    # Landing page sections
│   │   ├── hero.tsx                # Hero with showcase cards + countdown
│   │   ├── countdown.tsx           # Live countdown to World Cup
│   │   ├── how-it-works.tsx        # 4-step explainer
│   │   ├── features.tsx            # Prize pool, card tiers, features grid
│   │   └── footer.tsx              # Footer with links
│   ├── pack/
│   │   └── pack-opening.tsx        # Animated pack opening (sealed → reveal → complete)
│   ├── team/
│   │   └── team-builder.tsx        # Formation pitch, slot assignment, captain pick
│   ├── marketplace/
│   │   └── marketplace.tsx         # Full marketplace with filters, detail modal
│   └── leaderboard/
│       └── leaderboard.tsx         # Leaderboard table with tabs
├── lib/
│   ├── utils.ts                    # cn(), formatCurrency(), countdown, constants
│   ├── pack-generator.ts           # Pack generation algorithm with rarity curves
│   └── scoring.ts                  # Fantasy scoring engine (position-specific)
├── data/
│   └── players.ts                  # 80+ player seed data (Elite/Standard/Common)
└── types/
    └── index.ts                    # All TypeScript types (Player, Card, Squad, etc.)
```

## Key Design Decisions

1. **Built-in marketplace** — Custom marketplace with buy/sell/offers/barter. 5% fee on trades funds the prize pool. Cards can also be traded on OpenSea once minted on-chain (auto-indexed by OpenSea).
2. **ERC-1155 not ERC-721** — Multiple copies of same player = 1155 is cleaner. Use thirdweb for contract deployment (pre-audited, free).
3. **Privy for invisible crypto** — Users never see wallet addresses. Email/Google/Apple sign-in. Gas sponsored via Base Paymaster.
4. **Supabase over custom backend** — Postgres + realtime subscriptions for live leaderboard/scoring. No custom WebSocket infra needed.
5. **Card art Option A** — Template-based cards with silhouettes for MVP. Upgrade to AI-generated portraits post-launch.
6. **Fixed 1-3-3-1 formation** — No formation flexibility. Simplifies game design. Defenders only in DEF slots, etc.
7. **Captain = 1.5x points** — Simple high-impact strategic decision.
8. **Weighted scoring** — Group stage 35%, Knockout 65%. Knockouts matter more.

## Game Rules Quick Reference

- 1 free pack per user (11 cards, auto-opens after 2 hours)
- Max 22 cards per user (prevents hoarding)
- Squad: 8 starters + 3 bench, only starters earn points
- Captain earns 1.5x points
- 5% marketplace fee → 50% to prize pool, 50% platform revenue
- Prize pool: 10% after group stage, 90% after final
- Post-group burn mechanic: burn eliminated team cards → get knockout team cards

## Scoring System

**Universal:** 60+ min = 2pts, <60 min = 1pt, Assist = 3pts, Yellow = -1, Red = -3, Own goal = -2, MOTM = 3
**Goals:** FWD=4, MID=5, DEF=6, GK=10
**GK:** Clean sheet +4, 3 saves +1, Penalty save +5, 2 goals conceded -1
**DEF:** Clean sheet +4, Tackle/Interception/Block +0.5, Clearance +0.3, Dribbled past -0.5
**MID:** Chance created +1, Key pass +0.5, Through ball +1, Dribble +0.5, 90%+ pass completion +1
**FWD:** Shot on target +0.5, Dribble +0.5, Chance created +1, Big chance missed -1

## Commands

```bash
npm run dev          # Dev server
npm run build        # Production build
npm run lint         # ESLint
```

## Current Status

See `docs/ROADMAP.md` for the four-phase plan and `docs/SESSION_HANDOFF.md` for the latest session handoff.
