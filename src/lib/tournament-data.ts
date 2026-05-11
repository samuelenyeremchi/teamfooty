// Tournament data service — single read API for the /fixtures page.
//
// Source priority:
//   1. Live provider (api-football / football-data) when wired and the
//      tournament is "current" — i.e. the live cycle is between
//      Tournament.startDate and a couple days past Tournament.endDate.
//   2. Cached snapshot — the WC '22 reference bundle today, replaced
//      by the mock-tournament cycle once it's stood up, then by the
//      practice tournament after squad reset.
//
// The provider plumbing lives at src/lib/match-data/. This module is
// intentionally provider-agnostic — it returns a TournamentBundle
// regardless of whether the data came from cache or a network call.
//
// Standings are derived from match rows (group-stage finals only) so
// there's a single source of truth: edit the match table and the
// table re-sorts. No separate standings store.

import { WC26_PRACTICE_BUNDLE } from "@/data/wc26-practice-reference"
import type {
  GroupStanding,
  MatchFixture,
  MatchStage,
  TournamentBundle,
} from "@/types/fixtures"

// Pre-WC mode: practice bundle with the real 48-nation roster + 12-group
// draw but empty matches + empty knockouts. The Standings tab renders
// each group with 0 played / 0 points until the practice tournament
// cron writes match results (or until June 11 when the real WC '26
// fixtures swap in). The Matches tab is empty for now — practice
// matches flow through a separate data path, not this static bundle.
const ACTIVE_BUNDLE: TournamentBundle = WC26_PRACTICE_BUNDLE

export function getActiveTournament(): TournamentBundle {
  return ACTIVE_BUNDLE
}

// Fixture queries ------------------------------------------------------

export function getMatches(opts: { stage?: MatchStage; matchday?: number } = {}): MatchFixture[] {
  let rows = ACTIVE_BUNDLE.matches
  if (opts.stage) rows = rows.filter((m) => m.stage === opts.stage)
  if (typeof opts.matchday === "number") rows = rows.filter((m) => m.matchday === opts.matchday)
  return rows.slice().sort((a, b) => a.kickoffUtc.localeCompare(b.kickoffUtc))
}

export function getMatchById(id: string): MatchFixture | null {
  return ACTIVE_BUNDLE.matches.find((m) => m.id === id) ?? null
}

export function getMatchdayCount(): number {
  return ACTIVE_BUNDLE.matches.reduce((acc, m) => Math.max(acc, m.matchday), 0)
}

// Group queries -------------------------------------------------------

export function getGroupIds(): string[] {
  return ACTIVE_BUNDLE.groups.map((g) => g.id)
}

// Standings — computed from played group-stage matches. Sort order:
// points desc, goal-diff desc, goals-for desc, alpha team code asc.
// Ties beyond that defer to head-to-head (real FIFA rules); we don't
// model head-to-head here because the live provider returns standings
// directly when one's available, and the WC '22 reference's final
// standings already match real-life ordering.

export function getStandings(): GroupStanding[] {
  const groupMatches = ACTIVE_BUNDLE.matches.filter(
    (m) => m.stage === "group" && m.status === "ft" && m.homeScore !== null && m.awayScore !== null,
  )

  const rows = new Map<string, GroupStanding>()
  for (const group of ACTIVE_BUNDLE.groups) {
    for (const teamCode of group.teams) {
      rows.set(`${group.id}:${teamCode}`, {
        group: group.id,
        teamCode,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        goalDiff: 0,
        points: 0,
      })
    }
  }

  for (const m of groupMatches) {
    if (m.homeScore === null || m.awayScore === null || !m.group) continue
    const home = rows.get(`${m.group}:${m.homeCode}`)
    const away = rows.get(`${m.group}:${m.awayCode}`)
    if (!home || !away) continue

    home.played += 1
    away.played += 1
    home.goalsFor += m.homeScore
    home.goalsAgainst += m.awayScore
    away.goalsFor += m.awayScore
    away.goalsAgainst += m.homeScore

    if (m.homeScore > m.awayScore) {
      home.won += 1
      home.points += 3
      away.lost += 1
    } else if (m.homeScore < m.awayScore) {
      away.won += 1
      away.points += 3
      home.lost += 1
    } else {
      home.drawn += 1
      away.drawn += 1
      home.points += 1
      away.points += 1
    }
  }

  for (const r of rows.values()) {
    r.goalDiff = r.goalsFor - r.goalsAgainst
  }

  return Array.from(rows.values()).sort((a, b) => {
    if (a.group !== b.group) return a.group.localeCompare(b.group)
    if (a.points !== b.points) return b.points - a.points
    if (a.goalDiff !== b.goalDiff) return b.goalDiff - a.goalDiff
    if (a.goalsFor !== b.goalsFor) return b.goalsFor - a.goalsFor
    return a.teamCode.localeCompare(b.teamCode)
  })
}

export function getStandingsByGroup(groupId: string): GroupStanding[] {
  return getStandings().filter((s) => s.group === groupId)
}

// Knockout bracket query ----------------------------------------------

export function getBracket() {
  return ACTIVE_BUNDLE.bracket
}

// Live / status helpers ------------------------------------------------

export function getLiveMatches(): MatchFixture[] {
  return ACTIVE_BUNDLE.matches.filter((m) => m.status === "live" || m.status === "ht")
}

export function getUpcomingMatches(now: Date = new Date(), limit = 6): MatchFixture[] {
  const nowIso = now.toISOString()
  return ACTIVE_BUNDLE.matches
    .filter((m) => m.status === "scheduled" && m.kickoffUtc >= nowIso)
    .sort((a, b) => a.kickoffUtc.localeCompare(b.kickoffUtc))
    .slice(0, limit)
}

export function getDefaultMatchday(now: Date = new Date()): number {
  // Pre-tournament: matchday 1.
  // Mid-tournament: the matchday that contains today (or the next one
  // up if today is between matchdays). Post-tournament: the final
  // matchday so users land on the climax.
  const tournament = ACTIVE_BUNDLE.tournament
  if (now.toISOString() < tournament.startDate) return 1
  if (now.toISOString() > tournament.endDate) return getMatchdayCount()

  const today = now.toISOString().slice(0, 10)
  const onToday = ACTIVE_BUNDLE.matches.find((m) => m.date === today)
  if (onToday) return onToday.matchday

  // Between matchdays: pick the soonest upcoming.
  const next = ACTIVE_BUNDLE.matches
    .filter((m) => m.date > today)
    .sort((a, b) => a.date.localeCompare(b.date))[0]
  return next?.matchday ?? 1
}
