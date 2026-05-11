// Server-side helpers for the competition_rounds table.
//
// Used by:
//   - /api/picks (GET / PUT) to gate writes after lock_at
//   - /api/picks/prefill to find the next unlocked round to seed picks into
//   - Future: /api/admin/rounds for fixture-time updates from FIFA bracket
//
// Caller must run server-side (uses the service-role Supabase client).
// Client-side rendering of round metadata should fetch via /api routes.

import { getServiceClient } from "./supabase-server"

interface CompetitionRound {
  id: string
  competitionId: string
  roundLabel: string                    // 'MD1', 'MD2', ... 'F'
  roundNumber: number                   // 1..8
  stage: "group" | "knockout"
  firstKickoffAt: Date
  lockAt: Date
}

interface RoundRow {
  id: string
  competition_id: string
  round_label: string
  round_number: number
  stage: "group" | "knockout"
  first_kickoff_at: string
  lock_at: string
}

function rowToRound(row: RoundRow): CompetitionRound {
  return {
    id: row.id,
    competitionId: row.competition_id,
    roundLabel: row.round_label,
    roundNumber: row.round_number,
    stage: row.stage,
    firstKickoffAt: new Date(row.first_kickoff_at),
    lockAt: new Date(row.lock_at),
  }
}

/** Fetch a single round by id. Returns null when not found. */
export async function getRound(roundId: string): Promise<CompetitionRound | null> {
  const db = getServiceClient()
  if (!db) return null
  const { data } = await db
    .from("competition_rounds")
    .select("id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at")
    .eq("id", roundId)
    .maybeSingle<RoundRow>()
  return data ? rowToRound(data) : null
}

/** True when the round's lock_at has passed. False for future rounds.
 *  Returns true (fail-closed) when the round can't be found — prevents
 *  writes against an unknown round. */
export async function isRoundLocked(roundId: string): Promise<boolean> {
  const round = await getRound(roundId)
  if (!round) return true
  return Date.now() >= round.lockAt.getTime()
}

/** Find the next round in `competitionId` whose lock_at is still in the
 *  future. Used by the prefill endpoint to decide which round to seed.
 *  Returns null when every round of the competition is already locked
 *  (tournament complete or fixture data missing).
 *
 *  Excludes is_practice rounds — prefill is for real WC matchdays only;
 *  practice rounds are populated programmatically by the cron + seed
 *  scripts, not by user-facing pick flow. */
export async function getCurrentRound(competitionId: string): Promise<CompetitionRound | null> {
  const db = getServiceClient()
  if (!db) return null
  const nowIso = new Date().toISOString()
  const { data } = await db
    .from("competition_rounds")
    .select("id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at")
    .eq("competition_id", competitionId)
    .eq("is_practice", false)
    .gt("lock_at", nowIso)
    .order("round_number", { ascending: true })
    .limit(1)
    .maybeSingle<RoundRow>()
  return data ? rowToRound(data) : null
}

/** Fetch every round for a competition, ordered by round_number.
 *  Excludes is_practice rounds so the leaderboard dropdown only shows
 *  the 8 real WC rounds (MD1..F). Practice rounds still contribute to
 *  the "Overall" leaderboard view since /api/leaderboard sums across
 *  all rounds when no roundId is passed. */
export async function listRounds(competitionId: string): Promise<CompetitionRound[]> {
  const db = getServiceClient()
  if (!db) return []
  const { data } = await db
    .from("competition_rounds")
    .select("id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at")
    .eq("competition_id", competitionId)
    .eq("is_practice", false)
    .order("round_number", { ascending: true })
  return ((data ?? []) as RoundRow[]).map(rowToRound)
}

/** Find the most-recently-locked practice round for a competition.
 *  Returns null if no practice round has locked yet, or if there are
 *  no practice rounds at all.
 *
 *  Exposed so the rounds API can surface a "Last Round" target during
 *  the pre-WC window — before any real matchday locks, the leaderboard
 *  still has practice-cron data to show under that tab. Excludes the
 *  pseudo "<compId>-practice-default" picks bucket; only the per-slot
 *  rounds (round_number = 1000 + slot_index, label = "Practice N")
 *  represent advanced gameplay. */
export async function getLatestLockedPracticeRound(
  competitionId: string,
): Promise<CompetitionRound | null> {
  const db = getServiceClient()
  if (!db) return null
  const nowIso = new Date().toISOString()
  const { data } = await db
    .from("competition_rounds")
    .select("id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at")
    .eq("competition_id", competitionId)
    .eq("is_practice", true)
    .neq("id", `${competitionId}-practice-default`)  // skip the picks bucket
    .lte("lock_at", nowIso)
    .order("round_number", { ascending: false })
    .limit(1)
    .maybeSingle<RoundRow>()
  return data ? rowToRound(data) : null
}
