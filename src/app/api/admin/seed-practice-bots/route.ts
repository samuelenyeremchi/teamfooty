// Practice tournament bot pre-seed.
//
// Populates the leaderboard before T1 (and T2) kicks off so the user
// experience isn't a row of zeros for the first 24h. Each bot:
//   * Has an account (is_bot=true), zero balance, no wallet
//   * Owns 11 cards (one fresh pack via generatePack)
//   * Has a Vicente's squad (1 GK + 3 DEF + 3 MID + 1 FWD starters,
//     3 bench, captain = highest-rated starter)
//   * Has picks across all 9 practice rounds × 5 stat comps,
//     pre-filled via the existing competition-heuristic
//
// Bots NEVER list, never barter, never trade, never burn — this
// route only writes the static seed.
//
// Idempotent on user-id collision; pass ?force=1 to wipe + reseed
// (drops bot users + all their cards/squads/picks via cascade).
//
// Auth: `x-admin-secret` header or `?secret=` query param, matching
// ADMIN_API_SECRET (preferred) or CRON_SECRET (legacy). Uses the
// canonical isAdminSecretValid helper so this route stays in lockstep
// with every other /api/admin/* endpoint.

import "server-only"
import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { isAdminSecretValid } from "@/lib/admin-auth"
import { logger } from "@/lib/logger"
import { generatePack } from "@/lib/pack-generator"
import { pickBestForComp } from "@/lib/competition-heuristic"
import { getStarterSlotKeys } from "@/lib/formations"
import type { PlayerCard, Position } from "@/types"
import { randomUUID } from "node:crypto"

export const maxDuration = 300

function authorize(req: NextRequest): boolean {
  const header = req.headers.get("x-admin-secret")
  if (isAdminSecretValid(header)) return true
  const qs = req.nextUrl.searchParams.get("secret")
  if (isAdminSecretValid(qs)) return true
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

// Stable bot ids — `bot-<seed>` deterministic so re-runs are no-ops.
// users.id is a UUID column; we derive a stable v5-style UUID from
// the seed by hashing. For simplicity here we use randomUUID() and
// guard against re-insert via the existing email field.

// ============================================================
// Squad build
// ============================================================

interface StarterPick { slotKey: string; card: PlayerCard }

/** Pick 8 starters in 1-3-3-1 + 3 bench from an 11-card pack. */
function buildBotSquad(cards: PlayerCard[]): {
  starters: StarterPick[]
  bench: PlayerCard[]
  captainCardId: string
} {
  const byPos: Record<Position, PlayerCard[]> = { GK: [], DEF: [], MID: [], FWD: [] }
  for (const c of cards) byPos[c.player.position].push(c)
  for (const pos of Object.keys(byPos) as Position[]) {
    byPos[pos].sort((a, b) => b.player.rating - a.player.rating)
  }

  const slotKeys = getStarterSlotKeys("1-3-3-1")
  const used = new Set<string>()
  const starters: StarterPick[] = []
  function posForSlot(k: string): Position {
    if (k.startsWith("gk")) return "GK"
    if (k.startsWith("def")) return "DEF"
    if (k.startsWith("mid")) return "MID"
    return "FWD"
  }
  for (const slotKey of slotKeys) {
    const pool = byPos[posForSlot(slotKey)]
    const pick = pool.find((c) => !used.has(c.id))
    if (!pick) continue
    used.add(pick.id)
    starters.push({ slotKey, card: pick })
  }
  const remaining = cards.filter((c) => !used.has(c.id)).sort((a, b) => b.player.rating - a.player.rating)
  const bench = remaining.slice(0, 3)
  const captain = [...starters].sort((a, b) => b.card.player.rating - a.card.player.rating)[0]
  return { starters, bench, captainCardId: captain ? captain.card.id : "" }
}

// ============================================================
// Stat-comp pick generation
// ============================================================
//
// Each stat comp has a different slot vocab + count. Pre-fill all 9
// practice rounds × 5 stat comps for every bot using the existing
// heuristic. Practice round ids are `<compId>-practice-<labelLower>`.

interface StatCompShape { starters: number; bench: number }
const STAT_COMP_SHAPES: Record<string, StatCompShape> = {
  "wc2026-cristianos": { starters: 3, bench: 2 },
  "wc2026-lionels":    { starters: 3, bench: 2 },
  "wc2026-sergios":    { starters: 3, bench: 2 },
  "wc2026-ngolos":     { starters: 3, bench: 2 },
  "wc2026-thibauts":   { starters: 2, bench: 1 },   // GK-only, smaller pool
}

const PRACTICE_ROUND_LABELS = [
  "md1", "md2", "md3", "r32", "r16", "qf", "sf", "3rd", "f",
]

function statCompPickRowsForBot(
  userId: string,
  cards: PlayerCard[],
  compId: string,
  roundId: string,
): Array<{
  user_id: string
  competition_id: string
  round_id: string
  position_slot: string
  card_id: string
  is_bench: boolean
  bench_order: number | null
  is_captain: boolean
  is_pre_filled: boolean
}> {
  const shape = STAT_COMP_SHAPES[compId]
  if (!shape) return []
  const heuristic = pickBestForComp(cards, compId)
  if (!heuristic) return []

  const out: ReturnType<typeof statCompPickRowsForBot> = []
  const starters = heuristic.starters.slice(0, shape.starters)
  const bench = heuristic.bench.slice(0, shape.bench)

  for (let i = 0; i < starters.length; i++) {
    out.push({
      user_id: userId,
      competition_id: compId,
      round_id: roundId,
      position_slot: `pick_${i + 1}`,
      card_id: starters[i].id,
      is_bench: false,
      bench_order: null,
      is_captain: false,
      is_pre_filled: true,
    })
  }
  for (let i = 0; i < bench.length; i++) {
    out.push({
      user_id: userId,
      competition_id: compId,
      round_id: roundId,
      position_slot: `bench_${i + 1}`,
      card_id: bench[i].id,
      is_bench: true,
      bench_order: i + 1,
      is_captain: false,
      is_pre_filled: true,
    })
  }
  return out
}

// ============================================================
// Main entry
// ============================================================

interface SeedSummary {
  ok: boolean
  dryRun: boolean
  requested: number
  botsCreated: number
  cardsMinted: number
  squadsBuilt: number
  pickRowsInserted: number
  errors: string[]
}

export async function POST(req: NextRequest) {
  if (!authorize(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const dryRun = req.nextUrl.searchParams.get("dryRun") === "true"
  const force = req.nextUrl.searchParams.get("force") === "true"
  const count = Math.min(Number(req.nextUrl.searchParams.get("count")) || 30, 100)

  const summary: SeedSummary = {
    ok: true,
    dryRun,
    requested: count,
    botsCreated: 0,
    cardsMinted: 0,
    squadsBuilt: 0,
    pickRowsInserted: 0,
    errors: [],
  }

  if (dryRun) {
    return NextResponse.json({
      ...summary,
      message: `dry run — would create ${count} bots. POST without ?dryRun=true to execute. Use ?force=true to wipe existing bots first.`,
    })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  // Optionally wipe existing bots before reseeding. Cascade clears
  // their cards/squads/picks via FK constraints.
  if (force) {
    const { error: delErr } = await db.from("users").delete().eq("is_bot", true)
    if (delErr) {
      summary.errors.push(`bot wipe failed: ${delErr.message}`)
      summary.ok = false
      return NextResponse.json(summary)
    }
  }

  // Resolve practice round ids per active stat comp. Round ids are
  // shaped `<compId>-practice-<labelLower>` per migration 066's seed.
  // We fetch + validate against DB up front: any expected round id
  // that's missing in competition_rounds gets surfaced in summary.errors
  // BEFORE bot inserts start, so a missing migration doesn't manifest
  // as 30 cryptic "FK violation" errors.
  const roundIdsByComp: Record<string, string[]> = {}
  for (const compId of Object.keys(STAT_COMP_SHAPES)) {
    roundIdsByComp[compId] = PRACTICE_ROUND_LABELS.map((lbl) => `${compId}-practice-${lbl}`)
  }
  const allExpectedRoundIds = Object.values(roundIdsByComp).flat()
  const { data: existingRoundsData } = await db
    .from("competition_rounds")
    .select("id")
    .in("id", allExpectedRoundIds)
  const validRoundIds = new Set<string>((existingRoundsData ?? []).map((r) => r.id as string))
  const missingRoundIds = allExpectedRoundIds.filter((id) => !validRoundIds.has(id))
  if (missingRoundIds.length > 0) {
    summary.errors.push(
      `practice rounds missing in competition_rounds (apply migration 066): ${missingRoundIds.slice(0, 6).join(", ")}${missingRoundIds.length > 6 ? ` …+${missingRoundIds.length - 6} more` : ""}`,
    )
    summary.ok = false
    return NextResponse.json(summary, { status: 400 })
  }

  for (let i = 0; i < count; i++) {
    const seed = i + 1
    const displayName = generateBotName(seed)
    const userId = randomUUID()
    const walletAddress = `0xbot${seed.toString(16).padStart(40, "0").slice(0, 40)}`

    try {
      // ---- 1. Insert user row -------------------------------------
      // `privy_id` is NOT NULL UNIQUE on the users table; bots aren't
      // real Privy users, so we synthesise a deterministic id keyed on
      // seed. The `bot-` prefix keeps it visually distinct from real
      // Privy ids (which look like `did:privy:cl…`).
      const { error: userErr } = await db.from("users").insert({
        id: userId,
        privy_id: `bot-${seed}`,
        display_name: displayName,
        wallet_address: walletAddress,
        is_bot: true,
        has_claimed_pack: true,      // pre-claimed via this script
        balance: 0,
      })
      if (userErr) {
        // Duplicate display name is OK to retry under a different
        // seed; everything else is fatal for this bot.
        summary.errors.push(`bot[${seed}] user insert: ${userErr.message}`)
        continue
      }
      summary.botsCreated++

      // ---- 2. Generate + persist a pack ---------------------------
      const pack = generatePack(userId)
      const cardRows = pack.cards.map((c) => {
        const cardId = randomUUID()
        return {
          id: cardId,
          player_id: c.player.id,
          owner_id: userId,
          mint_number: c.mintNumber,
          is_listed: false,
          // updated to runtime so the audit shows pre-seed timing
          acquired_at: new Date().toISOString(),
        }
      })
      const { error: cardsErr } = await db.from("player_cards").insert(cardRows)
      if (cardsErr) {
        summary.errors.push(`bot[${seed}] cards insert: ${cardsErr.message}`)
        continue
      }
      summary.cardsMinted += cardRows.length

      // Cards in the in-memory PlayerCard shape, ids matching DB rows.
      // pickBestForComp / buildBotSquad both consume this.
      const inventory: PlayerCard[] = pack.cards.map((c, idx) => ({
        ...c,
        id: cardRows[idx].id,
        ownerId: userId,
      }))

      // ---- 3. Build Vicente's squad -------------------------------
      const { starters, bench, captainCardId } = buildBotSquad(inventory)
      const squadRow: Record<string, string | null> = {
        user_id: userId,
        competition_id: "wc2026",         // umbrella id; Vicente's reads from this
        formation_id: "1-3-3-1",
        captain_card_id: captainCardId || null,
      }
      for (const sp of starters) squadRow[`${sp.slotKey}_card_id`] = sp.card.id
      for (let bi = 0; bi < bench.length && bi < 3; bi++) {
        squadRow[`bench${bi + 1}_card_id`] = bench[bi].id
      }
      const { error: squadErr } = await db.from("squads").upsert(squadRow, {
        onConflict: "user_id,competition_id",
      })
      if (squadErr) {
        summary.errors.push(`bot[${seed}] squad: ${squadErr.message}`)
        continue
      }
      summary.squadsBuilt++

      // ---- 4. Pre-fill stat-comp picks across all 9 practice rounds
      const pickRows: Awaited<ReturnType<typeof statCompPickRowsForBot>> = []
      for (const compId of Object.keys(STAT_COMP_SHAPES)) {
        for (const roundId of roundIdsByComp[compId]) {
          pickRows.push(...statCompPickRowsForBot(userId, inventory, compId, roundId))
        }
      }
      if (pickRows.length > 0) {
        const { error: pickErr } = await db.from("competition_picks").insert(pickRows)
        if (pickErr) {
          summary.errors.push(`bot[${seed}] picks: ${pickErr.message}`)
          continue
        }
        summary.pickRowsInserted += pickRows.length
      }
    } catch (e) {
      summary.errors.push(`bot[${seed}] threw: ${e instanceof Error ? e.message : String(e)}`)
      summary.ok = false
    }
  }

  logger.info("[seed-practice-bots] complete", {
    botsCreated: summary.botsCreated,
    cardsMinted: summary.cardsMinted,
    squadsBuilt: summary.squadsBuilt,
    pickRowsInserted: summary.pickRowsInserted,
    errorCount: summary.errors.length,
  })
  return NextResponse.json(summary)
}
