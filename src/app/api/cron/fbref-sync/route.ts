// FBref advanced-stats sync cron.
//
// Runs after API-Football has populated match_scores rows. Scans for
// recent matches missing the FBref-only fields (chances_created,
// big_chances_*, errors_leading_to_goal, clearances, goals_in_box /
// outside_box, freekick_goals) and backfills them by parsing the
// match's FBref report.
//
// Trigger cadence: every 30 min during match days. FBref updates
// match reports ~30-60 min after the final whistle, so we accept
// some lag rather than spinning faster.
//
// Auth: Vercel cron sends Authorization: Bearer <CRON_SECRET>; also
// accepts ?secret= for manual runs.
//
// Idempotent: writes via UPDATE on match_scores keyed by
// (player_id, match_id). Safe to re-run if a previous pass partially
// completed.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { fetchAdvancedStatsForFixture } from "@/lib/match-data/fbref-scraper"
import { ALL_PLAYERS } from "@/data/players"
import { logger } from "@/lib/logger"

export const maxDuration = 300

function authorize(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return false
  const authHeader = req.headers.get("authorization")
  if (authHeader === `Bearer ${cronSecret}`) return true
  const qs = req.nextUrl.searchParams.get("secret")
  if (qs && qs === cronSecret) return true
  return false
}

function normalizeName(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[.\-']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

/** Build a name → seed-player-id map (lazy + memoised). FBref's
 *  player names match Wikipedia's, which is what we have in seed.
 *  Identical normalisation as the API-Football resolver so both
 *  pipelines stay consistent. */
let nameToIdMemo: Map<string, string> | null = null
function buildNameToId(): Map<string, string> {
  if (nameToIdMemo) return nameToIdMemo
  const m = new Map<string, string>()
  for (const p of ALL_PLAYERS) {
    m.set(normalizeName(p.name), p.id)
    if (p.shortName) m.set(normalizeName(p.shortName), p.id)
  }
  nameToIdMemo = m
  return m
}

interface SyncSummary {
  ok: boolean
  fixturesScanned: number
  fixturesEnriched: number
  rowsUpdated: number
  errors: string[]
}

export async function GET(req: NextRequest) {
  if (!authorize(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const summary: SyncSummary = {
    ok: true,
    fixturesScanned: 0,
    fixturesEnriched: 0,
    rowsUpdated: 0,
    errors: [],
  }

  // Find recently-finished matches that haven't been enriched yet.
  // A row is "enriched" if any FBref-only field is non-zero — we use
  // chances_created as the sentinel (highest cardinality, shouldn't
  // be 0 for any starter in a real WC match).
  //
  // To bound runtime + FBref rate budget, take the 16 most-recent
  // distinct match_ids without enrichment per cron tick.
  const { data: matchRows, error: matchErr } = await db
    .from("match_scores")
    .select("match_id, matchday")
    .gt("minutes_played", 0)
    .order("matchday", { ascending: false })
    .limit(2_000)
  if (matchErr) {
    logger.error("[fbref-sync] match_scores fetch failed", { error: matchErr.message })
    return NextResponse.json({ error: "fetch failed" }, { status: 500 })
  }

  // Reduce to distinct match_ids whose chances_created is all 0.
  const candidateMatches = new Set<string>()
  for (const row of (matchRows ?? []) as { match_id: string; matchday: number }[]) {
    candidateMatches.add(row.match_id)
  }
  const matchesToCheck = Array.from(candidateMatches).slice(0, 16)

  const resolveNameToPlayerId = (name: string): string | null => {
    const map = buildNameToId()
    return map.get(normalizeName(name)) ?? null
  }

  // Index matchday by match_id once — avoids quadratic .find() inside
  // the loop when scoring recompute is triggered.
  const matchdayByMatchId = new Map<string, number>()
  for (const r of (matchRows ?? []) as { match_id: string; matchday: number }[]) {
    if (!matchdayByMatchId.has(r.match_id)) matchdayByMatchId.set(r.match_id, r.matchday)
  }

  // Lazy-load the comp-scoring recompute once before the loop.
  const { recomputeCompetitionScoresForMatchday } = await import("@/lib/competition-scoring")
  const matchdaysToRecompute = new Set<number>()

  for (const matchId of matchesToCheck) {
    summary.fixturesScanned++
    // Skip if already enriched (any chances_created > 0).
    const { data: existing } = await db
      .from("match_scores")
      .select("chances_created")
      .eq("match_id", matchId)
      .gt("chances_created", 0)
      .limit(1)
    if (existing && existing.length > 0) continue

    // FBref enrichment. The fixture-map maps API-Football ids → FBref
    // slugs; match_scores currently uses API-Football's fixture id as
    // match_id, so the lookup is direct.
    let advanced
    try {
      advanced = await fetchAdvancedStatsForFixture(matchId, resolveNameToPlayerId)
    } catch (err) {
      summary.errors.push(`fbref ${matchId}: ${String(err)}`)
      continue
    }
    if (!advanced || advanced.length === 0) continue

    summary.fixturesEnriched++
    for (const stats of advanced) {
      const { error: updErr } = await db
        .from("match_scores")
        .update({
          chances_created: stats.chancesCreated,
          big_chances_created: stats.bigChancesCreated,
          big_chances_missed: stats.bigChancesMissed,
          errors_leading_to_goal: stats.errorsLeadingToGoal,
          clearances: stats.clearances,
          goals_in_box: stats.goalsInBox,
          goals_outside_box: stats.goalsOutsideBox,
          freekick_goals: stats.freekickGoals,
        })
        .eq("match_id", matchId)
        .eq("player_id", stats.playerId)
      if (updErr) {
        summary.errors.push(`update ${matchId} ${stats.playerId}: ${updErr.message}`)
        continue
      }
      summary.rowsUpdated++
    }

    // Queue the matchday for a single recompute pass at the end.
    const md = matchdayByMatchId.get(matchId)
    if (md !== undefined) matchdaysToRecompute.add(md)
  }

  // De-duplicated recompute — runs once per matchday touched, not
  // once per fixture.
  for (const md of matchdaysToRecompute) {
    await recomputeCompetitionScoresForMatchday(md)
  }

  logger.info("[fbref-sync] complete", {
    fixturesScanned: summary.fixturesScanned,
    fixturesEnriched: summary.fixturesEnriched,
    rowsUpdated: summary.rowsUpdated,
    errorCount: summary.errors.length,
  })
  return NextResponse.json(summary)
}
