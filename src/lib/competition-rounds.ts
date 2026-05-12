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
// Practice-vs-real routing:
//   The competition_rounds table holds two distinct round sets per
//   active comp — 8 real WC rounds (is_practice = FALSE) and 9
//   practice rounds (is_practice = TRUE). During the pre-WC practice
//   window both sets have lock_at in the future, but only the
//   practice set should drive the picks UI. `isPracticeModeActive()`
//   checks the practice_runs table and gates every query below to
//   the appropriate subset, so the team page + picks-prefill + the
//   leaderboard tab strip auto-switch between practice and real WC
//   without per-caller branches.

import { getServiceClient } from "./supabase-server"

interface CompetitionRound {
  id: string
  competitionId: string
  roundLabel: string                    // 'MD1', 'MD2', ... 'F' / '3rd'
  roundNumber: number                   // 1..8 (real) or 1001..1009 (practice)
  stage: "group" | "knockout"
  firstKickoffAt: Date
  lockAt: Date
  isPractice: boolean
}

interface RoundRow {
  id: string
  competition_id: string
  round_label: string
  round_number: number
  stage: "group" | "knockout"
  first_kickoff_at: string
  lock_at: string
  is_practice: boolean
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
    isPractice: row.is_practice,
  }
}

/** True iff an active practice run is currently underway.
 *  Cached per-request via a short-lived module memo so repeated
 *  helper calls within a single API handler don't fan out. */
let practiceModeCache: { value: boolean; expiresAt: number } | null = null
const PRACTICE_MODE_TTL_MS = 5_000

async function isPracticeModeActive(): Promise<boolean> {
  const now = Date.now()
  if (practiceModeCache && practiceModeCache.expiresAt > now) {
    return practiceModeCache.value
  }
  const db = getServiceClient()
  if (!db) {
    practiceModeCache = { value: false, expiresAt: now + PRACTICE_MODE_TTL_MS }
    return false
  }
  const { data } = await db
    .from("practice_runs")
    .select("id")
    .eq("is_active", true)
    .maybeSingle()
  const value = !!data
  practiceModeCache = { value, expiresAt: now + PRACTICE_MODE_TTL_MS }
  return value
}

/** Fetch a single round by id. Returns null when not found. */
export async function getRound(roundId: string): Promise<CompetitionRound | null> {
  const db = getServiceClient()
  if (!db) return null
  const { data } = await db
    .from("competition_rounds")
    .select("id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at, is_practice")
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
 *  Mode-aware: during a practice run, returns the next unlocked
 *  PRACTICE round (is_practice = TRUE). Outside practice, returns the
 *  next unlocked REAL WC round (is_practice = FALSE). Either way the
 *  picks UI lands on the round users should actually be picking for. */
export async function getCurrentRound(competitionId: string): Promise<CompetitionRound | null> {
  const db = getServiceClient()
  if (!db) return null
  const practiceMode = await isPracticeModeActive()
  const nowIso = new Date().toISOString()
  const { data } = await db
    .from("competition_rounds")
    .select("id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at, is_practice")
    .eq("competition_id", competitionId)
    .eq("is_practice", practiceMode)
    .gt("lock_at", nowIso)
    .order("round_number", { ascending: true })
    .limit(1)
    .maybeSingle<RoundRow>()
  return data ? rowToRound(data) : null
}

/** Fetch every round for a competition, ordered by round_number.
 *  Mode-aware (see getCurrentRound): returns the 9 practice rounds
 *  during practice runs, the 8 real WC rounds otherwise. */
export async function listRounds(competitionId: string): Promise<CompetitionRound[]> {
  const db = getServiceClient()
  if (!db) return []
  const practiceMode = await isPracticeModeActive()
  const { data } = await db
    .from("competition_rounds")
    .select("id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at, is_practice")
    .eq("competition_id", competitionId)
    .eq("is_practice", practiceMode)
    .order("round_number", { ascending: true })
  return ((data ?? []) as RoundRow[]).map(rowToRound)
}
