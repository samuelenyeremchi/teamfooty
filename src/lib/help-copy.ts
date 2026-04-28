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

export const HELP_COPY: Record<string, HelpContent> = {
  home: {
    title: "Home",
    intro: "Your Season Zero hub. Pack claim, squad status, and the Season Pool tick up in one view.",
    bullets: [
      "Claim your free pack of 11 player cards if you haven't yet — it's one-per-user, ever.",
      "See your overall rank and a snapshot of your 1-3-3-1 starting squad.",
      "Watch the Season Pool ($ accumulating from marketplace fees). WC 2026 pays out in packs + Elite cards, not cash; the pool is a preview of the 2026/27 cash mechanic.",
    ],
    link: { label: "Full game rules →", href: "/rules" },
  },
  profile: {
    title: "Profile",
    intro: "Your collection + account controls.",
    bullets: [
      "View every card you own, filter by rank or position.",
      "Claim your one-time $100 faucet to start trading.",
      "Combine cards in the Forge tab to upgrade them.",
      "Toggle match-day push notifications — we ping you when your captain scores or an offer lands.",
    ],
  },
  team: {
    title: "Build your squad",
    intro: "Pick a formation. 8 starters earn points; 3 bench players are safety net.",
    bullets: [
      "Drag players into the matching position slots — GK, DEF, MID, FWD — based on your chosen formation.",
      "Pick a captain — their points are multiplied by 1.5×.",
      "Bench cards don't score, but they're ready to swap in if your collection changes.",
      "You can save a partial squad anytime and come back to it.",
    ],
    link: { label: "Scoring explained →", href: "/rules" },
  },
  marketplace: {
    title: "Marketplace",
    intro: "Buy, sell, or barter player cards. Barter is free; cash trades fund the prize pool.",
    bullets: [
      "Buy at floor for an instant purchase, or make an offer and wait.",
      "List your own cards — set a price and duration.",
      "Barter card-for-card with zero fees. The pure-craft path: use your football brain to spot uneven trades.",
      "5% fee on cash trades. 50% fuels the prize pool.",
    ],
    link: { label: "Full fee breakdown →", href: "/rules" },
  },
  leaderboard: {
    title: "Leaderboard",
    intro: "Season Zero rankings, updated live as matches finish.",
    bullets: [
      "Overall rank uses a weighted score: group stage 35%, knockouts 65%.",
      "Tabs let you see each phase separately.",
      "Top performers earn exclusive packs + guaranteed Elite cards at tournament's end.",
      "Your position is pinned at the top of the list for quick reference.",
    ],
  },
  rules: {
    title: "Game rules",
    intro: "Everything you need to know about TeamFooty: World Cup 2026.",
    bullets: [
      "Position-specific scoring for GK / DEF / MID / FWD.",
      "Weighted score formula and captain multiplier math.",
      "How the Season Pool works during WC vs. future seasons.",
      "Data sources — which stats come from the live API and which are estimated.",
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
    intro: "Your quick status across Season Zero.",
    bullets: [
      "Countdown to the next kickoff.",
      "Your cards, your rank, your points — at a glance.",
      "Season Pool tick-up as the marketplace turns.",
      "Season Zero Rewards panel shows what top performers earn (spoiler: Elite Bundle for Top 10%).",
    ],
  },
  landing: {
    title: "What is TeamFooty?",
    intro: "Fantasy football for the 2026 World Cup, with cards you actually own. Free to play during Season Zero.",
    bullets: [
      "Claim a free pack of 11 player cards. One per user, ever.",
      "Build a 1-3-3-1 starting squad. Real match performance scores points.",
      "Trade cash or barter on the marketplace. Barter is free; cash trades fund the prize pool.",
      "Top performers win exclusive packs + guaranteed Elite cards (no cash this season).",
      "Cards live on Base L2. Wallets and gas are handled silently — you never see them.",
    ],
    link: { label: "Full game rules →", href: "/rules" },
  },
}

export function getHelp(name: string): HelpContent | null {
  return HELP_COPY[name] ?? null
}
