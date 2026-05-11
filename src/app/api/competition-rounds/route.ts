import { NextRequest, NextResponse } from "next/server"
import {
  listRounds,
  getCurrentRound,
  getLatestLockedPracticeRound,
} from "@/lib/competition-rounds"
import { logger } from "@/lib/logger"

// GET /api/competition-rounds?compId=X
//
// Public read (no auth required) — round metadata renders in the
// page chrome on /team and /leaderboard before login. Returns:
//   - rounds:  full ordered list of rounds for the comp
//   - currentRoundId: the next-not-yet-locked round, or null when
//                     every round is locked (post-tournament)
//
// Pre-WC enhancement: when no real WC round has locked yet, append the
// most-recently-locked practice round so the leaderboard's Last Round
// tab has a target. The practice round appears at the end of the list
// (round_number ≥ 1000) so it doesn't interfere with MD1..F ordering
// for any consumer that still expects 8 real rounds first.

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const compId = url.searchParams.get("compId")
  if (!compId) {
    return NextResponse.json({ error: "compId required" }, { status: 400 })
  }

  try {
    const rounds = await listRounds(compId)
    const currentRound = await getCurrentRound(compId)
    const now = Date.now()
    const anyRealLocked = rounds.some((r) => r.lockAt.getTime() <= now)
    if (!anyRealLocked) {
      const latestPractice = await getLatestLockedPracticeRound(compId)
      if (latestPractice) {
        // Rename the practice round label before exposing to the UI so
        // the leaderboard's Last Round tab doesn't surface internal
        // jargon like "Practice 93" — users don't think of practice
        // matches in terms of slot indices. Keep the id intact so
        // /api/leaderboard?roundId=... still resolves the right rows.
        rounds.push({ ...latestPractice, roundLabel: "Latest practice" })
      }
    }
    return NextResponse.json({
      compId,
      rounds: rounds.map((r) => ({
        id: r.id,
        roundLabel: r.roundLabel,
        roundNumber: r.roundNumber,
        stage: r.stage,
        firstKickoffAt: r.firstKickoffAt.toISOString(),
        lockAt: r.lockAt.toISOString(),
      })),
      currentRoundId: currentRound?.id ?? null,
    })
  } catch (err) {
    logger.error("competition-rounds GET failed", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: "Failed to load rounds" }, { status: 500 })
  }
}
