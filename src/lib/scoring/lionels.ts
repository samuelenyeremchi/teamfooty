// Lionel's Needle scorer — pick 3+2 best assisters.
//
// Scoring (per match):
//   * 4 pts per assist (any kind — through ball, cross, layoff, etc.)
//
// Position-agnostic: full-backs (Trent, Hakimi) and wide mids assist
// at high volume; CMs and CAMs aren't far behind.
// Captain bonus: not applicable.
// MOTM / appearance / clean-sheet: not applicable.

import type { RawMatchStats } from "../scoring"

export function scoreLionels(stats: RawMatchStats): number {
  return Math.round(stats.assists * 4 * 10) / 10
}
