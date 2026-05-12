// Sergio's Gamble scorer — pick 3+2 card-magnet defenders.
//
// Named for Sergio Ramos, the most-booked top-flight defender of
// modern memory: 27 reds + ~250 yellows across his career. The comp
// rewards players who play on the edge — aggressive defenders +
// destroyer DMs who book themselves silly.
//
// Scoring (per match):
//   * 2 pts per yellow card earned
//   * 5 pts per red card earned (also drags the player for the next
//     fixture via suspension — built-in downside)
//
// Replaces Luka's Lenses (which depended on Opta-only big-chance-
// created data) as the 5th active stat comp for WC '26.
// Position-agnostic but the stats overwhelmingly fire for defenders
// and defensive midfielders. Captain / appearance / clean-sheet:
// not applicable.

import type { RawMatchStats } from "../scoring"

export function scoreSergios(stats: RawMatchStats): number {
  const points =
    stats.yellowCards * 2 +
    stats.redCards * 5

  return Math.round(points * 10) / 10
}
