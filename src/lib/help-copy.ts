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
    intro: "Your TeamFooty hub. Six competitions, one inventory, one marketplace.",
    bullets: [
      "Claim your free starter pack of 11 player cards if you haven't yet — one per user.",
      "Each card works in every competition: build Vicente's lineup, pick goalscorers for Cristiano's, busy GKs for Thibaut's.",
      "Watch each comp's $TF rewards pool grow from marketplace fees (5% × 777). Top finishers split it at season-end.",
      "$TF is in-game currency. Buy packs, Forge tickets, tournament entries. Cards trade on the open marketplace.",
    ],
    link: { label: "Full game rules →", href: "/rules" },
  },
  profile: {
    title: "Profile",
    intro: "Your progression hub — $TF balance, streak, achievements, and per-comp standings.",
    bullets: [
      "$TF Balance = in-game currency. Earned via daily streak, achievements, and season rewards.",
      "Streak — sign in daily to extend; rewards ramp from 100 $TF on day 1 to 2,000 at day 30+.",
      "Achievements unlock as you play — first pack, first squad, streak milestones, competition wins, etc.",
      "Toggle the comp dropdown to see your points, rank, and pool share per competition.",
      "Cards + Forge live on the Cards tab now — this surface is identity and progression.",
    ],
  },
  cards: {
    title: "Cards",
    intro: "Your card collection and the Forge.",
    bullets: [
      "Card Portfolio = floor value of your owned cards at marketplace prices (real money — sell cards on the marketplace to realise it).",
      "Cash = USDC trading balance for buying cards from other users. Deposit / Withdraw ship with Season 26/27.",
      "Forge tab: combine 2-10 cards (or Forge tickets) for a chance at a higher-rank card. Burn down for guaranteed lower-rank pulls.",
      "Forge tickets — Wood / Bronze / Silver — bought with $TF from the Shop, slot into combines as virtual cards.",
    ],
    link: { label: "Marketplace →", href: "/marketplace" },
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
      "5% fee on cash trades — converts to $TF at 777:1 and feeds each comp's rewards pool.",
    ],
    link: { label: "Full fee breakdown →", href: "/rules" },
  },
  leaderboard: {
    title: "Leaderboard",
    intro: "Per-comp rankings, updated live as matches finish.",
    bullets: [
      "Switch comps via the dropdown. Each has its own $TF pool and rankings.",
      "Tabs split by round (MD1, MD2, ..., F) with Total accumulating across all rounds.",
      "Pool Share column previews your $TF + exclusive card payout if rank holds.",
      "Top finishers split the season $TF pool plus exclusive non-tradable cards. No cash payouts from the operator.",
    ],
  },
  rules: {
    title: "Game rules",
    intro: "Six competitions, one inventory, one marketplace.",
    bullets: [
      "Per-comp scoring: goals for Cristiano's, assists for Lionel's, defensive actions for Ngolo's, etc.",
      "Top-N curve + within-N distribution: how the $TF rewards pool splits across paying ranks.",
      "Rewards paid in $TF + exclusive non-tradable cards. Cash exit is user-to-user via the secondary marketplace.",
      "Multi-use cards: Mbappé works in Vicente's lineup AND Cristiano's goalscorer picks AND Lionel's assist picks.",
    ],
  },
  forge: {
    title: "Card Forge (burn)",
    intro: "Burn cards or use Forge tickets to transform your collection. Outcomes are chance-based.",
    bullets: [
      "Upward combine: burn 2-10 cards (or Forge tickets) for a chance at a higher-rank pull. Higher total weight = better odds.",
      "Forge tickets: Wood / Bronze / Silver bought with $TF. Slot into combines as virtual cards matching Squad / First-Team / Elite weights.",
      "Downward burn: break a card into 2-4 lower-rank cards — useful for filling out squad depth.",
      "Replace: swap a card for a same-rank random player. Burn is permanent.",
    ],
  },
  dashboard: {
    title: "Dashboard",
    intro: "Your status across all six competitions in one view.",
    bullets: [
      "Countdown to kickoff or the next round-lock.",
      "Carousel cycles through each comp — your points, rank, and the comp's $TF rewards pool.",
      "In-form players + top managers in the rails below.",
      "Recent sales tick as the marketplace fuels each comp's pool.",
    ],
  },
  "how-to-play": {
    title: "How to play",
    intro: "Three-part overview of the TeamFooty economy.",
    bullets: [
      "Build & compete — claim a starter pack, build a squad across six competitions, score from real-match performance.",
      "Earn $TF — closed-loop in-game currency. Daily streak, achievements, season rewards, Forge fortune.",
      "Trade & cash out — Marketplace is user-to-user; operator takes 5% fee. Cards sell for USDC on Base.",
      "Operator never pays cash for outcomes — that's the entire structural point.",
    ],
    link: { label: "Full game rules →", href: "/rules" },
  },
  shop: {
    title: "Shop",
    intro: "Pack acquisition lives here. Free starter pack today; paid boosters launch Aug 22 with the 26/27 club season.",
    bullets: [
      "Starter Pack: 11 player cards, free, one per account.",
      "Europe Booster: UCL pack drop for the 2026/27 UEFA Champions League season. Coming Aug 2026.",
      "Transfer Booster: mid-season mini-pack tied to the European transfer windows. Coming Aug 2026.",
      "Forge tickets (Wood / Bronze / Silver) bought with $TF to slot into Forge combines.",
    ],
    link: { label: "Pack rules →", href: "/rules#cards-packs" },
  },
  landing: {
    title: "What is TeamFooty?",
    intro: "Year-round fantasy football. Your cards. Six competitions. Open marketplace.",
    bullets: [
      "Claim a free starter pack of 11 player cards. One per user.",
      "Each card works in every competition — build Vicente's lineup, pick goalscorers for Cristiano's, busy GKs for Thibaut's.",
      "Trade cash or barter on the marketplace. Barter is zero fee; cash trades fund the $TF rewards pools.",
      "Earn $TF and exclusive cards as season rewards. Sell cards on the marketplace for your cash exit.",
      "Cards live on Base L2. Wallets and gas handled silently — you never see them.",
    ],
    link: { label: "Full game rules →", href: "/rules" },
  },
}

export function getHelp(name: string): HelpContent | null {
  return HELP_COPY[name] ?? null
}
