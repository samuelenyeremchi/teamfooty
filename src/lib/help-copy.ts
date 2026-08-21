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
      "Buy a Starter Pack — 11 player cards for 5 USDG, one per account.",
      "Each card works in every competition: build Pep's lineup, pick goalscorers for Cristiano's, busy GKs for Thibaut's.",
      "Watch each comp's USDG rewards pool grow from marketplace fees. Top finishers split it at season-end.",
      "Points accrue for playing — streaks, achievements, milestones. They never expire and never convert; rewards are paid in USDG.",
    ],
    link: { label: "Full game rules →", href: "/rules" },
  },
  profile: {
    title: "Profile",
    intro: "Your progression hub — points, streak, achievements, and per-comp standings.",
    bullets: [
      "Points = your participation record. Earned via daily streak, achievements, and competing. Award-only — nothing to spend them on.",
      "Streak — sign in daily to extend; rewards ramp from 100 points on day 1 to 2,000 at day 30+.",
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
      "Cash = your USDG balance for buying cards from other users.",
      "Forge tab: combine 2-10 cards (or Forge tickets) for a chance at a higher-rank card. Burn down for guaranteed lower-rank pulls.",
      "Forge tickets are previewed in the Shop but aren't available yet.",
    ],
    link: { label: "Marketplace →", href: "/marketplace" },
  },
  team: {
    title: "Pick your squad",
    intro: "One inventory, six competitions. Use the dropdown at the top to switch.",
    bullets: [
      "Pep's Madness — 8 starters in 1-3-3-1 + 3 bench. Captain earns 1.5×.",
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
      "10% fee on cash trades, paid by the seller. 90% of it feeds the comp rewards pools.",
    ],
    link: { label: "Full fee breakdown →", href: "/rules" },
  },
  leaderboard: {
    title: "Leaderboard",
    intro: "Per-comp rankings, updated live as matches finish.",
    bullets: [
      "Switch comps via the dropdown. Each has its own USDG pool and rankings.",
      "Tabs split by round (MD1, MD2, ..., F) with Total accumulating across all rounds.",
      "Pool Share column previews your USDG payout if your rank holds.",
      "Top finishers split the season USDG pool for their competition.",
    ],
  },
  rules: {
    title: "Game rules",
    intro: "Six competitions, one inventory, one marketplace.",
    bullets: [
      "Per-comp scoring: goals for Cristiano's, assists for Lionel's, defensive actions for Ngolo's, etc.",
      "Top-N curve + within-N distribution: how the USDG rewards pool splits across paying ranks.",
      "Rewards paid in USDG. Cards are separately yours to sell on the marketplace whenever you like.",
      "Multi-use cards: Mbappé works in Pep's lineup AND Cristiano's goalscorer picks AND Lionel's assist picks.",
    ],
  },
  forge: {
    title: "Card Forge (burn)",
    intro: "Burn cards or use Forge tickets to transform your collection. Outcomes are chance-based.",
    bullets: [
      "Upward combine: burn 2-10 cards (or Forge tickets) for a chance at a higher-rank pull. Higher total weight = better odds.",
      "Forge tickets would slot into combines as virtual cards, but aren't shipping yet.",
      "Downward burn: break a card into 2-4 lower-rank cards — useful for filling out squad depth.",
      "Replace: swap a card for a same-rank random player. Burn is permanent.",
    ],
  },
  dashboard: {
    title: "Dashboard",
    intro: "Your status across all six competitions in one view.",
    bullets: [
      "Countdown to kickoff or the next round-lock.",
      "Carousel cycles through each comp — your points, rank, and the comp's USDG rewards pool.",
      "In-form players + top managers in the rails below.",
      "Recent sales tick as the marketplace fuels each comp's pool.",
    ],
  },
  "how-to-play": {
    title: "How to play",
    intro: "Three-part overview of the TeamFooty economy.",
    bullets: [
      "Build & compete — claim a starter pack, build a squad across six competitions, score from real-match performance.",
      "Earn points — daily streak, achievements, competing. Award-only, never expire.",
      "Trade — Marketplace is user-to-user; 10% fee paid by the seller. Cards sell for USDG.",
      "Operator never pays cash for outcomes — that's the entire structural point.",
    ],
    link: { label: "Full game rules →", href: "/rules" },
  },
  shop: {
    title: "Shop",
    intro: "Every pack in the game is bought here, in USDG, from your own wallet. Nothing is free — cheap, but not free.",
    bullets: [
      "Starter Pack: 11 cards for 5 USDG, one per account. Every position covered.",
      "UCL Pack: 11 cards for 5 USDG, one per account, drawn only from clubs in this season's Champions League.",
      "Transfer Booster: 4 cards for 3 USDG, Thursdays only, in limited supply. Half of each wave is players entering circulation for the first time.",
      "Pull rates are identical across all three — a pack's premium is its player pool, not better odds.",
    ],
    link: { label: "Pack rules →", href: "/rules#cards-packs" },
  },
  landing: {
    title: "What is TeamFooty?",
    intro: "Year-round fantasy football. Your cards. Six competitions. Open marketplace.",
    bullets: [
      "Buy a Starter Pack: 11 player cards for 5 USDG. One per account.",
      "Each card works in every competition — build Pep's lineup, pick goalscorers for Cristiano's, busy GKs for Thibaut's.",
      "Trade cash or barter on the marketplace. Barter is zero fee; cash trades fund the USDG rewards pools.",
      "Top finishers earn USDG at season-end. Cards are yours to sell whenever you like.",
      "Cards live on Robinhood Chain. Gas is sponsored — you only ever need USDG.",
    ],
    link: { label: "Full game rules →", href: "/rules" },
  },
}

export function getHelp(name: string): HelpContent | null {
  return HELP_COPY[name] ?? null
}
