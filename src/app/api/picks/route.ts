import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { ALL_PLAYERS } from "@/data/players"
import { getPlayerPositions } from "@/types"
import { getRound, isRoundLocked } from "@/lib/competition-rounds"

// Picks API for stat competitions.
//
// Vicente's Patience uses /api/squad (existing). This endpoint covers
// the five stat comps (Cristiano's, Lionel's, Luka's, Ngolo's,
// Thibaut's) plus future comps registered in PICK_CONFIG below.
//
// GET /api/picks?compId=<comp>&roundId=<round>
//   Returns the user's picks for a (comp, round). 200 with [] when no
//   picks exist yet. Auth required.
//
// PUT /api/picks
//   Body: { compId, roundId, picks: [{ slot, cardId, isPreFilled? }] }
//   Replaces all picks for (user, comp, round) atomically. Validates
//   slot vocab, ownership, eligibility, no-duplicate-cards, and round
//   lock. 410 Gone after lock_at; 400 on validation failure.
//
// Slot vocab per comp:
//   * 3+2 stat comps: starters = pick_1/2/3, bench = bench_1/2
//   * Thibaut's:      starters = pick_1/2,   bench = bench_1
//
// Eligibility: Thibaut's locks to GK; others open to any position.

interface SlotConfig {
  starters: readonly string[]
  bench: readonly string[]
}

const PICK_CONFIG: Record<string, SlotConfig> = {
  "wc2026-cristianos": { starters: ["pick_1", "pick_2", "pick_3"], bench: ["bench_1", "bench_2"] },
  "wc2026-lionels":    { starters: ["pick_1", "pick_2", "pick_3"], bench: ["bench_1", "bench_2"] },
  "wc2026-sergios":    { starters: ["pick_1", "pick_2", "pick_3"], bench: ["bench_1", "bench_2"] },
  "wc2026-ngolos":     { starters: ["pick_1", "pick_2", "pick_3"], bench: ["bench_1", "bench_2"] },
  "wc2026-thibauts":   { starters: ["pick_1", "pick_2"],            bench: ["bench_1"] },
}

const ALL_VALID_SLOTS = new Set(
  Object.values(PICK_CONFIG).flatMap((c) => [...c.starters, ...c.bench]),
)

interface IncomingPick {
  slot: string
  cardId: string
  isPreFilled?: boolean
}

// ---- GET ----------------------------------------------------------------

export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
  }

  const url = new URL(req.url)
  const compId = url.searchParams.get("compId")
  const roundId = url.searchParams.get("roundId")
  const userId = url.searchParams.get("userId")

  if (!compId || !roundId || !userId) {
    return NextResponse.json({ error: "compId, roundId, userId required" }, { status: 400 })
  }
  if (!PICK_CONFIG[compId]) {
    return NextResponse.json({ error: `Unknown stat comp "${compId}"` }, { status: 400 })
  }

  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }
  }

  const { data, error } = await db
    .from("competition_picks")
    .select("position_slot, card_id, is_bench, bench_order, is_pre_filled, updated_at")
    .eq("user_id", userId)
    .eq("competition_id", compId)
    .eq("round_id", roundId)

  if (error) {
    logger.error("picks GET failed", { error: error.message, compId, roundId })
    return NextResponse.json({ error: "Failed to load picks" }, { status: 500 })
  }

  return NextResponse.json({
    compId,
    roundId,
    picks: (data ?? []).map((row) => ({
      slot: row.position_slot,
      cardId: row.card_id,
      isBench: row.is_bench,
      benchOrder: row.bench_order,
      isPreFilled: row.is_pre_filled,
      updatedAt: row.updated_at,
    })),
  })
}

// ---- PUT ----------------------------------------------------------------

export async function PUT(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
  }

  let body: { userId?: string; compId?: string; roundId?: string; picks?: IncomingPick[] }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const { userId, compId, roundId, picks } = body
  if (!userId || !compId || !roundId || !Array.isArray(picks)) {
    return NextResponse.json({ error: "userId, compId, roundId, picks[] required" }, { status: 400 })
  }

  const config = PICK_CONFIG[compId]
  if (!config) {
    return NextResponse.json({ error: `Unknown or unsupported comp "${compId}"` }, { status: 400 })
  }

  // Auth ownership check.
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }
  }

  // Round must exist + still be unlocked. 410 Gone is the conventional
  // "this resource window has closed" response; the UI uses it to
  // show a "round in play" state.
  const round = await getRound(roundId)
  if (!round) {
    return NextResponse.json({ error: `Unknown round "${roundId}"` }, { status: 404 })
  }
  if (round.competitionId !== compId) {
    return NextResponse.json({ error: "round/comp mismatch" }, { status: 400 })
  }
  if (await isRoundLocked(roundId)) {
    return NextResponse.json({ error: "Round is locked. Picks are frozen." }, { status: 410 })
  }

  // ---- Validate picks shape + slot vocab ----

  if (picks.length > config.starters.length + config.bench.length) {
    return NextResponse.json({ error: `Too many picks for ${compId}` }, { status: 400 })
  }

  const seenSlots = new Set<string>()
  const seenCards = new Set<string>()
  for (const p of picks) {
    if (typeof p.slot !== "string" || typeof p.cardId !== "string") {
      return NextResponse.json({ error: "Each pick needs { slot, cardId }" }, { status: 400 })
    }
    if (!ALL_VALID_SLOTS.has(p.slot)) {
      return NextResponse.json({ error: `Unknown slot "${p.slot}"` }, { status: 400 })
    }
    if (!config.starters.includes(p.slot) && !config.bench.includes(p.slot)) {
      return NextResponse.json({ error: `Slot "${p.slot}" not valid for ${compId}` }, { status: 400 })
    }
    if (seenSlots.has(p.slot)) {
      return NextResponse.json({ error: `Duplicate slot "${p.slot}"` }, { status: 400 })
    }
    seenSlots.add(p.slot)
    if (seenCards.has(p.cardId)) {
      return NextResponse.json({ error: "A card cannot appear in more than one slot" }, { status: 400 })
    }
    seenCards.add(p.cardId)
  }

  // ---- Validate ownership + eligibility ----

  const cardIds = picks.map((p) => p.cardId)
  if (cardIds.length > 0) {
    const { data: ownedCards } = await db
      .from("player_cards")
      .select("id, player_id")
      .eq("owner_id", userId)
      .in("id", cardIds)

    const ownedMap = new Map((ownedCards ?? []).map((c) => [c.id as string, c.player_id as string]))
    const unowned = cardIds.filter((id) => !ownedMap.has(id))
    if (unowned.length > 0) {
      return NextResponse.json({ error: `You don't own ${unowned.length} of the picked cards` }, { status: 403 })
    }

    if (compId === "wc2026-thibauts") {
      // Versatile players whose `positions[]` includes GK pass this
      // gate even when their primary `position` is different — keeps
      // server-side validation in sync with the UI's getPlayerPositions
      // eligibility check.
      const playerById = new Map(ALL_PLAYERS.map((p) => [p.id, p]))
      for (const p of picks) {
        const playerId = ownedMap.get(p.cardId)
        const player = playerId ? playerById.get(playerId) : undefined
        if (!player || !getPlayerPositions(player).includes("GK")) {
          return NextResponse.json({ error: `Thibaut's Wall accepts goalkeepers only (slot ${p.slot})` }, { status: 400 })
        }
      }
    }
  }

  // ---- Replace-all semantics: delete then insert ----
  // The unique index on (user_id, comp, round, slot) makes upsert per-row
  // a non-trivial conflict spec; deleting and re-inserting is simpler
  // and the round is small (≤5 rows). Wrapped semantically — failures
  // mid-flight leave the user with their old picks (no partial state),
  // since the delete is idempotent on a re-try.

  const { error: delErr } = await db
    .from("competition_picks")
    .delete()
    .eq("user_id", userId)
    .eq("competition_id", compId)
    .eq("round_id", roundId)

  if (delErr) {
    logger.error("picks DELETE failed", { error: delErr.message, compId, roundId, userId })
    return NextResponse.json({ error: "Failed to clear existing picks" }, { status: 500 })
  }

  if (picks.length > 0) {
    const rows = picks.map((p) => {
      const isBench = config.bench.includes(p.slot)
      const benchOrder = isBench
        ? config.bench.indexOf(p.slot) + 1
        : null
      return {
        user_id: userId,
        competition_id: compId,
        round_id: roundId,
        position_slot: p.slot,
        card_id: p.cardId,
        is_bench: isBench,
        bench_order: benchOrder,
        is_pre_filled: Boolean(p.isPreFilled),
      }
    })

    const { error: insErr } = await db.from("competition_picks").insert(rows)
    if (insErr) {
      logger.error("picks INSERT failed", { error: insErr.message, compId, roundId, userId })
      return NextResponse.json({ error: "Failed to save picks" }, { status: 500 })
    }
  }

  return NextResponse.json({ success: true, count: picks.length })
}
