import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { getPlayerById } from "@/data/players"
import { getCurrentRound } from "@/lib/competition-rounds"
import { pickBestForComp, getPickConfig } from "@/lib/competition-heuristic"
import type { PlayerCard } from "@/types"

// POST /api/picks/prefill
//
// Seeds the user's first-round picks for the 5 active stat competitions
// using the pre-fill heuristic. Called from the pack-open flow after
// mint completes — the user's inventory exists, so we run
// pickBestForComp per comp and insert the picks.
//
// Idempotent: uses ON CONFLICT DO NOTHING via the unique index on
// (user_id, comp_id, round_id, slot). A re-run preserves any picks the
// user has already customized. Safe to call multiple times.
//
// Vicente's is intentionally skipped — that comp is user-driven from
// pack-open onward.
//
// Body: { userId }
// Response: { success: true, prefilled: { [compId]: count } }

const STAT_COMPS = [
  "wc2026-cristianos",
  "wc2026-lionels",
  "wc2026-sergios",
  "wc2026-ngolos",
  "wc2026-thibauts",
] as const

const SLOT_NAMES = ["pick_1", "pick_2", "pick_3"] as const
const BENCH_NAMES = ["bench_1", "bench_2"] as const

interface CardRow {
  id: string
  player_id: string
  mint_number: number
  is_listed: boolean
  list_price: number | null
  acquired_at: string
}

export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
  }

  let body: { userId?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const { userId } = body
  if (!userId) {
    return NextResponse.json({ error: "userId required" }, { status: 400 })
  }

  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }
  }

  // Load the user's inventory and project to PlayerCard shape so the
  // heuristic can rank.
  const { data: dbCards, error: cardsErr } = await db
    .from("player_cards")
    .select("id, player_id, mint_number, is_listed, list_price, acquired_at")
    .eq("owner_id", userId)

  if (cardsErr) {
    logger.error("prefill: cards fetch failed", { error: cardsErr.message, userId })
    return NextResponse.json({ error: "Failed to load inventory" }, { status: 500 })
  }

  const inventory: PlayerCard[] = ((dbCards as CardRow[] | null) ?? [])
    .map((c): PlayerCard | null => {
      const player = getPlayerById(c.player_id)
      if (!player) return null
      return {
        id: c.id,
        playerId: c.player_id,
        player,
        mintNumber: c.mint_number,
        ownerId: userId,
        isListed: c.is_listed,
        listPrice: c.list_price,
        acquiredAt: new Date(c.acquired_at),
      }
    })
    .filter((c): c is PlayerCard => c !== null)

  if (inventory.length === 0) {
    return NextResponse.json({ success: true, prefilled: {}, note: "no inventory yet" })
  }

  // Run the heuristic per comp + insert what fits in the next unlocked
  // round. A comp with no available unlocked round (post-tournament,
  // unlikely during WC) is skipped.

  const prefilledCounts: Record<string, number> = {}
  const failures: string[] = []

  for (const compId of STAT_COMPS) {
    const config = getPickConfig(compId)
    if (!config) continue  // defensive — shouldn't happen for stat comps

    const round = await getCurrentRound(compId)
    if (!round) {
      logger.warn("prefill: no current round for comp", { compId })
      prefilledCounts[compId] = 0
      continue
    }

    const result = pickBestForComp(inventory, compId)
    if (!result) {
      // Vicente's or placeholder — heuristic returns null. Should not
      // happen for STAT_COMPS but defensive.
      prefilledCounts[compId] = 0
      continue
    }

    const rows = [
      ...result.starters.map((card, i) => ({
        user_id: userId,
        competition_id: compId,
        round_id: round.id,
        position_slot: SLOT_NAMES[i],
        card_id: card.id,
        is_bench: false,
        bench_order: null as number | null,
        is_pre_filled: true,
      })),
      ...result.bench.map((card, i) => ({
        user_id: userId,
        competition_id: compId,
        round_id: round.id,
        position_slot: BENCH_NAMES[i],
        card_id: card.id,
        is_bench: true,
        bench_order: i + 1,
        is_pre_filled: true,
      })),
    ]

    if (rows.length === 0) {
      prefilledCounts[compId] = 0
      continue
    }

    // ON CONFLICT DO NOTHING preserves any picks the user has already
    // customized. The unique index on (user_id, comp_id, round_id, slot)
    // dedupes per-slot.
    const { error: insErr, count } = await db
      .from("competition_picks")
      .upsert(rows, {
        onConflict: "user_id,competition_id,round_id,position_slot",
        ignoreDuplicates: true,
        count: "exact",
      })

    if (insErr) {
      logger.error("prefill: insert failed", { compId, error: insErr.message })
      failures.push(compId)
      prefilledCounts[compId] = 0
      continue
    }

    prefilledCounts[compId] = count ?? rows.length
    logger.info("prefill: seeded picks", {
      compId,
      roundId: round.id,
      count: count ?? rows.length,
      slots: config.starters + config.bench,
    })
  }

  if (failures.length > 0) {
    return NextResponse.json(
      { success: false, prefilled: prefilledCounts, failures },
      { status: 207 },  // 207 Multi-Status — partial success
    )
  }

  return NextResponse.json({ success: true, prefilled: prefilledCounts })
}
