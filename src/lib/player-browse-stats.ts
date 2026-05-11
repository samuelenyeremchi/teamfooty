// Shared shape for marketplace browse-row stats. Server returns the
// same shape from /api/player-stats; the client passes it into the
// row + getRelevantStats() helper.
//
// All fields are nullable so pre-tournament rows + scaffold-only
// fields (shotAttempts, foulsMade, recoveries) render "—" cleanly
// without forcing the row to special-case missing data.

export interface PlayerBrowseStats {
  goals: number | null
  assists: number | null
  points: number | null
  keyPasses: number | null
  tackles: number | null
  interceptions: number | null
  blocks: number | null
  saves: number | null
  cleanSheets: number | null
  goalsConceded: number | null
  yellowCards: number | null
  redCards: number | null
  passCompletionPct: number | null
  shotsOnTarget: number | null
  dribblesCompleted: number | null
  // Scaffold — no data source yet. Light up once the upstream feed
  // tracks them.
  shotAttempts: number | null
  foulsMade: number | null
}

export const EMPTY_BROWSE_STATS: PlayerBrowseStats = {
  goals: null,
  assists: null,
  points: null,
  keyPasses: null,
  tackles: null,
  interceptions: null,
  blocks: null,
  saves: null,
  cleanSheets: null,
  goalsConceded: null,
  yellowCards: null,
  redCards: null,
  passCompletionPct: null,
  shotsOnTarget: null,
  dribblesCompleted: null,
  shotAttempts: null,
  foulsMade: null,
}
