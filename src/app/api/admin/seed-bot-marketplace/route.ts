import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { ALL_PLAYERS } from "@/data/players"
import type { Player, Position } from "@/types"
import { logger } from "@/lib/logger"
import { errorResponse } from "@/lib/api-errors"
import { requireAdmin } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"

// POST /api/admin/seed-bot-marketplace
//
// Populates DB-only mock activity so the marketplace + recent-trades
// rails aren't barren when real users first land on the app, AND
// makes bots active participants in the practice tournament so the
// manager leaderboard moves organically as the practice cron fires:
//
//   1. For each bot (users.is_bot = true), inserts ~22 player_cards
//      rows with random player_ids from ALL_PLAYERS. Need enough for
//      a valid 1-3-3-1 squad (1 GK + 3 DEF + 3 MID + 1 FWD + 3 bench
//      = 11) plus inventory for marketplace listings. token_id stays
//      NULL because we're not minting on-chain — these cards exist
//      only for display + as squad + trade history fodder.
//
//   2. Assigns each bot a 1-3-3-1 squad from their cards. Captain is
//      highest-rated starter. This makes the bot a participant in
//      the practice tournament — every cron tick that writes
//      match_scores triggers competition_scoring recompute, which
//      picks up the bot's squad and accumulates real points.
//
//   3. Marks ~30% of NON-squad bot cards as listed with skewed-low
//      prices so the marketplace browse tab shows real activity.
//
//   4. Inserts ~30 historical trade rows between bots so the
//      "Recent sales" UI has data.
//
// Idempotent — per-bot card creation skips bots that already have
// cards, squad creation upserts on (user_id, competition_id), trade
// insertion skips if trades already exist.

export const maxDuration = 120

const TARGET_TRADES = 30
const TARGET_COMPETITION_ID = "wc2026"

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

function randomPrice(): number {
  const r = Math.random()
  if (r < 0.6) return Math.round((1 + Math.random() * 4) * 100) / 100
  if (r < 0.9) return Math.round((5 + Math.random() * 10) * 100) / 100
  return Math.round((15 + Math.random() * 35) * 100) / 100
}

interface BotCard {
  id: string
  owner_id: string
  player_id: string
  is_listed?: boolean
}

// Module-level lookups — single ALL_PLAYERS scan per process instead
// of a linear search on every ratingOf/positionOf call deep inside the
// per-bot loops.
const PLAYER_BY_ID = new Map<string, Player>(ALL_PLAYERS.map((p) => [p.id, p]))
const ratingOf = (c: BotCard): number => PLAYER_BY_ID.get(c.player_id)?.rating ?? 0
const positionOf = (c: BotCard): Position | null => PLAYER_BY_ID.get(c.player_id)?.position ?? null

// Pick specs for the 5 stat comps. Per-bot picks are top-N from the
// bot's pool sorted preferred-position first, then by rating. When
// the bot has no preferred-position cards the same sort still
// returns the top-rated of any position (so every bot ends up with
// picks across every comp, just less optimized for the comp's stat
// focus).
interface StatCompPickSpec {
  compId: string
  preferred: Position[]
  starterSlots: number
  benchSlots: number
}
const STAT_COMP_PICK_SPECS: StatCompPickSpec[] = [
  { compId: "wc2026-cristianos", preferred: ["FWD", "MID"], starterSlots: 3, benchSlots: 2 },
  { compId: "wc2026-lionels",    preferred: ["MID", "FWD"], starterSlots: 3, benchSlots: 2 },
  { compId: "wc2026-lukas",      preferred: ["MID", "FWD"], starterSlots: 3, benchSlots: 2 },
  { compId: "wc2026-ngolos",     preferred: ["DEF", "MID"], starterSlots: 3, benchSlots: 2 },
  { compId: "wc2026-thibauts",   preferred: ["GK"],         starterSlots: 2, benchSlots: 1 },
]

/** Pick a valid 1-3-3-1 squad from a bot's cards. Returns slot
 *  assignments + captain. Returns null if the card pool doesn't
 *  contain enough positions to fill the formation. */
function buildBotSquad(cards: BotCard[]): {
  gk: string; def: string[]; mid: string[]; fwd: string[]; bench: string[]; captain: string
} | null {
  const byPos = { GK: [] as BotCard[], DEF: [] as BotCard[], MID: [] as BotCard[], FWD: [] as BotCard[] }
  for (const c of cards) {
    const pos = positionOf(c)
    if (!pos) continue
    byPos[pos].push(c)
  }
  // Sort each position pool by rating desc so the bot picks its best.
  for (const k of Object.keys(byPos) as (keyof typeof byPos)[]) {
    byPos[k].sort((a, b) => ratingOf(b) - ratingOf(a))
  }
  if (byPos.GK.length < 1 || byPos.DEF.length < 3 || byPos.MID.length < 3 || byPos.FWD.length < 1) {
    return null
  }
  const gk = byPos.GK[0]
  const def = byPos.DEF.slice(0, 3)
  const mid = byPos.MID.slice(0, 3)
  const fwd = byPos.FWD.slice(0, 1)
  const usedIds = new Set([gk.id, ...def.map((c) => c.id), ...mid.map((c) => c.id), ...fwd.map((c) => c.id)])
  // Bench: 3 next-best of any position not already used
  const remaining = cards
    .filter((c) => !usedIds.has(c.id))
    .sort((a, b) => ratingOf(b) - ratingOf(a))
    .slice(0, 3)
  if (remaining.length < 3) return null
  // Captain = highest-rated starter
  const starters = [gk, ...def, ...mid, ...fwd]
  const captain = starters.reduce((a, b) => (ratingOf(a) >= ratingOf(b) ? a : b))
  return {
    gk: gk.id,
    def: def.map((c) => c.id),
    mid: mid.map((c) => c.id),
    fwd: fwd.map((c) => c.id),
    bench: remaining.map((c) => c.id),
    captain: captain.id,
  }
}

// Pick-target mode for the stat-comp seed. "practice" (default) writes
// to "<comp>-practice-default" — the bucket the practice cron resolves
// picks from. "wc" writes to "<comp>-md1" — the first real WC round,
// so the operator can re-seed bots after /api/admin/reset-for-wc wipes
// the practice picks. The squad seed (Vicente's) is mode-agnostic;
// squads survive the WC reset.
type PickMode = "practice" | "wc"

export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  const body = await req.json().catch(() => ({ secret: "" })) as {
    secret?: string
    mode?: PickMode
  }
  const mode: PickMode = body.mode === "wc" ? "wc" : "practice"

  return requireAdmin({ req, endpoint: "/api/admin/seed-bot-marketplace", body }, async () => {
    const db = getServiceClient()
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    if (ALL_PLAYERS.length === 0) {
      return NextResponse.json({ error: "ALL_PLAYERS empty — re-run seed:api-football" }, { status: 500 })
    }

    // Per-position helper — pick a random player of a specific position.
    // Used so each bot's card pool is GUARANTEED to fill a 1-3-3-1 formation
    // rather than getting unlucky with all-MID cards.
    const playersByPos = {
      GK: ALL_PLAYERS.filter((p) => p.position === "GK"),
      DEF: ALL_PLAYERS.filter((p) => p.position === "DEF"),
      MID: ALL_PLAYERS.filter((p) => p.position === "MID"),
      FWD: ALL_PLAYERS.filter((p) => p.position === "FWD"),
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

    // 2. Per-bot: skip if it already has cards, otherwise insert N
    //    cards balanced across positions so the 1-3-3-1 squad always fills.
    let botsWithCards = 0
    let cardsCreated = 0
    const allBotCards: BotCard[] = []

    for (const bot of bots) {
      const { count: existing } = await db
        .from("player_cards")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", bot.id)
      if ((existing ?? 0) > 0) {
        const { data: existingCards } = await db
          .from("player_cards")
          .select("id, owner_id, player_id, is_listed")
          .eq("owner_id", bot.id)
        if (existingCards) allBotCards.push(...existingCards)
        continue
      }

      // Build a positional draft: 2 GK, 6 DEF, 8 MID, 4 FWD, 2 extras
      // = 22 total. Squad picks 1+3+3+1=8 starters + 3 bench from this.
      const positions: Array<keyof typeof playersByPos> = [
        ...Array(2).fill("GK") as "GK"[],
        ...Array(6).fill("DEF") as "DEF"[],
        ...Array(8).fill("MID") as "MID"[],
        ...Array(4).fill("FWD") as "FWD"[],
        ...Array(2).fill("MID") as "MID"[], // flexible extras
      ]
      const cardRows = positions.map((pos, idx) => {
        const player = pick(playersByPos[pos] as Player[])
        return {
          player_id: player.id,
          owner_id: bot.id,
          mint_number: idx + 1,
          is_listed: false,   // listed flag applied to non-squad cards below
          list_price: null,
          acquired_at: new Date(Date.now() - Math.random() * 7 * 86400 * 1000).toISOString(),
        }
      })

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
        allBotCards.push(...inserted)
      }
    }

    // 3. Build squads. For each bot, pick a 1-3-3-1 from their cards.
    let squadsBuilt = 0
    const squadCardIds = new Set<string>()    // track which cards are squad members
    for (const bot of bots) {
      const botCards = allBotCards.filter((c) => c.owner_id === bot.id)
      if (botCards.length < 11) continue
      const squad = buildBotSquad(botCards)
      if (!squad) {
        logger.warn("[seed-bot-marketplace] squad build failed (insufficient positions)", { botId: bot.id })
        continue
      }
      // Track squad card ids so we don't list them on the marketplace
      ;[squad.gk, ...squad.def, ...squad.mid, ...squad.fwd, ...squad.bench].forEach((id) => squadCardIds.add(id))

      const squadRow = {
        user_id: bot.id,
        competition_id: TARGET_COMPETITION_ID,
        formation_id: "1-3-3-1",
        gk_card_id: squad.gk,
        def1_card_id: squad.def[0],
        def2_card_id: squad.def[1],
        def3_card_id: squad.def[2],
        def4_card_id: null,
        mid1_card_id: squad.mid[0],
        mid2_card_id: squad.mid[1],
        mid3_card_id: squad.mid[2],
        mid4_card_id: null,
        fwd1_card_id: squad.fwd[0],
        fwd2_card_id: null,
        fwd3_card_id: null,
        bench1_card_id: squad.bench[0],
        bench2_card_id: squad.bench[1],
        bench3_card_id: squad.bench[2],
        captain_card_id: squad.captain,
      }
      const { error: squadErr } = await db.from("squads").upsert(squadRow, {
        onConflict: "user_id,competition_id",
      })
      if (squadErr) {
        logger.warn("[seed-bot-marketplace] squad upsert failed", { botId: bot.id, error: squadErr.message })
        continue
      }
      squadsBuilt++
    }

    // 4. Stat-comp picks. Each stat comp gets a "practice-default" round
    //    (migration 064) where bots stake one pick set; the practice
    //    scoring cron reads from that bucket every slot. This costs 1 row
    //    per bot per stat comp instead of N × slots.
    //
    //    Spec lives at module level so the pick generation is a pure
    //    transform of (bot cards, spec) — no hidden capture from the
    //    request scope.
    let picksCreated = 0
    for (const bot of bots) {
      const botCards = allBotCards.filter((c) => c.owner_id === bot.id)
      if (botCards.length === 0) continue

      for (const spec of STAT_COMP_PICK_SPECS) {
        const pool = [...botCards].sort((a, b) => {
          const posA = positionOf(a)
          const posB = positionOf(b)
          const prefA = posA && spec.preferred.includes(posA) ? 0 : 1
          const prefB = posB && spec.preferred.includes(posB) ? 0 : 1
          if (prefA !== prefB) return prefA - prefB    // preferred positions first
          return ratingOf(b) - ratingOf(a)              // then by rating desc
        })
        const totalSlots = spec.starterSlots + spec.benchSlots
        if (pool.length < totalSlots) continue
        const chosen = pool.slice(0, totalSlots)

        // Target round id depends on mode: practice writes to the
        // single per-comp "practice-default" bucket; wc writes to MD1.
        const targetRoundId = mode === "wc"
          ? `${spec.compId}-md1`
          : `${spec.compId}-practice-default`

        const pickRows: Array<Record<string, unknown>> = []
        for (let i = 0; i < spec.starterSlots; i++) {
          pickRows.push({
            user_id: bot.id,
            competition_id: spec.compId,
            round_id: targetRoundId,
            position_slot: `pick_${i + 1}`,
            card_id: chosen[i].id,
            is_bench: false,
            bench_order: null,
            is_captain: false,
            is_pre_filled: true,
          })
        }
        for (let i = 0; i < spec.benchSlots; i++) {
          pickRows.push({
            user_id: bot.id,
            competition_id: spec.compId,
            round_id: targetRoundId,
            position_slot: `bench_${i + 1}`,
            card_id: chosen[spec.starterSlots + i].id,
            is_bench: true,
            bench_order: i + 1,
            is_captain: false,
            is_pre_filled: true,
          })
        }

        const { error: pickErr } = await db
          .from("competition_picks")
          .upsert(pickRows, { onConflict: "user_id,competition_id,round_id,position_slot" })
        if (pickErr) {
          logger.warn("[seed-bot-marketplace] picks upsert failed", { botId: bot.id, compId: spec.compId, error: pickErr.message })
          continue
        }
        picksCreated += pickRows.length
      }
    }

    // 5. Bot LISTINGS are intentionally disabled. Previously this block
    //    listed ~30% of each bot's bench cards on the marketplace —
    //    purely visual filler so the browse grid wasn't empty pre-WC.
    //    The problem: those listings can't actually be purchased (bots
    //    have no real wallets, so the on-chain settlement would fail
    //    mid-trade), so they read as ghost rows that frustrate users.
    //    Bots keep their squad/bench cards in player_cards so scoring
    //    still works; they just don't appear in /marketplace browse.
    //    Defense-in-depth: /api/marketplace also filters bot-owned
    //    rows server-side.
    const nonSquadCards = allBotCards.filter((c) => !squadCardIds.has(c.id) && !c.is_listed)

    // 6. Insert ~30 historical trade rows between bots if none exist yet.
    const { count: existingTrades } = await db
      .from("trades")
      .select("id", { count: "exact", head: true })
    let tradesCreated = 0
    if ((existingTrades ?? 0) < TARGET_TRADES && nonSquadCards.length >= 2) {
      const tradesToCreate = TARGET_TRADES - (existingTrades ?? 0)
      const tradeRows: Record<string, unknown>[] = []
      for (let i = 0; i < tradesToCreate; i++) {
        const card = pick(nonSquadCards)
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
      squadsBuilt,
      picksCreated,
      tradesCreated,
      note: "Bots now have squads + stat-comp picks + cards + trade history. Practice cron will accumulate points for them on every tick across all 6 comps. Bot cards are NOT listed on the marketplace — they're squad-only so users don't see un-buyable ghost rows. token_id NULL = display-only, not on-chain.",
    })
  })
}

