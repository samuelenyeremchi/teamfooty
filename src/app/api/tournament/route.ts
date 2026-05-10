import { NextRequest, NextResponse } from "next/server"
import { getActiveTournament, getStandings } from "@/lib/tournament-data"
import { enforceRateLimit } from "@/lib/rate-limit"

// GET /api/tournament
//
// Returns the active tournament bundle plus computed standings in a
// single payload. Public read — fixtures/standings/bracket are not
// user-scoped and the dataset is small (~10 KB). Single fetch keeps
// the /fixtures page snappy; live updates land via a future
// /api/tournament/live route.
//
// Source today: WC '22 reference data baked into src/data/. As soon
// as the live provider key (api-football / football-data) lands and
// the mock-tourney cycle starts, tournament-data.ts will swap source
// without changing this route's contract.

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const bundle = getActiveTournament()
  const standings = getStandings()

  return NextResponse.json(
    {
      tournament: bundle.tournament,
      teams: bundle.teams,
      groups: bundle.groups,
      matches: bundle.matches,
      bracket: bundle.bracket,
      standings,
    },
    {
      headers: {
        // Static today; loosen when the cycle goes live.
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    },
  )
}
