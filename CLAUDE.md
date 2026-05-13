@AGENTS.md

# TeamFooty

> Year-round fantasy football with tradeable player cards on Base L2.
> Build squads across six competitions. Trade for fit. Forge upgrades.

## Project Summary

TeamFooty is a year-round fantasy football game. Users claim free packs of 11 player cards, build squads across six concurrent competitions (one lineup comp + five stat comps), earn fantasy points from real match performance, and trade/barter/forge cards on a built-in marketplace.

**$TF closed-loop currency.** All competition rewards are paid in $TF — a non-tradable, non-withdrawable in-game currency. 777 $TF = $1 USD display rate inside the in-app Store only (never redeemable for fiat through the operator). Users realize cash value the same way Topps / Panini / eBay-style collectors always have: by listing their pack-pulled cards on the open marketplace, where other users pay USD/USDC. The operator (TeamFooty) takes a 5% marketplace fee. **No operator-to-user fiat payouts anywhere in the loop.** This regulatory posture mirrors MFL on Flow ($3M+ ARR with 2 founders, unfunded) and sidesteps the operator-pays-cash-for-outcomes structure that UK GC is prosecuting Sorare over.

**Fun over commerce.** Core loop is squad-building, spotting undervalued players, barter craft, Forge combines, and leaderboard competition (especially in private leagues). Marketplace fees fund the $TF rewards pool, not the point.

5% fee on cash trades funds per-comp $TF rewards pools (fees × 777 = $TF accrued). 0% fee on barters. Cards are on-chain (Base L2, ERC-1155) but the UX hides all crypto — wallets via Privy, gas sponsored.

**Launch target:** August 22, 2026 (Premier League kickoff — uninterrupted 10-month European club season runway through May 2027 PL finale + June UCL final, no mid-season AFCON disruption since AFCON 2027 runs summer 2027 post-season).

**Why not WC 2026 launch:** 38-day window dominated by FIFA Rivals (Mythical Games, official FIFA license), EA FC International Cup, Panini (cultural moat), and FIFA Fantasy. Unlicensed silhouette product can't compete on emotional pull during the tournament. Better to soft-launch invite-only during WC for testing, real public launch Aug 22.

## Tech Stack

| Layer | Choice |
|-------|--------|
| Framework | Next.js 16 (App Router, TypeScript) |
| Styling | Tailwind CSS v4 (CSS-based config, no tailwind.config.js) |
| Animation | Framer Motion |
| Auth + Wallets | Privy (embedded wallets, email/Google/Apple sign-in) |
| Blockchain | Base Sepolia (ERC-1155), minting via viem |
| Database | Supabase (Postgres + RPC transactions) |
| Marketplace | Built-in (buy/sell/offers/barter — 5% fee funds $TF rewards pool) |
| In-game currency | $TF (closed-loop, non-tradable, non-withdrawable, 777:1 USD display peg) |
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

1. **$TF closed-loop currency** — Competition rewards paid in $TF, never fiat. $TF is non-tradable, non-withdrawable, only spendable in the in-app Store (packs, Forge tickets, tournament entries). 777 $TF = $1 USD store display rate. Users realize cash value by listing pack-pulled cards on the secondary marketplace (user-to-user), with TeamFooty taking 5% marketplace fee. This is the MFL-on-Flow regulatory shape — operator never pays cash for outcomes.
2. **No token, ever** — $TF is not a token, not a coin, not on-chain. It's a server-side ledger entry. The collapse of FUN (Football.Fun, -60% from ATH in 4 months), MYTH (FIFA Rivals, -91-96% YoY), and FEVR (RealFevr, effectively dead) is the empirical evidence. MFL has no token and is the one quiet success.
3. **Built-in marketplace** — Custom marketplace with buy/sell/offers/barter. 5% fee on cash trades funds per-comp $TF rewards pools (at 777:1). Barters 0% fee. Cards auto-indexed on OpenSea once minted on-chain.
4. **ERC-1155 not ERC-721** — Multiple copies of same player = 1155 is cleaner. Use thirdweb for contract deployment (pre-audited, free).
5. **Privy for invisible crypto** — Users never see wallet addresses. Email/Google/Apple sign-in. Gas sponsored via Base Paymaster. Dapper-style KYC trigger on first marketplace withdrawal above threshold.
6. **Supabase over custom backend** — Postgres + realtime subscriptions for live leaderboard/scoring. No custom WebSocket infra needed.
7. **Card art** — AI-generated portraits + generated names + generic kits + real flags (MFL's recipe). Silhouettes only on placeholder/coming-soon SKUs. Real player likeness avoided to sidestep FIFPRO / league licensing.
8. **Forge tickets as TF sinks** — Wood/Bronze/Silver tickets (1,554 / 11,655 / 77,700 $TF) match Squad/First-Team/Elite weights in the existing combine logic. Tickets are combine-only (never standalone-redeemable for a specific card), preserving chance-based outcomes throughout the TF → asset transformation chain.
9. **Fixed 1-3-3-1 formation** — No formation flexibility. Simplifies game design. Defenders only in DEF slots, etc.
10. **Captain = 1.5x points** — Simple high-impact strategic decision.
11. **Weighted scoring** — During tournament play, knockouts > group stage. Adjustable per-comp.
12. **Geofencing from day one** — UK, France, Germany, Netherlands blocked at IP level (active enforcement on real-world-fantasy-with-cards under broad pool-betting theory). US DFS-restrictive states (NY, WA, ID, MT, HI) blocked. Sanctions list applies (Cuba/Iran/NK/Syria/Russia/Belarus).

## Game Rules Quick Reference

- 1 free starter pack per user (11 cards). Paid packs (Booster $9.99, Premium $49.99) ship for Aug 22 2026 launch.
- Max 22 cards per user (prevents hoarding)
- Squad: 8 starters + 3 bench across 6 competitions, only starters earn points
- Captain earns 1.5x points
- 5% marketplace fee on cash trades. **All of it** converts to $TF at the 777:1 rate and accrues to per-comp rewards pools. (Platform revenue is the fee itself measured in USD; routing it to the pool is the regulatory shield — operator never holds cash earmarked as prize money.)
- 0% fee on barters (card-for-card swaps)
- Rewards distributed at season-end in $TF + exclusive non-tradable cards. No fiat payouts ever.
- $TF earn surfaces: daily sign-in streak (100 → 2000 $TF curve over 30 days), achievements (one-time + repeatable, see migration 069 seeded catalog), competition leaders (top finishers split per-comp pool), tournament placements, Forge fortune (random bonus drops on burns).
- $TF spend surfaces: packs (in Store at USD price OR $TF price), Forge tickets (Wood 1,554 / Bronze 11,655 / Silver 77,700), tournament entry fees.
- Forge tickets are combine-only inputs (no standalone redemption). Wood=1, Bronze=3, Silver=8 weight (matches Squad/FT/Elite card weights in `src/app/api/burn/route.ts:17`). No World-Class ticket — Forge combine logic already blocks WC inputs.
- Post-group burn mechanic still active during tournament play: burn eliminated team cards → chance at advancing-team cards.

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

See `docs/ROADMAP.md` for the four-phase plan.
