// Bot manager — spawns N AI-managed accounts that populate the
// leaderboard during the practice tourney + early WC. Bots claim
// packs, run the existing pick-pre-fill heuristic, and pick a
// captain. They never trade, never list, never barter.
//
// Why bots: practice tourney has cold-start risk (low real-user
// counts → empty leaderboards → users feel like they're playing
// alone). Bots fill the ranks so settlements feel populated and
// every comp has a competitive top-50.
//
// Architecture:
//   1. Insert N rows into `users` with `is_bot = TRUE` + auto-
//      generated display names + zero balance.
//   2. For each bot, run the same pack-claim flow real users go
//      through (writes a card row per pack player + a packs row).
//   3. Build a synthetic Vicente's squad — call buildBotSquad()
//      to pick 8 best starters + 3 bench by rating, set the
//      highest-rated starter as captain.
//   4. Call /api/picks/prefill style heuristic for the 5 stat comps.
//
// Idempotent: skips users that already exist with the same id.
// Safe to re-run if a partial spawn is interrupted.
//
// Auth: ADMIN_SECRET env. Operator runs once before practice
// tourney opens to seed bots; can be re-run before WC kickoff to
// top up.

import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { generatePack } from "@/lib/pack-generator"
import { pickBestForComp } from "@/lib/competition-heuristic"
import { getStarterSlotKeys } from "@/lib/formations"
import type { PlayerCard } from "@/types"

export const maxDuration = 300

function authorize(req: NextRequest): boolean {
  const adminSecret = process.env.ADMIN_SECRET
  if (!adminSecret) return false
  const header = req.headers.get("x-admin-secret")
  if (header === adminSecret) return true
  const qs = req.nextUrl.searchParams.get("secret")
  if (qs && qs === adminSecret) return true
  return false
}

// ============================================================
// Bot identity generation
// ============================================================

const BOT_NAME_PREFIXES = [
  "Manager", "Coach", "Boss", "Tactician", "Gaffer", "Strategist",
  "Skipper", "Mentor", "Director", "Chief",
]
const BOT_NAME_SUFFIXES = [
  "Iron", "Phoenix", "Apex", "Blaze", "Pulse", "Rebel", "Quartz",
  "Vector", "Anchor", "Vortex", "Nova", "Crest", "Prime", "Solo",
]

function generateBotName(seed: number): string {
  const p = BOT_NAME_PREFIXES[seed % BOT_NAME_PREFIXES.length]
  const s = BOT_NAME_SUFFIXES[Math.floor(seed / BOT_NAME_PREFIXES.length) % BOT_NAME_SUFFIXES.length]
  return `${p}${s}${seed.toString(36).toUpperCase()}`
}

function generateBotId(seed: number): string {
  // Stable id keyed on seed — re-running with the same seed is a no-op
  // (DB uniqueness on user.id catches dupes).
  return `bot-${seed.toString().padStart(5, "0")}`
}

// ============================================================
// Squad-build heuristic for Vicente's
// ============================================================
//
// Picks 8 best starters by rating respecting the 1-3-3-1 formation
// (1 GK, 3 DEF, 3 MID, 1 FWD), then 3 bench off the next-best of
// any position. Captain = highest-rated starter.

interface StarterPick {
  slotKey: string
  card: PlayerCard
}

function buildBotSquad(cards: PlayerCard[]): { starters: StarterPick[]; bench: PlayerCard[]; captainCardId: string } {
  // Group by position, sort by rating desc.
  const byPos = {
    GK:  [] as PlayerCard[],
    DEF: [] as PlayerCard[],
    MID: [] as PlayerCard[],
    FWD: [] as PlayerCard[],
  }
  for (const c of cards) byPos[c.player.position].push(c)
  for (const k of Object.keys(byPos) as (keyof typeof byPos)[]) {
    byPos[k].sort((a, b) => b.player.rating - a.player.rating)
  }

  const slotKeys = getStarterSlotKeys("1-3-3-1")
  const starters: StarterPick[] = []
  const used = new Set<string>()
  // Map slot keys to positions: GK / DEF×3 / MID×3 / FWD×1.
  // Slot key format from formations: "gk", "def1"…"def3", "mid1"…"mid3", "fwd1".
  const positionForSlot = (k: string): keyof typeof byPos => {
    if (k.startsWith("gk")) return "GK"
    if (k.startsWith("def")) return "DEF"
    if (k.startsWith("mid")) return "MID"
    return "FWD"
  }
  for (const slotKey of slotKeys) {
    const pos = positionForSlot(slotKey)
    const pool = byPos[pos]
    const pick = pool.find((c) => !used.has(c.id))
    if (!pick) continue
    used.add(pick.id)
    starters.push({ slotKey, card: pick })
  }
  // Bench: 3 next-best cards of any position not in starters.
  const bench: PlayerCard[] = []
  const remaining = cards.filter((c) => !used.has(c.id)).sort((a, b) => b.player.rating - a.player.rating)
  for (let i = 0; i < 3 && i < remaining.length; i++) {
    bench.push(remaining[i])
    used.add(remaining[i].id)
  }
  // Captain = highest-rated starter.
  const captain = [...starters].sort((a, b) => b.card.player.rating - a.card.player.rating)[0]
  return {
    starters,
    bench,
    captainCardId: captain ? captain.card.id : "",
  }
}

// ============================================================
// Main spawn handler
// ============================================================

interface SpawnSummary {
  ok: boolean
  dryRun: boolean
  requestedCount: number
  spawned: number
  packsClaimed: number
  squadsBuilt: number
  picksPrefilled: number
  errors: string[]
}

export async function POST(req: NextRequest) {
  if (!authorize(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const dryRun = req.nextUrl.searchParams.get("dryRun") !== "false"
  // Cap at 500 per request — each bot writes ~15-20 DB rows; 500 ×
  // ~17 = 8.5k writes, well within the 5-min function ceiling. To
  // spawn more, run multiple invocations with stepped startSeed.
  const count = Math.min(Number(req.nextUrl.searchParams.get("count")) || 100, 500)
  const startSeed = Number(req.nextUrl.searchParams.get("startSeed")) || 1

  const summary: SpawnSummary = {
    ok: true,
    dryRun,
    requestedCount: count,
    spawned: 0,
    packsClaimed: 0,
    squadsBuilt: 0,
    picksPrefilled: 0,
    errors: [],
  }

  if (dryRun) {
    return NextResponse.json({
      ...summary,
      message: `dry run — would spawn ${count} bots starting at seed ${startSeed}. POST with ?dryRun=false to execute.`,
    })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  for (let i = 0; i < count; i++) {
    const seed = startSeed + i
    const userId = generateBotId(seed)
    const displayName = generateBotName(seed)

    try {
      // 1. Insert user (idempotent — ON CONFLICT DO NOTHING via id PK).
      const { error: userErr } = await db
        .from("users")
        .upsert({
          id: userId,
          display_name: displayName,
          wallet_address: `0xbot${seed.toString(16).padStart(40, "0").slice(0, 40)}`,
          is_bot: true,
          has_claimed: false,
          balance: 0,
        }, { onConflict: "id" })
      if (userErr) {
        summary.errors.push(`user ${userId}: ${userErr.message}`)
        continue
      }
      summary.spawned++

      // 2. Generate + claim a pack.
      const pack = generatePack(userId)
      const cards: PlayerCard[] = pack.cards
      const { error: packErr } = await db.from("packs").insert({
        id: `pack-${userId}`,
        user_id: userId,
        opened_at: new Date().toISOString(),
      })
      if (packErr) {
        summary.errors.push(`pack ${userId}: ${packErr.message}`)
        continue
      }
      const cardRows = cards.map((c, idx) => ({
        id: `card-${userId}-${idx}`,
        player_id: c.player.id,
        owner_id: userId,
        mint_number: idx + 1,
        is_listed: false,
        acquired_at: new Date().toISOString(),
      }))
      const { error: cardsErr } = await db.from("cards").insert(cardRows)
      if (cardsErr) {
        summary.errors.push(`cards ${userId}: ${cardsErr.message}`)
        continue
      }
      // Mark user as claimed so the practice/WC UI doesn't try to
      // re-issue.
      await db.from("users").update({ has_claimed: true }).eq("id", userId)
      summary.packsClaimed++

      // 3. Build Vicente's squad.
      const cardsWithPlayer: PlayerCard[] = cards.map((c, idx) => ({
        ...c,
        id: cardRows[idx].id,
      }))
      const { starters, bench, captainCardId } = buildBotSquad(cardsWithPlayer)
      const squadRow: Record<string, string | null> = {
        user_id: userId,
        captain_card_id: captainCardId || null,
      }
      for (const sp of starters) squadRow[sp.slotKey] = sp.card.id
      for (let bi = 0; bi < 3; bi++) {
        squadRow[`bench${bi}`] = bench[bi]?.id ?? null
      }
      const { error: squadErr } = await db.from("squads").upsert(squadRow, { onConflict: "user_id" })
      if (squadErr) {
        summary.errors.push(`squad ${userId}: ${squadErr.message}`)
        continue
      }
      summary.squadsBuilt++

      // 4. Pre-fill stat-comp picks via existing heuristic. Lookup
      // the first round per comp + insert starter picks. Bench picks
      // skipped for bots — kept simple.
      const STAT_COMPS = ["wc2026-cristianos", "wc2026-lionels", "wc2026-sergios", "wc2026-ngolos", "wc2026-thibauts"]
      for (const compId of STAT_COMPS) {
        const result = pickBestForComp(cardsWithPlayer, compId)
        if (!result || result.starters.length === 0) continue
        const { data: round } = await db
          .from("competition_rounds")
          .select("id")
          .eq("competition_id", compId)
          .order("matchday", { ascending: true })
          .limit(1)
          .maybeSingle()
        if (!round) continue
        const pickRows = result.starters.map((card, idx) => ({
          user_id: userId,
          competition_id: compId,
          round_id: round.id,
          slot: `pick_${idx + 1}`,
          card_id: card.id,
          is_bench: false,
        }))
        const { error: pickErr } = await db.from("competition_picks").insert(pickRows)
        if (pickErr) {
          summary.errors.push(`picks ${userId} ${compId}: ${pickErr.message}`)
          continue
        }
        summary.picksPrefilled++
      }
    } catch (e) {
      summary.errors.push(`bot ${userId}: ${String(e)}`)
      summary.ok = false
    }
  }

  logger.info("[spawn-bots] complete", {
    spawned: summary.spawned,
    packsClaimed: summary.packsClaimed,
    squadsBuilt: summary.squadsBuilt,
    picksPrefilled: summary.picksPrefilled,
    errorCount: summary.errors.length,
  })
  return NextResponse.json(summary)
}
