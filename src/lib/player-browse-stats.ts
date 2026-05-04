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
  chancesCreated: number | null
  tackles: number | null
  interceptions: number | null
  clearances: number | null
  saves: number | null
  cleanSheets: number | null
  goalsConceded: number | null
  yellowCards: number | null
  redCards: number | null
  passCompletionPct: number | null
  shotsOnTarget: number | null
  // Scaffold — no data source yet. Light up once the upstream feed
  // tracks them.
  shotAttempts: number | null
  foulsMade: number | null
  recoveries: number | null
  spGoals: number | null         // set-piece goals (free-kicks + corners)
  spAssists: number | null       // assists from set-pieces
}

export const EMPTY_BROWSE_STATS: PlayerBrowseStats = {
  goals: null,
  assists: null,
  points: null,
  keyPasses: null,
  chancesCreated: null,
  tackles: null,
  interceptions: null,
  clearances: null,
  saves: null,
  cleanSheets: null,
  goalsConceded: null,
  yellowCards: null,
  redCards: null,
  passCompletionPct: null,
  shotsOnTarget: null,
  shotAttempts: null,
  foulsMade: null,
  recoveries: null,
  spGoals: null,
  spAssists: null,
}
