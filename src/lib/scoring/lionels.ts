// Lionel's Needle scorer — pick 3+2 best creators.
//
// Scoring (per match):
//   * 4 pts per assist (any kind — through ball, cross, layoff, etc.)
//   * 1 pt per key pass (pass that led to a shot)
//
// Key pass added so creative players still score in matches where the
// shot didn't end in a goal. Without it Lionel's leaderboard read as
// pure lottery — most players going 0 every match. Trent / Hakimi /
// KDB / Bellingham types now earn floor pts on key passes alone.
//
// Position-agnostic: full-backs and wide mids assist + key-pass at
// high volume; CMs and CAMs aren't far behind.
// Captain / appearance / clean-sheet: not applicable.

import type { RawMatchStats } from "../scoring"

export function scoreLionels(stats: RawMatchStats): number {
  const points = stats.assists * 4 + stats.keyPasses * 1
  return Math.round(points * 10) / 10
}
