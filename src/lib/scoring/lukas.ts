// Luka's Lenses scorer — pick 3+2 best playmakers / chance creators.
//
// Scoring (per match):
//   * 2 pts per chance created
//   * 5 pts per big chance created (separate field from CC — paid-API
//     only, free tier returns 0)
//
// Position-agnostic but typically MIDs and FWDs dominate. Trent, KDB,
// Kimmich are the archetypal earners.
// Captain / MOTM / appearance: not applicable.

import type { RawMatchStats } from "../scoring"

export function scoreLukas(stats: RawMatchStats): number {
  const points =
    stats.chancesCreated * 2 +
    stats.bigChancesCreated * 5

  return Math.round(points * 10) / 10
}
