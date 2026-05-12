import { NextRequest, NextResponse } from "next/server"
import { getActiveTournament, getStandings } from "@/lib/tournament-data"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import type {
  MatchFixture,
  MatchStage,
  MatchStatus,
  KnockoutNode,
  GroupStanding,
  Tournament,
} from "@/types/fixtures"

// GET /api/tournament
//
// Returns the active tournament bundle plus computed standings in a
// single payload. Public read — fixtures/standings/bracket are not
// user-scoped and the dataset is small (~10 KB).
//
// During the pre-WC practice window this route also merges the
// synthesised practice_matches rows into the bundle so the fixtures
// page renders practice fixtures + standings + bracket exactly the
// same way it will render real WC '26 fixtures starting June 11. The
// tournament label is overridden with the active practice_runs.label
// ("WC '26 Practice 1" / "Practice 2") so the page chrome reflects
// the run currently underway.
//
// Source priority (highest to lowest):
//   1. practice_matches (when a practice run is active)
//   2. Static WC26_PRACTICE_BUNDLE (groups + team metadata only —
//      its matches array is intentionally empty)
//   3. Future: API-Football live provider for real WC fixtures

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const bundle = getActiveTournament()
  const baseStandings = getStandings()

  // ---- Active practice run discovery ----
  const db = getServiceClient() ?? getAnonClient()
  const runMeta = await fetchActivePracticeRun(db)
  const practiceMatches = await fetchPracticeMatches(db)

  // ---- Merge practice matches into the bundle ----
  const practiceFixtures = practiceMatches.map(rowToFixture)
  const mergedMatches: MatchFixture[] = [...bundle.matches, ...practiceFixtures]

  // ---- Recompute standings off merged matches (group only) ----
  const standings = practiceFixtures.length > 0
    ? computeStandings(mergedMatches, bundle.groups)
    : baseStandings

  // ---- Build a basic knockout bracket from practice_matches ----
  const bracket = buildBracketFromPracticeMatches(practiceMatches)

  // ---- Tournament label override (PRACTICE 1 / PRACTICE 2) ----
  const tournament = applyPracticeLabel(bundle.tournament, runMeta?.label)

  return NextResponse.json(
    {
      tournament,
      teams: bundle.teams,
      groups: bundle.groups,
      matches: mergedMatches,
      bracket: bracket.length > 0 ? bracket : bundle.bracket,
      standings,
    },
    {
      headers: {
        "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
      },
    },
  )
}

// ============================================================
// Practice-run discovery
// ============================================================

interface PracticeRunMeta {
  id: string
  label: string
}

async function fetchActivePracticeRun(
  db: ReturnType<typeof getServiceClient>,
): Promise<PracticeRunMeta | null> {
  if (!db) return null
  const { data } = await db
    .from("practice_runs")
    .select("id, label")
    .eq("is_active", true)
    .maybeSingle()
  if (!data) return null
  return { id: data.id as string, label: data.label as string }
}

// ============================================================
// Practice-matches row → MatchFixture
// ============================================================

interface PracticeMatchRow {
  id: string
  matchday: number
  stage: "group" | "knockout"
  knockout_stage: string | null   // 'R32' | 'R16' | 'QF' | 'SF' | '3rd' | 'F'
  group_letter: string | null
  home_code: string
  away_code: string
  home_goals: number | null
  away_goals: number | null
  home_shootout_score: number | null
  away_shootout_score: number | null
  status: string
  kickoff_utc: string
  match_date: string
}

async function fetchPracticeMatches(
  db: ReturnType<typeof getServiceClient>,
): Promise<PracticeMatchRow[]> {
  if (!db) return []
  const { data, error } = await db
    .from("practice_matches")
    .select("id, matchday, stage, knockout_stage, group_letter, home_code, away_code, home_goals, away_goals, home_shootout_score, away_shootout_score, status, kickoff_utc, match_date")
    .order("matchday", { ascending: true })
    .order("kickoff_utc", { ascending: true })
    .order("id", { ascending: true })
  if (error) {
    logger.error("[tournament] practice_matches fetch failed", { error: error.message })
    return []
  }
  return (data ?? []) as PracticeMatchRow[]
}

function knockoutStageToMatchStage(label: string | null): MatchStage {
  switch (label) {
    case "R32": return "r32"
    case "R16": return "r16"
    case "QF":  return "qf"
    case "SF":  return "sf"
    case "3rd": return "3rd"
    case "F":   return "final"
    default:    return "group"
  }
}

function rowToFixture(r: PracticeMatchRow): MatchFixture {
  const stage: MatchStage = r.stage === "group" ? "group" : knockoutStageToMatchStage(r.knockout_stage)
  const status = (r.status as MatchStatus) ?? "scheduled"
  return {
    id: r.id,
    stage,
    group: r.group_letter ?? undefined,
    matchday: r.matchday,
    date: r.match_date,
    kickoffUtc: r.kickoff_utc,
    homeCode: r.home_code,
    awayCode: r.away_code,
    homeScore: r.home_goals,
    awayScore: r.away_goals,
    homeShootoutScore: r.home_shootout_score,
    awayShootoutScore: r.away_shootout_score,
    status,
  }
}

// ============================================================
// Standings (re-derived when practice matches present)
// ============================================================

function computeStandings(
  matches: MatchFixture[],
  groups: { id: string; teams: string[] }[],
): GroupStanding[] {
  const rows = new Map<string, GroupStanding>()
  for (const g of groups) {
    for (const teamCode of g.teams) {
      rows.set(`${g.id}:${teamCode}`, {
        group: g.id,
        teamCode,
        played: 0, won: 0, drawn: 0, lost: 0,
        goalsFor: 0, goalsAgainst: 0, goalDiff: 0, points: 0,
      })
    }
  }
  for (const m of matches) {
    if (m.stage !== "group" || m.status !== "ft" || m.homeScore === null || m.awayScore === null || !m.group) continue
    const home = rows.get(`${m.group}:${m.homeCode}`)
    const away = rows.get(`${m.group}:${m.awayCode}`)
    if (!home || !away) continue
    home.played++; away.played++
    home.goalsFor += m.homeScore; home.goalsAgainst += m.awayScore
    away.goalsFor += m.awayScore; away.goalsAgainst += m.homeScore
    if (m.homeScore > m.awayScore) { home.won++; home.points += 3; away.lost++ }
    else if (m.homeScore < m.awayScore) { away.won++; away.points += 3; home.lost++ }
    else { home.drawn++; away.drawn++; home.points++; away.points++ }
  }
  for (const r of rows.values()) r.goalDiff = r.goalsFor - r.goalsAgainst
  return Array.from(rows.values()).sort((a, b) => {
    if (a.group !== b.group) return a.group.localeCompare(b.group)
    if (a.points !== b.points) return b.points - a.points
    if (a.goalDiff !== b.goalDiff) return b.goalDiff - a.goalDiff
    if (a.goalsFor !== b.goalsFor) return b.goalsFor - a.goalsFor
    return a.teamCode.localeCompare(b.teamCode)
  })
}

// ============================================================
// Bracket builder
// ============================================================
//
// Reads knockout-stage practice_matches in order and wires
// feedFromMatchIds so each downstream slot points back to the two
// matches whose winners feed it. The cron generates pairings in a
// deterministic sequence per matchday, so reading back ordered by
// (matchday, kickoff_utc, id) recovers the bracket tree.

function buildBracketFromPracticeMatches(rows: PracticeMatchRow[]): KnockoutNode[] {
  const byMatchday = new Map<number, PracticeMatchRow[]>()
  for (const r of rows) {
    if (r.stage !== "knockout") continue
    const list = byMatchday.get(r.matchday) ?? []
    list.push(r)
    byMatchday.set(r.matchday, list)
  }
  const out: KnockoutNode[] = []
  function addRound(matchday: number, stage: MatchStage, priorMatchday?: number) {
    const matches = byMatchday.get(matchday) ?? []
    const prior = priorMatchday !== undefined ? (byMatchday.get(priorMatchday) ?? []) : []
    for (let i = 0; i < matches.length; i++) {
      const feed: [string?, string?] = priorMatchday !== undefined
        ? [prior[i * 2]?.id, prior[i * 2 + 1]?.id]
        : [undefined, undefined]
      out.push({ matchId: matches[i].id, stage, feedFromMatchIds: feed })
    }
  }
  addRound(4, "r32")
  addRound(5, "r16", 4)
  addRound(6, "qf",  5)
  addRound(7, "sf",  6)
  // 3rd-place playoff + Final both feed from BOTH semifinals. The
  // UI distinguishes by stage label.
  const sfRows = byMatchday.get(7) ?? []
  const thirdRows = byMatchday.get(8) ?? []
  for (const t of thirdRows) {
    out.push({ matchId: t.id, stage: "3rd", feedFromMatchIds: [sfRows[0]?.id, sfRows[1]?.id] })
  }
  const finalRows = byMatchday.get(9) ?? []
  for (const f of finalRows) {
    out.push({ matchId: f.id, stage: "final", feedFromMatchIds: [sfRows[0]?.id, sfRows[1]?.id] })
  }
  return out
}

// ============================================================
// Tournament label override
// ============================================================

function applyPracticeLabel(tournament: Tournament, label?: string): Tournament {
  if (!label) return tournament
  // practice_runs.label is the operator's plain-text run name (e.g.
  // "Pre-WC 2026 Practice T1"). Surface a clean derivation: keep
  // "WC '26 PRACTICE" prefix + append run number when found.
  const runNumber = extractRunNumber(label)
  const suffix = runNumber ? ` ${runNumber}` : ""
  return {
    ...tournament,
    name: `WC '26 Practice${suffix}`,
    shortName: `WC '26 PRACTICE${suffix}`,
  }
}

function extractRunNumber(label: string): string | null {
  // Look for "T1" / "T2" / "1" / "2" anywhere in the label.
  const m = label.match(/\bT?([12])\b/)
  return m ? m[1] : null
}
