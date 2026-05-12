// Synthetic injury / suspension generator for the practice tournament.
//
// Runs after each matchday advances. Writes player_status rows so the
// news strip on home + the fixtures > news tab + per-card status
// chips populate during practice the same way they will during real
// WC (where api-football's cron/player-status sync feeds it).
//
// Two event sources:
//   * Suspensions — deterministic from the match_scores we just
//     wrote. Any player with red_cards > 0 gets a 1-match ban.
//     Yellow-card accumulation across the tournament also triggers
//     a ban once a player hits 2 yellows in the group stage (a real
//     FIFA rule that resets after the QF).
//   * Random injuries — ~1-2% of starters per matchday roll a
//     doubtful/out status. Returns 1-5 days later. Lets the news
//     strip surface "INJURED" + "RETURNING" events without needing
//     a separate clinical-data feed.
//
// Status auto-clears via the existing /api/cron/player-status logic
// (which also reads returns_at) — we don't need to schedule
// clean-up here.

import "server-only"
import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"
import { ALL_PLAYERS } from "@/data/players"
import type { PracticeMatchData } from "./practice-engine"

// Tunables — adjust here only.
const INJURY_RATE_PER_STARTER = 0.012   // ~1 in 80 starters per matchday
const SERIOUS_INJURY_FRACTION = 0.30    // 30% of injuries are 'out', rest 'doubtful'
const YELLOW_BAN_THRESHOLD = 2          // FIFA's group-stage yellow-card ban threshold

const INJURY_REASONS_DOUBTFUL = [
  "Hamstring tightness",
  "Knock from training",
  "Late fitness test",
  "Picked up a knock",
  "Returning from illness",
]
const INJURY_REASONS_OUT = [
  "Hamstring strain",
  "Ankle sprain",
  "Hip flexor",
  "Calf strain",
  "Concussion protocol",
]

interface PlayerStatusRow {
  player_id: string
  status: "available" | "doubtful" | "out" | "suspended"
  reason: string | null
  returns_at: string | null
  matches_out: number | null
  source: string
  updated_at: string
}

/** Generate + persist player_status rows after a practice matchday.
 *  matchday = the matchday we just advanced (1-9).
 *  matches  = the PracticeMatchData entries that were just generated.
 *  nextMatchdayKickoffUtc = ISO timestamp for the next matchday's
 *    first kickoff (used as the returns_at anchor for 1-match bans). */
export async function applyPracticeInjuries(
  matchday: number,
  matches: PracticeMatchData[],
  nextMatchdayKickoffIso: string | null,
): Promise<{ statusWrites: number; errors: string[] }> {
  const result = { statusWrites: 0, errors: [] as string[] }
  const db = getServiceClient()
  if (!db) return result

  const rows: PlayerStatusRow[] = []
  const now = new Date()
  const nowIso = now.toISOString()

  // ---- (1) Red-card suspensions — deterministic from match_scores
  //          we just wrote. One match ban, returns at the next
  //          matchday's kickoff.
  const redCarded = new Set<string>()
  for (const m of matches) {
    for (const ps of m.playerStats) {
      if (ps.stats.redCards > 0) redCarded.add(ps.playerId)
    }
  }
  for (const playerId of redCarded) {
    rows.push({
      player_id: playerId,
      status: "suspended",
      reason: "Red card",
      returns_at: nextMatchdayKickoffIso,
      matches_out: 1,
      source: "practice-cron",
      updated_at: nowIso,
    })
  }

  // ---- (2) Yellow-card accumulation — sum yellows across the
  //          group stage. Only applies in MD1-3; FIFA resets after
  //          the QF in real WC. For practice we keep the rule active
  //          only through the group stage to match.
  if (matchday <= 3) {
    const { data: tally } = await db
      .from("match_scores")
      .select("player_id, yellow_cards")
      .gt("yellow_cards", 0)
      .lte("matchday", 3)
    const yellowsByPlayer = new Map<string, number>()
    for (const r of (tally ?? []) as Array<{ player_id: string; yellow_cards: number }>) {
      yellowsByPlayer.set(r.player_id, (yellowsByPlayer.get(r.player_id) ?? 0) + r.yellow_cards)
    }
    for (const [playerId, count] of yellowsByPlayer) {
      if (count >= YELLOW_BAN_THRESHOLD && !redCarded.has(playerId)) {
        rows.push({
          player_id: playerId,
          status: "suspended",
          reason: "Yellow card accumulation",
          returns_at: nextMatchdayKickoffIso,
          matches_out: 1,
          source: "practice-cron",
          updated_at: nowIso,
        })
      }
    }
  }

  // ---- (3) Random injuries — small fraction of starters per
  //          matchday. Doubtful (returns 1-2 days) vs out (returns
  //          3-7 days). Skip anyone already injured/suspended.
  const allStarters: string[] = []
  for (const m of matches) {
    for (const ps of m.playerStats) {
      if (ps.stats.minutesPlayed >= 45) allStarters.push(ps.playerId)
    }
  }
  const existing = new Set(rows.map((r) => r.player_id))
  for (const playerId of allStarters) {
    if (existing.has(playerId)) continue
    if (Math.random() >= INJURY_RATE_PER_STARTER) continue
    const isSerious = Math.random() < SERIOUS_INJURY_FRACTION
    const player = ALL_PLAYERS.find((p) => p.id === playerId)
    if (!player) continue
    const daysOut = isSerious ? 3 + Math.floor(Math.random() * 5) : 1 + Math.floor(Math.random() * 2)
    const returnsAt = new Date(now.getTime() + daysOut * 24 * 60 * 60 * 1000).toISOString()
    const reasonPool = isSerious ? INJURY_REASONS_OUT : INJURY_REASONS_DOUBTFUL
    rows.push({
      player_id: playerId,
      status: isSerious ? "out" : "doubtful",
      reason: reasonPool[Math.floor(Math.random() * reasonPool.length)],
      returns_at: returnsAt,
      matches_out: isSerious ? 2 : 1,
      source: "practice-cron",
      updated_at: nowIso,
    })
    existing.add(playerId)
  }

  if (rows.length === 0) return result

  // Upsert — re-running the cron for the same matchday updates
  // statuses idempotently. New rows overwrite stale ones on PK
  // (player_id).
  const { error } = await db.from("player_status").upsert(rows, { onConflict: "player_id" })
  if (error) {
    result.errors.push(error.message)
    logger.error("[practice-injuries] upsert failed", { error: error.message, count: rows.length })
    return result
  }
  result.statusWrites = rows.length
  logger.info("[practice-injuries] applied", { matchday, statusWrites: rows.length })
  return result
}
