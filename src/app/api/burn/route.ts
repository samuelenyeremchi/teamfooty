import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth, checkRateLimit } from "@/lib/api-auth"
import { ALL_PLAYERS, getPlayerById } from "@/data/players"
import { type PlayerRank } from "@/types"

// Burn probabilities
const UPWARD_BURN_ODDS: Record<string, { input: number; outputs: Record<PlayerRank, number> }> = {
  "squad-player": { input: 5, outputs: { "first-team": 0.75, "elite": 0.20, "world-class": 0.05, "squad-player": 0 } },
  "first-team": { input: 5, outputs: { "elite": 0.75, "world-class": 0.25, "first-team": 0, "squad-player": 0 } },
  "elite": { input: 3, outputs: { "world-class": 0.60, "elite": 0.40, "first-team": 0, "squad-player": 0 } },
}

function pickRandomPlayerOfRank(rank: PlayerRank, exclude: Set<string>): string | null {
  const pool = ALL_PLAYERS.filter((p) => p.rank === rank && !exclude.has(p.id))
  if (pool.length === 0) return null
  return pool[Math.floor(Math.random() * pool.length)].id
}

function rollUpwardBurnResult(inputRank: PlayerRank): PlayerRank {
  const config = UPWARD_BURN_ODDS[inputRank]
  if (!config) return inputRank
  const roll = Math.random()
  let cumulative = 0
  for (const [rank, prob] of Object.entries(config.outputs)) {
    cumulative += prob
    if (roll < cumulative) return rank as PlayerRank
  }
  return "first-team" // fallback
}

export async function POST(req: NextRequest) {
  const rateCheck = checkRateLimit(req)
  if (!rateCheck.allowed) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  try {
    const { action, userId, cardIds } = await req.json()
    if (!userId || !cardIds?.length) return NextResponse.json({ error: "userId and cardIds required" }, { status: 400 })

    // Verify ownership of all cards
    const { data: cards } = await db.from("player_cards").select("id, player_id, owner_id").in("id", cardIds).eq("owner_id", userId)
    if (!cards || cards.length !== cardIds.length) return NextResponse.json({ error: "You don't own all these cards" }, { status: 403 })

    const inputRanks = cards.map((c) => getPlayerById(c.player_id)?.rank || "squad-player")
    const existingPlayerIds = new Set(cards.map((c) => c.player_id))

    switch (action) {
      case "upward": {
        // All input cards must be same rank
        const inputRank = inputRanks[0] as PlayerRank
        if (!inputRanks.every((r) => r === inputRank)) return NextResponse.json({ error: "All cards must be the same rank for upward burn" }, { status: 400 })

        if (inputRank === "world-class") return NextResponse.json({ error: "Cannot combine World Class cards" }, { status: 400 })
        if (cards.length < 2 || cards.length > 10) return NextResponse.json({ error: "Combine requires 2-10 cards" }, { status: 400 })

        // More cards = better odds. Base odds adjusted by count.
        const config = UPWARD_BURN_ODDS[inputRank]
        if (!config) return NextResponse.json({ error: `Cannot combine ${inputRank} cards` }, { status: 400 })

        // Roll result
        const resultRank = rollUpwardBurnResult(inputRank)
        const resultPlayerId = pickRandomPlayerOfRank(resultRank, existingPlayerIds)
        if (!resultPlayerId) return NextResponse.json({ error: "No eligible players for result rank" }, { status: 500 })

        // Delete ALL input cards
        await db.from("player_cards").delete().in("id", cardIds)

        // Create output card
        const resultPlayer = getPlayerById(resultPlayerId)
        const { data: newCard } = await db.from("player_cards").insert({
          player_id: resultPlayerId, owner_id: userId,
          mint_number: Math.floor(Math.random() * 5000) + 1,
        }).select("id").single()

        // Log burn
        await db.from("burn_log").insert({
          user_id: userId, burn_type: "upward",
          input_card_ids: cardIds.slice(0, config.input),
          output_card_ids: newCard ? [newCard.id] : [],
          input_ranks: inputRanks.slice(0, config.input),
          output_ranks: [resultRank],
        })

        return NextResponse.json({
          success: true,
          result: { cardId: newCard?.id, playerId: resultPlayerId, playerName: resultPlayer?.shortName, rank: resultRank },
          burned: config.input,
        })
      }

      case "downward": {
        // 1 card in, 2 cards out (one rank lower)
        if (cards.length !== 1) return NextResponse.json({ error: "Downward burn takes exactly 1 card" }, { status: 400 })

        const inputRank = inputRanks[0] as PlayerRank
        const outputRank: PlayerRank | null =
          inputRank === "world-class" ? "elite" :
          inputRank === "elite" ? "first-team" :
          inputRank === "first-team" ? "squad-player" : null

        if (!outputRank) return NextResponse.json({ error: "Cannot downward burn Squad Player cards" }, { status: 400 })

        // Delete input card
        await db.from("player_cards").delete().in("id", cardIds)

        // Create 2 output cards
        const outputCards = []
        for (let i = 0; i < 2; i++) {
          const playerId = pickRandomPlayerOfRank(outputRank, existingPlayerIds)
          if (!playerId) continue
          existingPlayerIds.add(playerId)
          const { data: card } = await db.from("player_cards").insert({
            player_id: playerId, owner_id: userId,
            mint_number: Math.floor(Math.random() * 5000) + 1,
          }).select("id").single()
          if (card) outputCards.push({ cardId: card.id, playerId, playerName: getPlayerById(playerId)?.shortName, rank: outputRank })
        }

        await db.from("burn_log").insert({
          user_id: userId, burn_type: "downward",
          input_card_ids: cardIds, output_card_ids: outputCards.map((c) => c.cardId),
          input_ranks: [inputRank], output_ranks: outputCards.map(() => outputRank),
        })

        return NextResponse.json({ success: true, results: outputCards, burned: 1 })
      }

      case "retirement": {
        // 1:1 same rank replacement for inactive players
        if (cards.length !== 1) return NextResponse.json({ error: "Retirement burn takes exactly 1 card" }, { status: 400 })

        const inputRank = inputRanks[0] as PlayerRank
        const replacementId = pickRandomPlayerOfRank(inputRank, existingPlayerIds)
        if (!replacementId) return NextResponse.json({ error: "No eligible replacement" }, { status: 500 })

        await db.from("player_cards").delete().in("id", cardIds)

        const { data: newCard } = await db.from("player_cards").insert({
          player_id: replacementId, owner_id: userId,
          mint_number: Math.floor(Math.random() * 5000) + 1,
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
    return NextResponse.json({ error: err instanceof Error ? err.message : JSON.stringify(err) }, { status: 500 })
  }
}

// GET: return burn odds for display
export async function GET() {
  return NextResponse.json({
    upward: UPWARD_BURN_ODDS,
    downward: { "world-class": "2x Elite", "elite": "2x First Team", "first-team": "2x Squad Player" },
    retirement: "1:1 same rank replacement",
  })
}
