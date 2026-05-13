// Per-page help copy.
//
// Keyed by the route's logical name. Components pass their key to
// <HelpButton name="profile" /> and get a contextual "What is this page
// for?" modal. Keeping copy in one module means we iterate on wording in
// a single file instead of chasing it through component trees.

export interface HelpContent {
  title: string
  intro: string
  bullets: string[]
  /** Optional "learn more" link — deep-links to the rules page by default. */
  link?: { label: string; href: string }
}

const HELP_COPY: Record<string, HelpContent> = {
  home: {
    title: "Home",
    intro: "Your Season Zero hub. Six competitions, one inventory, one marketplace.",
    bullets: [
      "Claim your free pack of 11 player cards if you haven't yet — one-per-user during Season Zero.",
      "Each card works in every competition: build Vicente's lineup, pick goalscorers for Cristiano's, busy GKs for Thibaut's, and so on.",
      "Watch each comp's prize pool tick up from marketplace fees. test-USDC payouts at end of group + final.",
      "Real cash starts Season 26/27.",
    ],
    link: { label: "Full game rules →", href: "/rules" },
  },
  profile: {
    title: "Profile",
    intro: "Your portfolio, cash balance, and per-comp stats.",
    bullets: [
      "Portfolio = total $ value of your cards at floor. Cash = mock-USDC for trading and faucet credit.",
      "Toggle the comp dropdown to see your points, rank, and pool share estimate per competition.",
      "Combine cards in the Forge tab. Activates after the group stage.",
      "Push notifications: round-lock reminders, settlements, marketplace activity.",
    ],
  },
  team: {
    title: "Pick your squad",
    intro: "One inventory, six competitions. Use the dropdown at the top to switch.",
    bullets: [
      "Vicente's Patience — 8 starters in 1-3-3-1 + 3 bench. Captain earns 1.5×.",
      "5 stat competitions — pick 3 starters + 2 bench (Thibaut's Wall = 2+1 GK only).",
      "Stat-comp picks are pre-filled by our heuristic when you open your pack. Customize anytime.",
      "Toggle on Lineup Fill so our agent helps you fill your lineup if you missed it.",
    ],
    link: { label: "Scoring explained →", href: "/rules" },
  },
  marketplace: {
    title: "Marketplace",
    intro: "One marketplace, all six competitions. Trade for the players who fit how you want to win.",
    bullets: [
      "Buy at floor or make an offer; list your own cards with a price and expiry.",
      "Barter card-for-card with zero fees — the pure-craft path.",
      "Sort by Last-round points, Total points, Floor, Rating, or any comp's stat axis.",
      "6% fee on cash trades = 1% platform + 1.5% Vicente's pool + 0.5% × 7 stat-comp pools.",
    ],
    link: { label: "Full fee breakdown →", href: "/rules" },
  },
  leaderboard: {
    title: "Leaderboard",
    intro: "Per-comp rankings, updated live as matches finish.",
    bullets: [
      "Switch comps via the dropdown. Each has its own pool and its own rankings.",
      "Tabs split by round (MD1, MD2, ..., F) with Total accumulating across all rounds.",
      "Pool Share Estimate column previews your test-USDC payout if rank holds.",
      "End-of-group pays 10% of pool, end-of-final pays the remaining 90% (per comp). $1 minimum payout floor.",
    ],
  },
  rules: {
    title: "Game rules",
    intro: "Everything for TeamFooty: World Cup 2026 — six competitions, one inventory, one marketplace.",
    bullets: [
      "Per-comp scoring rules: goals for Cristiano's, assists for Lionel's, defensive actions for Ngolo's, etc.",
      "Top-N curve + within-N distribution: how prize pools split across paying ranks.",
      "Test-USDC payouts during WC. Real cash starts Season 26/27.",
      "Multi-use cards: Mbappé works in Vicente's lineup AND Cristiano's goalscorer picks AND Lionel's assist picks.",
    ],
  },
  forge: {
    title: "Card Forge (burn)",
    intro: "Burn cards to transform your collection. Unlocks after the group stage ends.",
    bullets: [
      "Upward combine: burn 2-10 cards for a chance at a higher-rank pull.",
      "Downward burn: break a card into 2-4 lower-rank cards — useful for filling out squad depth.",
      "Replace: swap a card for a same-rank random player (e.g., retired or unsupported players).",
      "Burn is permanent. Pick carefully.",
    ],
  },
  dashboard: {
    title: "Dashboard",
    intro: "Your status across all six WC competitions in one view.",
    bullets: [
      "Countdown to kickoff or the next round-lock.",
      "Carousel cycles through each comp — your points, rank, and the comp's prize pool.",
      "In-form players + top managers in the rails below.",
      "Recent sales tick as the marketplace fuels each comp's pool.",
    ],
  },
  shop: {
    title: "Shop",
    intro: "Pack acquisition lives here — free claims today, paid packs from Season 26/27.",
    bullets: [
      "Starter Pack: 11 player cards, free during Season Zero (one per account). Resets to a paid product at S26/27 launch.",
      "Europe Booster: UCL pack drop for the 2026/27 UEFA Champions League season. Locked until S26/27.",
      "Transfer Booster: mid-season mini-pack tied to the European transfer windows. Locked until S26/27.",
      "Marketplace handles ongoing trades; the shop only exists for these occasional drops.",
    ],
    link: { label: "Pack rules →", href: "/rules#cards-packs" },
  },
  landing: {
    title: "What is TeamFooty?",
    intro: "Six ways to win the World Cup. Your cards. Your competitions. Free to play during Season Zero.",
    bullets: [
      "Claim a free pack of 11 player cards. One per user during Season Zero.",
      "Each card works in every competition — build Vicente's lineup, pick goalscorers for Cristiano's, busy GKs for Thibaut's.",
      "Trade cash or barter on the marketplace. Barter is free; cash trades fund the comp pools.",
      "Test-USDC payouts at end of group + final stages. Real cash launches Season 26/27.",
      "Cards live on Base L2. Wallets and gas are handled silently — you never see them.",
    ],
    link: { label: "Full game rules →", href: "/rules" },
  },
}

export function getHelp(name: string): HelpContent | null {
  return HELP_COPY[name] ?? null
}
