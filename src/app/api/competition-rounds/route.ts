import { NextRequest, NextResponse } from "next/server"
import { listRounds, getCurrentRound } from "@/lib/competition-rounds"
import { logger } from "@/lib/logger"

// GET /api/competition-rounds?compId=X
//
// Public read (no auth required) — round metadata renders in the
// page chrome on /team and /leaderboard before login. Returns:
//   - rounds:  full ordered list of rounds for the comp
//   - currentRoundId: the next-not-yet-locked round, or null when
//                     every round is locked (post-tournament)
//
// The lock_at timestamps are placeholders until admin updates them
// from the FIFA bracket — see /api/admin/rounds (TBD).

export async function GET(req: NextRequest) {
  const url = new URL(req.url)
  const compId = url.searchParams.get("compId")
  if (!compId) {
    return NextResponse.json({ error: "compId required" }, { status: 400 })
  }

  try {
    const rounds = await listRounds(compId)
    const currentRound = await getCurrentRound(compId)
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
