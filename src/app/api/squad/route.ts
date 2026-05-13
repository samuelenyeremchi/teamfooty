import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { ALL_PLAYERS } from "@/data/players"
import { grantAchievement } from "@/lib/achievements"
import {
  getFormation,
  getStarterSlots,
  ALL_OUTFIELD_SLOTS,
  FORMATION_IDS,
} from "@/lib/formations"

// Default competition users play in during Season Zero. S26/27 will
// accept other values (EPL, La Liga, UCL, etc.); for now we validate
// against this allowlist to fail fast if the client sends junk.
const ALLOWED_COMPETITIONS = new Set(["wc2026"])
const DEFAULT_COMPETITION = "wc2026"

// POST /api/squad — save squad for any supported formation.
// Allows partial squads (users build incrementally) but every populated
// slot must match its required position, no card can appear twice, and the
// captain must be assigned to one of the 8 starter slots for the chosen
// formation. Slots not used by the formation must be null.
export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json()
    const { userId, squad } = body
    if (!userId || !squad) return NextResponse.json({ error: "userId and squad required" }, { status: 400 })

    // Which competition this squad belongs to. Client defaults to wc2026;
    // S26/27 flips when we add more competitions + a client picker.
    const competitionId: string = (squad.competitionId as string) || DEFAULT_COMPETITION
    if (!ALLOWED_COMPETITIONS.has(competitionId)) {
      return NextResponse.json(
        { error: `Unknown competitionId "${competitionId}"` },
        { status: 400 },
      )
    }

    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }

    const formationId: string = squad.formationId || "1-3-3-1"
    const formation = getFormation(formationId)
    if (!formation) {
      return NextResponse.json(
        { error: `Unknown formationId "${formationId}". Supported: ${FORMATION_IDS.join(", ")}` },
        { status: 400 },
      )
    }

    // Starter slots this formation actually uses (+ their required position).
    const starterSlots = getStarterSlots(formation)
    const starterSlotKeys = new Set(starterSlots.map((s) => s.slot))

    // Any outfield slot NOT in starterSlotKeys must be null for this formation.
    for (const slot of ALL_OUTFIELD_SLOTS) {
      if (!starterSlotKeys.has(slot) && squad[slot]) {
        return NextResponse.json(
          { error: `Slot ${slot} is not used in ${formationId}` },
          { status: 400 },
        )
      }
    }

    // Collect starter card IDs in the formation's slot order.
    const starterCardIds = starterSlots.map(({ slot }) => (squad[slot] as string | null) || null)
    const benchCardIds: (string | null)[] = Array.isArray(squad.bench)
      ? (squad.bench as (string | null)[]).slice(0, 3)
      : []
    const captainCardId: string | null = squad.captainCardId || null

    const allCardIds = [...starterCardIds, ...benchCardIds, captainCardId].filter((v): v is string => Boolean(v))

    // Duplicate detection — any single card can only appear once across starters + bench.
    const seen = new Set<string>()
    for (const id of [...starterCardIds, ...benchCardIds].filter((v): v is string => Boolean(v))) {
      if (seen.has(id)) {
        return NextResponse.json({ error: "A card cannot appear in more than one slot" }, { status: 400 })
      }
      seen.add(id)
    }

    if (allCardIds.length > 0) {
      const { data: ownedCards } = await db
        .from("player_cards")
        .select("id, player_id")
        .eq("owner_id", userId)
        .in("id", allCardIds)

      const ownedMap = new Map((ownedCards || []).map((c) => [c.id as string, c.player_id as string]))
      const unowned = allCardIds.filter((id) => !ownedMap.has(id))
      if (unowned.length > 0) {
        return NextResponse.json({ error: `You don't own ${unowned.length} of the selected cards` }, { status: 403 })
      }

      const playerPos = new Map(ALL_PLAYERS.map((p) => [p.id, p.position]))

      // Every populated starter slot must match its required position.
      for (const { slot, position } of starterSlots) {
        const cardId = squad[slot] as string | undefined
        if (!cardId) continue
        const playerId = ownedMap.get(cardId)
        const pos = playerId ? playerPos.get(playerId) : undefined
        if (!pos) {
          return NextResponse.json({ error: `Slot ${slot}: card has no known position` }, { status: 400 })
        }
        if (pos !== position) {
          return NextResponse.json({ error: `Slot ${slot} requires ${position}, got ${pos}` }, { status: 400 })
        }
      }

      // Captain must be one of the starter cards for this formation.
      if (captainCardId) {
        const starterIdSet = new Set(starterCardIds.filter((v): v is string => Boolean(v)))
        if (!starterIdSet.has(captainCardId)) {
          return NextResponse.json({ error: "Captain must be assigned to a starter slot" }, { status: 400 })
        }
      }
    }

    // Persist. Null out every slot not used by this formation so switching
    // formations doesn't leave stale card references behind.
    await db.from("squads").upsert({
      user_id: userId,
      competition_id: competitionId,
      formation_id: formationId,
      gk_card_id: squad.gk || null,
      def1_card_id: starterSlotKeys.has("def1") ? (squad.def1 || null) : null,
      def2_card_id: starterSlotKeys.has("def2") ? (squad.def2 || null) : null,
      def3_card_id: starterSlotKeys.has("def3") ? (squad.def3 || null) : null,
      def4_card_id: starterSlotKeys.has("def4") ? (squad.def4 || null) : null,
      mid1_card_id: starterSlotKeys.has("mid1") ? (squad.mid1 || null) : null,
      mid2_card_id: starterSlotKeys.has("mid2") ? (squad.mid2 || null) : null,
      mid3_card_id: starterSlotKeys.has("mid3") ? (squad.mid3 || null) : null,
      mid4_card_id: starterSlotKeys.has("mid4") ? (squad.mid4 || null) : null,
      fwd1_card_id: starterSlotKeys.has("fwd1") ? (squad.fwd1 || null) : null,
      fwd2_card_id: starterSlotKeys.has("fwd2") ? (squad.fwd2 || null) : null,
      fwd3_card_id: starterSlotKeys.has("fwd3") ? (squad.fwd3 || null) : null,
      bench1_card_id: benchCardIds[0] || null,
      bench2_card_id: benchCardIds[1] || null,
      bench3_card_id: benchCardIds[2] || null,
      captain_card_id: captainCardId,
    }, { onConflict: "user_id,competition_id" })

    // first_squad achievement: idempotent across all subsequent
    // saves, so re-firing on every save is safe. Fires regardless
    // of which comp's squad got saved — the achievement is "you
    // built a squad at all", not "you finished all six."
    await grantAchievement(userId, "first_squad").catch((err) => {
      logger.warn("first_squad achievement grant failed", { userId, error: String(err) })
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    logger.error("Squad save error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: err instanceof Error ? err.message : JSON.stringify(err) }, { status: 500 })
  }
}
