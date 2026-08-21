// Server-side helpers for the competition_rounds table.
//
// Used by:
//   - /api/picks (GET / PUT) to gate writes after lock_at
//   - /api/picks/prefill to find the next unlocked round to seed picks into
//   - Future: /api/admin/rounds for fixture-time updates from FIFA bracket
//
// Caller must run server-side (uses the service-role Supabase client).
// Client-side rendering of round metadata should fetch via /api routes.
//
// There used to be a practice/real split here: two round sets per
// competition, and every query gated on whether a practice run was
// active. The practice tournament is gone (migration 078) and with it
// the reason for the branch — there is one round set now, and it is
// the season's.

import { getServiceClient } from "./supabase-server"

interface CompetitionRound {
  id: string
  competitionId: string
  roundLabel: string                    // 'GW7' for domestic, 'MD3' / 'QF' for the UCL
  roundNumber: number                   // gameweek for domestic; matchday then knockouts for the UCL
  stage: "league" | "group" | "knockout"
  firstKickoffAt: Date
  lockAt: Date
}

interface RoundRow {
  id: string
  competition_id: string
  round_label: string
  round_number: number
  stage: "league" | "group" | "knockout"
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
 *  — season over, or the round calendar hasn't been seeded. */
export async function getCurrentRound(competitionId: string): Promise<CompetitionRound | null> {
  const db = getServiceClient()
  if (!db) return null
  const nowIso = new Date().toISOString()
  const { data } = await db
    .from("competition_rounds")
    .select("id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at")
    .eq("competition_id", competitionId)
    .gt("lock_at", nowIso)
    .order("round_number", { ascending: true })
    .limit(1)
    .maybeSingle<RoundRow>()
  return data ? rowToRound(data) : null
}

/** Every round for a competition, ordered by round_number. */
export async function listRounds(competitionId: string): Promise<CompetitionRound[]> {
  const db = getServiceClient()
  if (!db) return []
  const { data } = await db
    .from("competition_rounds")
    .select("id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at")
    .eq("competition_id", competitionId)
    .order("round_number", { ascending: true })
  return ((data ?? []) as RoundRow[]).map(rowToRound)
}
