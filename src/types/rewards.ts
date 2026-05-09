// UI-facing reward shape — what every rewards renderer (claim pack,
// wallet, distro legend) consumes.
//
// Both the mock data layer (/dev/preview) and the real
// /api/rewards/list endpoint produce this shape so the renderers
// don't have to know which source they're rendering.
//
// Status flow:
//   queued    — awarded by the leaderboard, not yet claimed
//   sealed    — claimed; sitting in wallet, locked until next-season unlock
//   delivered — opened at S26/27 kickoff; cards live in inventory

import type { BadgeTier } from "@/lib/rewards-tiers"

export type RewardStatus = "queued" | "sealed" | "delivered"

export interface UiReward {
  id: string
  managerId: string
  tournamentId: string
  rank: number
  tier: BadgeTier
  status: RewardStatus
  awardedAt: string
  claimedAt: string | null
  /** ISO datetime when the sealed pack opens (S26/27 kickoff for WC '26 rewards). */
  unlocksAt: string
}
