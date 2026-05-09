// Reward tier system — production source of truth.
//
// One pack design (gold) for every WC winner. Tier is communicated via
// a wax-seal badge on the sealed pack and as the contents legend
// printed under the leaderboard. Tiers map to what the pack will draw
// open at S26/27 kickoff.
//
// Numbers below are the working tiers per product spec. They are
// expected to iterate before WC '26 kicks off; bumping them here will
// flow through every consumer (claim card, distro legend, mock data,
// future settlement code) since this file is the canonical source.

export type BadgeTier = "winner" | "podium" | "top10" | "top1pct" | "top10pct"

export interface TierDef {
  id: BadgeTier
  badgeLabel: string        // short label for the wax-seal overlay
  rangeLabel: string        // human-readable rank range, e.g. "2nd & 3rd"
  contentsLabel: string     // legend copy, e.g. "11 cards · 3 Elites · 1 World-Class"
  cardCount: number
  eliteCount: number
  worldClassCount: number
}

export const TIER_DEFS: Record<BadgeTier, TierDef> = {
  winner: {
    id: "winner",
    badgeLabel: "Winner",
    rangeLabel: "Winner",
    contentsLabel: "11 cards · 3 Elites · 1 World-Class",
    cardCount: 11, eliteCount: 3, worldClassCount: 1,
  },
  podium: {
    id: "podium",
    badgeLabel: "2nd-3rd",
    rangeLabel: "2nd & 3rd",
    contentsLabel: "11 cards · 3 Elites",
    cardCount: 11, eliteCount: 3, worldClassCount: 0,
  },
  top10: {
    id: "top10",
    badgeLabel: "Top 10",
    rangeLabel: "4th-10th",
    contentsLabel: "7 cards · 2 Elites",
    cardCount: 7, eliteCount: 2, worldClassCount: 0,
  },
  top1pct: {
    id: "top1pct",
    badgeLabel: "Top 1%",
    rangeLabel: "Top 1%",
    contentsLabel: "5 cards",
    cardCount: 5, eliteCount: 0, worldClassCount: 0,
  },
  top10pct: {
    id: "top10pct",
    badgeLabel: "Top 10%",
    rangeLabel: "Top 10%",
    contentsLabel: "2 cards",
    cardCount: 2, eliteCount: 0, worldClassCount: 0,
  },
}

export const TIER_ORDER: BadgeTier[] = ["winner", "podium", "top10", "top1pct", "top10pct"]

/** Returns the tier a given finishing rank earns, or null if outside the prize range. */
export function tierForRank(rank: number, totalManagers: number): BadgeTier | null {
  if (rank === 1) return "winner"
  if (rank === 2 || rank === 3) return "podium"
  if (rank >= 4 && rank <= 10) return "top10"
  const top1 = Math.max(11, Math.floor(totalManagers * 0.01))
  if (rank <= top1) return "top1pct"
  const top10 = Math.max(top1 + 1, Math.floor(totalManagers * 0.10))
  if (rank <= top10) return "top10pct"
  return null
}

/**
 * Adapter for the legacy `prize_distributions.reward_type` column
 * (`pack | elite_card | elite_bundle`). Maps to the closest of the
 * five new tiers so existing rows render correctly while the DB
 * still holds the old values. Once distribute-prizes is migrated to
 * write tier IDs directly, this adapter goes away.
 */
export function tierFromLegacyRewardType(
  legacyType: "pack" | "elite_card" | "elite_bundle",
  rank: number,
): BadgeTier {
  if (legacyType === "elite_bundle") {
    if (rank === 1) return "winner"
    if (rank <= 3) return "podium"
    if (rank <= 10) return "top10"
    return "top1pct"
  }
  if (legacyType === "elite_card") return "top1pct"
  return "top10pct"
}
