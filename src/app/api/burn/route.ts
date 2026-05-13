import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { ALL_PLAYERS, getPlayerById } from "@/data/players"
import { type PlayerRank } from "@/types"
import { adjustBartersForRemovedCard } from "@/lib/barter-cleanup"
import { getActiveBurnState } from "@/lib/burn"
import { consumeTickets } from "@/lib/tickets"
import { TICKET_WEIGHT, type TicketTier } from "@/lib/tf-display"
import { logger } from "@/lib/logger"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"
import { burnSchemas, parseBody } from "@/lib/api-schemas"
import { grantAchievement } from "@/lib/achievements"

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
function calculateCombineResult(totalWeight: number, _cardCount: number): PlayerRank {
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

/** Pick a random player at the given rank, optionally restricted to
 *  players whose nationality (ISO alpha-2) is in `advancingIso`. The
 *  filter is applied unconditionally during practice / live-tourney
 *  knockouts so reward cards always come from teams still in the
 *  bracket — the canonical post-group-stage burn rule.
 *
 *  Falls back to "any rank in advancing" if the rolled rank is empty
 *  in the advancing pool (rare but possible at the SF/F stage when
 *  only 2-4 teams remain). Returns null only when even the wide pool
 *  is empty. */
function pickRandomPlayerOfRank(
  rank: PlayerRank,
  exclude: Set<string>,
  advancingIso: Set<string> | null,
): string | null {
  const matchesAdvancing = (nat: string) => !advancingIso || advancingIso.has(nat)
  const primary = ALL_PLAYERS.filter(
    (p) => p.rank === rank && !exclude.has(p.id) && matchesAdvancing(p.nationalityCode),
  )
  if (primary.length > 0) return primary[Math.floor(Math.random() * primary.length)].id
  // Late-tournament fallback — advancing pool has no card of this
  // rank. Open the filter to any rank within advancing.
  if (advancingIso) {
    const fallback = ALL_PLAYERS.filter(
      (p) => !exclude.has(p.id) && advancingIso.has(p.nationalityCode),
    )
    if (fallback.length > 0) return fallback[Math.floor(Math.random() * fallback.length)].id
  }
  return null
}

// ============================================
// API HANDLER
// ============================================

export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "trade")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json()
    const { action, userId } = body
    // `cardIds` defaults to [] (combine can run on tickets only).
    // `tickets` is { wood?, bronze?, silver? } counts — undefined or
    // empty means "no tickets in this combine".
    const cardIds: string[] = Array.isArray(body?.cardIds) ? body.cardIds : []
    const tickets: Partial<Record<TicketTier, number>> =
      body?.tickets && typeof body.tickets === "object" ? body.tickets : {}
    const ticketsTotal =
      (tickets.wood ?? 0) + (tickets.bronze ?? 0) + (tickets.silver ?? 0)

    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

    // Downward + retirement still require an owned card. Only upward
    // accepts the all-tickets path.
    if (action !== "upward" && cardIds.length === 0) {
      return NextResponse.json({ error: "cardIds required" }, { status: 400 })
    }
    if (action === "upward" && cardIds.length === 0 && ticketsTotal === 0) {
      return NextResponse.json({ error: "Provide cards or tickets to combine" }, { status: 400 })
    }

    const schema = burnSchemas[action as keyof typeof burnSchemas]
    if (schema) {
      const v = parseBody(schema, body)
      if (v.error) return v.error
    }

    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }

    // Verify ownership — skipped entirely when no card IDs are
    // present (all-ticket upward combine). Empty cardIds returns
    // an empty array, which the downstream weight calc handles.
    const ownedCards = cardIds.length === 0
      ? []
      : (await db.from("player_cards").select("id, player_id, owner_id").in("id", cardIds).eq("owner_id", userId)).data
    const cards = ownedCards ?? []
    if (cards.length !== cardIds.length) return NextResponse.json({ error: "You don't own all these cards" }, { status: 403 })

    const inputRanks = cards.map((c) => getPlayerById(c.player_id)?.rank || "squad-player")
    const existingPlayerIds = new Set(cards.map((c) => c.player_id))

    // ---- Tournament-stage gate ----------------------------------
    //
    // Combine / Burn / Replace all unlock at the same point: end of
    // group stage. Before that the forge is read-only. Once unlocked,
    // every reward card must come from a team still in the
    // bracket — the canonical "fold dead-team cards into alive-team
    // cards" mechanic. The set updates after each KO round as more
    // teams eliminate.
    const burnState = await getActiveBurnState()
    if (!burnState) {
      return NextResponse.json({
        error: "Forge is locked. Combine / Burn / Replace unlock after the group stage ends.",
      }, { status: 403 })
    }
    const advancingIso = new Set<string>(burnState.state.advancingTeams)

    // Helper: clear ALL FK references to these cards before deleting (atomic via RPC)
    async function clearCardRefs(cardIdsToRemove: string[]) {
      // Use atomic RPC to clear squad slots, trades, offers in one transaction
      await db!.rpc("cleanup_card_refs", { p_card_ids: cardIdsToRemove })
      // Adjust open barter offers (application-level logic, not in RPC)
      for (const cardId of cardIdsToRemove) {
        await adjustBartersForRemovedCard(db!, cardId)
      }
    }

    switch (action) {
      case "upward": {
        // COMBINE: 2-10 inputs (cards + Forge tickets, any mix) →
        // 1 card based on total weight.
        //   - Cards: any non-World-Class rank, contributes weight
        //     per RANK_WEIGHT.
        //   - Tickets: wood/bronze/silver bought from /shop with
        //     $TF, contributes weight per TICKET_WEIGHT (1/3/8).
        //   - No World-Class ticket exists; Forge combine logic
        //     blocks WC card inputs (RANK_WEIGHT[world-class] = 0).
        if (inputRanks.includes("world-class")) return NextResponse.json({ error: "Cannot combine World Class cards" }, { status: 400 })

        const totalInputs = cards.length + ticketsTotal
        if (totalInputs < 2 || totalInputs > 10) {
          return NextResponse.json({ error: "Combine requires 2-10 inputs (cards + tickets)" }, { status: 400 })
        }

        // Card weight sum.
        const cardWeight = inputRanks.reduce(
          (sum, rank) => sum + (RANK_WEIGHT[rank as PlayerRank] || 1),
          0,
        )
        // Ticket weight sum — TICKET_WEIGHT maps tier → existing
        // RANK_WEIGHT-matching value so the probability thresholds
        // in calculateCombineResult treat ticket-only combines
        // identically to card-equivalent combines.
        const ticketWeight =
          (tickets.wood ?? 0) * TICKET_WEIGHT.wood
          + (tickets.bronze ?? 0) * TICKET_WEIGHT.bronze
          + (tickets.silver ?? 0) * TICKET_WEIGHT.silver
        const totalWeight = cardWeight + ticketWeight

        const resultRank = calculateCombineResult(totalWeight, totalInputs)
        const resultPlayerId = pickRandomPlayerOfRank(resultRank, existingPlayerIds, advancingIso)
        if (!resultPlayerId) return NextResponse.json({ error: "No eligible player found" }, { status: 500 })

        // Consume tickets BEFORE deleting cards — if ticket
        // consumption fails (somehow user has fewer than we
        // computed), we want to bail without touching the cards.
        if (ticketsTotal > 0) {
          const consume = await consumeTickets(userId, tickets)
          if (!consume.success) {
            return NextResponse.json({ error: consume.error || "Ticket consume failed" }, { status: 400 })
          }
        }

        // Delete input cards (no-op when only tickets used).
        if (cardIds.length > 0) {
          await clearCardRefs(cardIds)
          const { error: delErr } = await db.from("player_cards").delete().in("id", cardIds)
          if (delErr) return supabaseErrorResponse(delErr, "Burn upward delete failed", { userId })
        }

        // Create output
        const resultPlayer = getPlayerById(resultPlayerId)
        const { data: newCard } = await db.from("player_cards").insert({
          player_id: resultPlayerId, owner_id: userId, mint_number: Math.floor(Math.random() * 5000) + 1,
        }).select("id").single()

        // Ticket inputs aren't recorded in burn_log directly
        // (the table predates the ticket feature; input_card_ids
        // only carries owned-card UUIDs). For the audit trail, the
        // tf_transactions ledger has reason='forge_ticket:<tier>'
        // entries that pinpoint when tickets were bought, and the
        // forge_tickets row's quantity delta closes the loop on
        // consumption. A future migration can add burn_log.metadata
        // for first-class tracking.
        await db.from("burn_log").insert({
          user_id: userId, burn_type: "upward",
          input_card_ids: cardIds, output_card_ids: newCard ? [newCard.id] : [],
          input_ranks: inputRanks, output_ranks: [resultRank],
        })

        // first_forge achievement — fires on the first successful
        // combine. Idempotent ledger so retries don't re-credit.
        await grantAchievement(userId, "first_forge").catch((err) => {
          logger.warn("first_forge achievement grant failed", { userId, error: String(err) })
        })

        // Net card-count delta: deleted `cards.length`, minted 1.
        // Re-check collection milestones after the burn since the
        // count could now cross 10 or 22 down-or-up (rare upward,
        // but the idempotent ledger means firing both is harmless).
        const { count: postBurnCount } = await db
          .from("player_cards")
          .select("id", { count: "exact", head: true })
          .eq("owner_id", userId)
        const totalOwned = Number(postBurnCount ?? 0)
        if (totalOwned >= 10) {
          await grantAchievement(userId, "collection_10").catch(() => { /* noop */ })
        }
        if (totalOwned >= 22) {
          await grantAchievement(userId, "collection_22").catch(() => { /* noop */ })
        }

        return NextResponse.json({
          success: true,
          result: { cardId: newCard?.id, playerId: resultPlayerId, playerName: resultPlayer?.shortName, rank: resultRank },
          burned: cards.length,
          ticketsConsumed: ticketsTotal,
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
        if (delErr2) return supabaseErrorResponse(delErr2, "Burn downward delete failed", { userId })

        // Create outputs
        const results: { cardId: string; playerId: string; playerName: string; rank: PlayerRank }[] = []
        const outputCardIds: string[] = []
        const outputRanks: PlayerRank[] = []

        for (const output of outputs) {
          for (let i = 0; i < output.count; i++) {
            const playerId = pickRandomPlayerOfRank(output.rank, existingPlayerIds, advancingIso)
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

        const expectedCount = outputs.reduce((s, o) => s + o.count, 0)
        if (results.length < expectedCount) {
          logger.warn("Burn downward produced fewer cards than expected", {
            userId, expected: expectedCount, actual: results.length,
          })
        }

        return NextResponse.json({ success: true, results, burned: 1, expectedCards: expectedCount })
      }

      case "retirement": {
        // REPLACE: 1 card → 1 same-rank replacement
        if (cards.length !== 1) return NextResponse.json({ error: "Replace takes exactly 1 card" }, { status: 400 })

        const inputRank = inputRanks[0] as PlayerRank
        const replacementId = pickRandomPlayerOfRank(inputRank, existingPlayerIds, advancingIso)
        if (!replacementId) return NextResponse.json({ error: "No eligible replacement" }, { status: 500 })

        await clearCardRefs(cardIds)
        const { error: delErr3 } = await db.from("player_cards").delete().in("id", cardIds)
        if (delErr3) return supabaseErrorResponse(delErr3, "Burn retirement delete failed", { userId })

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
    return errorResponse(err, "Burn API error")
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
