import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { ALL_PLAYERS } from "@/data/players"
import { logger } from "@/lib/logger"
import { errorResponse } from "@/lib/api-errors"
import { requireAdmin } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"

// POST /api/admin/seed-bot-marketplace
//
// Populates DB-only mock activity so the marketplace + recent-trades
// rails aren't barren when real users first land on the app:
//
//   1. For each bot (users.is_bot = true), inserts ~11 player_cards
//      rows with random player_ids from ALL_PLAYERS. token_id stays
//      NULL because we're not minting on-chain — these cards exist
//      only for display + as trade history fodder. Bots never claim
//      or transfer on-chain so the missing on-chain state never bites.
//
//   2. Marks ~30% of bot cards as listed with random prices ($1-$25)
//      so the marketplace browse tab shows real activity from launch.
//
//   3. Inserts ~30 historical trade rows between bots so the
//      "Recent sales" UI has data.
//
// Idempotent: skips bots that already have cards (i.e. re-running
// after a first successful run is safe — won't duplicate). Skip the
// trade insert if the trades table already has bot-trade history.
//
// Auth: ADMIN_API_SECRET via `secret` in body. Rate-limited via the
// admin bucket.

export const maxDuration = 120

const CARDS_PER_BOT = 11
const LIST_PROBABILITY = 0.3
const TARGET_TRADES = 30

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

function randomPrice(): number {
  // Skewed toward lower prices — most listings are cheap rotation
  // cards, with the occasional star card going for more.
  const r = Math.random()
  if (r < 0.6) return Math.round((1 + Math.random() * 4) * 100) / 100
  if (r < 0.9) return Math.round((5 + Math.random() * 10) * 100) / 100
  return Math.round((15 + Math.random() * 35) * 100) / 100
}

export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  const body = await req.json().catch(() => ({ secret: "" }))

  return requireAdmin({ req, endpoint: "/api/admin/seed-bot-marketplace", body }, async () => {
    const db = getServiceClient()
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    if (ALL_PLAYERS.length === 0) {
      return NextResponse.json({ error: "ALL_PLAYERS empty — re-run seed:api-football" }, { status: 500 })
    }

    // 1. Fetch all bots
    const { data: bots, error: botsErr } = await db
      .from("users")
      .select("id, display_name")
      .eq("is_bot", true)
    if (botsErr) return errorResponse(botsErr, "fetch bots")
    if (!bots || bots.length === 0) {
      return NextResponse.json({
        ok: false,
        message: "no bot users found — run migration 063 first to seed bot managers",
      })
    }

    // 2. Per-bot: skip if it already has cards, otherwise insert N random cards
    let botsWithCards = 0
    let cardsCreated = 0
    let listingsCreated = 0
    const allBotCards: { id: string; owner_id: string; player_id: string }[] = []

    for (const bot of bots) {
      const { count: existing } = await db
        .from("player_cards")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", bot.id)
      if ((existing ?? 0) > 0) {
        // Bot already has cards — pull them so we can use for trade insertion
        const { data: existingCards } = await db
          .from("player_cards")
          .select("id, owner_id, player_id")
          .eq("owner_id", bot.id)
        if (existingCards) allBotCards.push(...existingCards)
        continue
      }

      // Insert N random cards for this bot
      const cardRows = Array.from({ length: CARDS_PER_BOT }, (_, idx) => {
        const player = pick(ALL_PLAYERS)
        return {
          player_id: player.id,
          owner_id: bot.id,
          mint_number: idx + 1,
          // token_id intentionally NULL — these aren't on-chain
          is_listed: Math.random() < LIST_PROBABILITY,
          list_price: Math.random() < LIST_PROBABILITY ? randomPrice() : null,
          acquired_at: new Date(Date.now() - Math.random() * 7 * 86400 * 1000).toISOString(),
        }
      })
      // Resolve is_listed + list_price symmetry: if listed, must have price; if not, no price
      for (const row of cardRows) {
        if (row.is_listed && row.list_price === null) row.list_price = randomPrice()
        if (!row.is_listed) row.list_price = null
      }

      const { data: inserted, error: insErr } = await db
        .from("player_cards")
        .insert(cardRows)
        .select("id, owner_id, player_id, is_listed")
      if (insErr) {
        logger.warn("[seed-bot-marketplace] card insert failed", { botId: bot.id, error: insErr.message })
        continue
      }
      if (inserted) {
        botsWithCards++
        cardsCreated += inserted.length
        listingsCreated += inserted.filter((c) => c.is_listed).length
        allBotCards.push(...inserted.map((c) => ({ id: c.id, owner_id: c.owner_id, player_id: c.player_id })))
      }
    }

    // 3. Insert ~30 historical trades between bots if none exist yet.
    // Use deterministic-ish past timestamps so the "recent sales" feed
    // looks naturally spread over the last 3 days.
    const { count: existingTrades } = await db
      .from("trades")
      .select("id", { count: "exact", head: true })
    let tradesCreated = 0
    if ((existingTrades ?? 0) < TARGET_TRADES && allBotCards.length >= 2) {
      const tradesToCreate = TARGET_TRADES - (existingTrades ?? 0)
      const tradeRows: Record<string, unknown>[] = []
      for (let i = 0; i < tradesToCreate; i++) {
        const card = pick(allBotCards)
        // Buyer must differ from seller. Pick a different bot from bots[].
        const otherBots = bots.filter((b) => b.id !== card.owner_id)
        if (otherBots.length === 0) continue
        const buyer = pick(otherBots)
        const price = randomPrice()
        tradeRows.push({
          card_id: card.id,
          seller_id: card.owner_id,
          buyer_id: buyer.id,
          price,
          platform_fee: Math.round(price * 0.05 * 100) / 100,
          prize_pool_contribution: Math.round(price * 0.025 * 100) / 100,
          traded_at: new Date(Date.now() - Math.random() * 3 * 86400 * 1000).toISOString(),
        })
      }
      if (tradeRows.length > 0) {
        const { error: tradeErr } = await db.from("trades").insert(tradeRows)
        if (tradeErr) {
          logger.warn("[seed-bot-marketplace] trade insert failed", { error: tradeErr.message })
        } else {
          tradesCreated = tradeRows.length
        }
      }
    }

    return NextResponse.json({
      ok: true,
      botsFound: bots.length,
      botsGivenCards: botsWithCards,
      cardsCreated,
      listingsCreated,
      tradesCreated,
      note: "Bot cards have token_id=NULL — display-only, not on-chain. Bots never trade after this seed.",
    })
  })
}
