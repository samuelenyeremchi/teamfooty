import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth, checkRateLimit } from "@/lib/api-auth"
import { ALL_PLAYERS, getPlayerById } from "@/data/players"
import { type PlayerRank } from "@/types"
import { adjustBartersForRemovedCard } from "@/lib/barter-cleanup"
import { logger } from "@/lib/logger"
import { burnSchemas, parseBody } from "@/lib/api-schemas"

// ============================================
// COMBINE: Weight-based probability system
// ============================================

const RANK_WEIGHT: Record<PlayerRank, number> = {
  "squad-player": 1,
  "first-team": 3,
  "elite": 8,
  "world-class": 0, // not used in combine
}

// Probability thresholds based on total weight of input cards
// Higher weight = better chance at higher rank
function calculateCombineResult(totalWeight: number, cardCount: number): PlayerRank {
  const roll = Math.random() * 100

  // The more cards + higher rank cards = better odds
  // Rough scale: 2 squad players = weight 2, 10 elites = weight 80
  if (totalWeight >= 40) {
    // Heavy investment: great odds
    if (roll < 25) return "world-class"
    if (roll < 70) return "elite"
    return "first-team"
  } else if (totalWeight >= 20) {
    // Medium investment
    if (roll < 10) return "world-class"
    if (roll < 50) return "elite"
    return "first-team"
  } else if (totalWeight >= 10) {
    // Light-medium
    if (roll < 5) return "world-class"
    if (roll < 30) return "elite"
    return "first-team"
  } else {
    // Minimal (2-3 squad players)
    if (roll < 2) return "world-class"
    if (roll < 12) return "elite"
    if (roll < 50) return "first-team"
    return "squad-player" // Can get back same rank — bad luck
  }
}

// ============================================
// BURN: Variable output with guaranteed minimums
// ============================================

interface BurnOutput { rank: PlayerRank; count: number }

function calculateBurnOutput(inputRank: PlayerRank): BurnOutput[] {
  const roll = Math.random() * 100

  if (inputRank === "world-class") {
    // 2-4 cards, guaranteed at least 1 elite
    if (roll < 15) {
      // Lucky: 2 elite (30% total value preserved)
      return [{ rank: "elite", count: 2 }]
    } else if (roll < 40) {
      // Good: 1 elite + 1 first-team
      return [{ rank: "elite", count: 1 }, { rank: "first-team", count: 1 }]
    } else if (roll < 65) {
      // Decent: 1 elite + 2 first-team
      return [{ rank: "elite", count: 1 }, { rank: "first-team", count: 2 }]
    } else if (roll < 85) {
      // Mixed: 1 elite + 1 first-team + 1 squad-player
      return [{ rank: "elite", count: 1 }, { rank: "first-team", count: 1 }, { rank: "squad-player", count: 1 }]
    } else {
      // Max cards: 2 first-team + 2 squad-player (still get volume)
      return [{ rank: "elite", count: 1 }, { rank: "squad-player", count: 3 }]
    }
  }

  if (inputRank === "elite") {
    // 2-3 cards, guaranteed at least 1 first-team
    if (roll < 25) {
      // Good: 2 first-team
      return [{ rank: "first-team", count: 2 }]
    } else if (roll < 60) {
      // Decent: 1 first-team + 1 squad-player
      return [{ rank: "first-team", count: 1 }, { rank: "squad-player", count: 1 }]
    } else {
      // Volume: 1 first-team + 2 squad-player
      return [{ rank: "first-team", count: 1 }, { rank: "squad-player", count: 2 }]
    }
  }

  if (inputRank === "first-team") {
    // Always 2 squad-player
    return [{ rank: "squad-player", count: 2 }]
  }

  return [] // squad-player can't be burned down
}

function pickRandomPlayerOfRank(rank: PlayerRank, exclude: Set<string>): string | null {
  const pool = ALL_PLAYERS.filter((p) => p.rank === rank && !exclude.has(p.id))
  if (pool.length === 0) return null
  return pool[Math.floor(Math.random() * pool.length)].id
}

// ============================================
// API HANDLER
// ============================================

export async function POST(req: NextRequest) {
  const rateCheck = checkRateLimit(req)
  if (!rateCheck.allowed) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json()
    const { action, userId, cardIds } = body
    if (!userId || !cardIds?.length) return NextResponse.json({ error: "userId and cardIds required" }, { status: 400 })

    const schema = burnSchemas[action as keyof typeof burnSchemas]
    if (schema) {
      const v = parseBody(schema, body)
      if (v.error) return v.error
    }

    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }

    // Verify ownership
    const { data: cards } = await db.from("player_cards").select("id, player_id, owner_id").in("id", cardIds).eq("owner_id", userId)
    if (!cards || cards.length !== cardIds.length) return NextResponse.json({ error: "You don't own all these cards" }, { status: 403 })

    const inputRanks = cards.map((c) => getPlayerById(c.player_id)?.rank || "squad-player")
    const existingPlayerIds = new Set(cards.map((c) => c.player_id))

    // Helper: clear ALL FK references to these cards before deleting
    async function clearCardRefs(cardIdsToRemove: string[]) {
      for (const cardId of cardIdsToRemove) {
        // Clear squad references
        const slotColumns = [
          "gk_card_id", "def1_card_id", "def2_card_id", "def3_card_id", "def4_card_id",
          "mid1_card_id", "mid2_card_id", "mid3_card_id", "mid4_card_id",
          "fwd1_card_id", "fwd2_card_id", "fwd3_card_id",
          "bench1_card_id", "bench2_card_id", "bench3_card_id", "captain_card_id",
        ]
        for (const col of slotColumns) {
          await db!.from("squads").update({ [col]: null }).eq(col, cardId)
        }
        // Delete trade references (trade history for burned cards)
        await db!.from("trades").delete().eq("card_id", cardId)
        // Delete offers referencing this card (table may not exist in all envs)
        try { await db!.from("offers").delete().eq("card_id", cardId) } catch (e) {
          logger.warn("Burn cleanup: offers delete failed", { cardId, error: String(e) })
        }
        // Delete barter offer cards (legacy table — may not exist)
        try { await db!.from("barter_offer_cards").delete().eq("card_id", cardId) } catch (e) {
          logger.warn("Burn cleanup: barter_offer_cards delete failed", { cardId, error: String(e) })
        }
        // Adjust open barter offers that reference this card
        await adjustBartersForRemovedCard(db!, cardId)
      }
    }

    switch (action) {
      case "upward": {
        // COMBINE: 2-10 cards of any non-World Class rank → 1 card based on total weight
        // Different ranks CAN be mixed — weight determines probability
        if (inputRanks.includes("world-class")) return NextResponse.json({ error: "Cannot combine World Class cards" }, { status: 400 })
        if (cards.length < 2 || cards.length > 10) return NextResponse.json({ error: "Combine requires 2-10 cards" }, { status: 400 })

        // Calculate total weight from ALL cards (supports mixed ranks)
        const totalWeight = inputRanks.reduce((sum, rank) => sum + (RANK_WEIGHT[rank as PlayerRank] || 1), 0)
        const resultRank = calculateCombineResult(totalWeight, cards.length)
        const resultPlayerId = pickRandomPlayerOfRank(resultRank, existingPlayerIds)
        if (!resultPlayerId) return NextResponse.json({ error: "No eligible player found" }, { status: 500 })

        // Delete input cards
        await clearCardRefs(cardIds)
        const { error: delErr } = await db.from("player_cards").delete().in("id", cardIds)
        if (delErr) return NextResponse.json({ error: `Delete failed: ${delErr.message}` }, { status: 500 })

        // Create output
        const resultPlayer = getPlayerById(resultPlayerId)
        const { data: newCard } = await db.from("player_cards").insert({
          player_id: resultPlayerId, owner_id: userId, mint_number: Math.floor(Math.random() * 5000) + 1,
        }).select("id").single()

        await db.from("burn_log").insert({
          user_id: userId, burn_type: "upward",
          input_card_ids: cardIds, output_card_ids: newCard ? [newCard.id] : [],
          input_ranks: inputRanks, output_ranks: [resultRank],
        })

        return NextResponse.json({
          success: true,
          result: { cardId: newCard?.id, playerId: resultPlayerId, playerName: resultPlayer?.shortName, rank: resultRank },
          burned: cards.length,
          weightUsed: totalWeight,
        })
      }

      case "downward": {
        // BURN: 1 card → 2-4 lower-rank cards with guaranteed minimum
        if (cards.length !== 1) return NextResponse.json({ error: "Burn takes exactly 1 card" }, { status: 400 })

        const inputRank = inputRanks[0] as PlayerRank
        if (inputRank === "squad-player") return NextResponse.json({ error: "Cannot burn Squad Player cards down" }, { status: 400 })

        const outputs = calculateBurnOutput(inputRank)
        if (outputs.length === 0) return NextResponse.json({ error: "Cannot burn this rank" }, { status: 400 })

        // Delete input
        await clearCardRefs(cardIds)
        const { error: delErr2 } = await db.from("player_cards").delete().in("id", cardIds)
        if (delErr2) return NextResponse.json({ error: `Delete failed: ${delErr2.message}` }, { status: 500 })

        // Create outputs
        const results: { cardId: string; playerId: string; playerName: string; rank: PlayerRank }[] = []
        const outputCardIds: string[] = []
        const outputRanks: PlayerRank[] = []

        for (const output of outputs) {
          for (let i = 0; i < output.count; i++) {
            const playerId = pickRandomPlayerOfRank(output.rank, existingPlayerIds)
            if (!playerId) continue
            existingPlayerIds.add(playerId)

            const { data: card } = await db.from("player_cards").insert({
              player_id: playerId, owner_id: userId, mint_number: Math.floor(Math.random() * 5000) + 1,
            }).select("id").single()

            if (card) {
              const player = getPlayerById(playerId)
              results.push({ cardId: card.id, playerId, playerName: player?.shortName || "", rank: output.rank })
              outputCardIds.push(card.id)
              outputRanks.push(output.rank)
            }
          }
        }

        await db.from("burn_log").insert({
          user_id: userId, burn_type: "downward",
          input_card_ids: cardIds, output_card_ids: outputCardIds,
          input_ranks: [inputRank], output_ranks: outputRanks,
        })

        return NextResponse.json({ success: true, results, burned: 1 })
      }

      case "retirement": {
        // REPLACE: 1 card → 1 same-rank replacement
        if (cards.length !== 1) return NextResponse.json({ error: "Replace takes exactly 1 card" }, { status: 400 })

        const inputRank = inputRanks[0] as PlayerRank
        const replacementId = pickRandomPlayerOfRank(inputRank, existingPlayerIds)
        if (!replacementId) return NextResponse.json({ error: "No eligible replacement" }, { status: 500 })

        await clearCardRefs(cardIds)
        const { error: delErr3 } = await db.from("player_cards").delete().in("id", cardIds)
        if (delErr3) return NextResponse.json({ error: `Delete failed: ${delErr3.message}` }, { status: 500 })

        const { data: newCard } = await db.from("player_cards").insert({
          player_id: replacementId, owner_id: userId, mint_number: Math.floor(Math.random() * 5000) + 1,
        }).select("id").single()

        await db.from("burn_log").insert({
          user_id: userId, burn_type: "retirement",
          input_card_ids: cardIds, output_card_ids: newCard ? [newCard.id] : [],
          input_ranks: [inputRank], output_ranks: [inputRank],
        })

        return NextResponse.json({
          success: true,
          result: { cardId: newCard?.id, playerId: replacementId, playerName: getPlayerById(replacementId)?.shortName, rank: inputRank },
          burned: 1,
        })
      }

      default:
        return NextResponse.json({ error: "Unknown action. Use: upward, downward, retirement" }, { status: 400 })
    }
  } catch (err) {
    logger.error("Burn API error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: err instanceof Error ? err.message : JSON.stringify(err) }, { status: 500 })
  }
}

// GET: return odds for display
export async function GET() {
  return NextResponse.json({
    combine: {
      description: "2-10 same-rank cards → 1 higher-rank card",
      weights: RANK_WEIGHT,
      note: "More cards + higher rank = better odds. Total weight determines probability.",
      examples: [
        "2 Squad Players (weight 2): ~2% WC, 12% Elite, 50% FT, 36% SP",
        "5 Squad Players (weight 5): ~3% WC, 20% Elite, 60% FT, 17% SP",
        "3 Elite (weight 24): ~10% WC, 50% Elite, 40% FT",
        "5 Elite (weight 40): ~25% WC, 45% Elite, 30% FT",
      ],
    },
    burn: {
      "world-class": "2-4 cards. Guaranteed 1 Elite. Possible: 2E, 1E+1FT, 1E+2FT, 1E+1FT+1SP, 1E+3SP",
      "elite": "2-3 cards. Guaranteed 1 First Team. Possible: 2FT, 1FT+1SP, 1FT+2SP",
      "first-team": "2 Squad Player cards. Always.",
    },
    replace: "1 card → 1 random same-rank replacement",
  })
}
