// Practice tournament engine — synthesises the WC '26-shaped
// practice tournament that runs in the four-day window before each
// of the two practice runs.
//
// Shape: 9 matchdays compressed into 9 calendar days, kickoffs
// staggered across 4 windows (12 / 15 / 18 / 21 UTC) for the busy
// matchdays, fewer for SF / 3rd / Final. See PRACTICE_T1_SCHEDULE
// in src/data/wc26-real-draw.ts for the canonical timing.
//
// Group stage uses the real FIFA draw (12 groups × 4 teams, fixtures
// from WC26_GROUP_FIXTURES). Knockouts are bracketed from the
// computed group standings — top 2 per group + 8 best 3rds → R32,
// then standard winner-advances tree through R16 / QF / SF / 3rd /
// Final. The 3rd-place playoff is built off the SF losers.
//
// Code conventions:
//   * FIFA TLA internally (ARG, BRA…). Translation to/from ISO
//     alpha-2 (seed nationalityCode) flows through fifaToIso /
//     isoToFifa.
//   * Pure functions only — no DB reads or writes. The cron orchestrates
//     persistence; the engine just transforms data.
//   * Stats generator targets the post-overhaul scoring spec
//     (commit f0f7edb): ~14 fields actually consumed by active
//     scorers; Opta-only fields stay at 0.

import "server-only"

import type { Position } from "@/types"
import { ALL_PLAYERS } from "@/data/players"
import { calculateMatchPoints, type RawMatchStats } from "./scoring"
import {
  WC26_GROUPS,
  WC26_GROUP_FIXTURES,
  type GroupLetter,
} from "@/data/wc26-real-draw"
import { fifaToIso } from "./fifa-codes"

// ============================================================
// Types
// ============================================================

export type KnockoutStageLabel = "R32" | "R16" | "QF" | "SF" | "3rd" | "F"

export interface PracticeMatchData {
  id: string                              // 'practice-md{N}-{HOME}-{AWAY}'
  matchday: number                        // 1..9
  stage: "group" | "knockout"
  groupLetter: GroupLetter | null         // 'A'..'L' for group; null for KO
  knockoutStage: KnockoutStageLabel | null
  home: string                            // FIFA TLA
  away: string
  homeGoals: number
  awayGoals: number
  homeShootoutScore: number | null        // populated only when KO ends level
  awayShootoutScore: number | null
  kickoffUtc: Date
  playerStats: PracticePlayerStats[]
}

export interface PracticePlayerStats {
  playerId: string
  position: Position
  stats: RawMatchStats                    // 31-field row written to match_scores
  points: number                          // Vicente's points pre-captain
  opponentTla: string                     // FIFA TLA of the opponent
}

export interface GroupStanding {
  teamFifa: string
  group: GroupLetter
  played: number
  won: number
  drawn: number
  lost: number
  goalsFor: number
  goalsAgainst: number
  goalDiff: number
  points: number
}

export interface KnockoutPairing {
  home: string                            // FIFA TLA
  away: string
  stage: KnockoutStageLabel
}

// ============================================================
// Standings
// ============================================================

/** Compute group standings from played group-stage matches.
 *  Returns one entry per team across all 12 groups (48 total). */
export function computeGroupStandings(matches: PracticeMatchData[]): GroupStanding[] {
  const acc: Record<string, GroupStanding> = {}
  for (const [letter, teams] of Object.entries(WC26_GROUPS)) {
    for (const tla of teams) {
      acc[tla] = {
        teamFifa: tla,
        group: letter as GroupLetter,
        played: 0, won: 0, drawn: 0, lost: 0,
        goalsFor: 0, goalsAgainst: 0, goalDiff: 0, points: 0,
      }
    }
  }
  for (const m of matches) {
    if (m.stage !== "group") continue
    const home = acc[m.home]
    const away = acc[m.away]
    if (!home || !away) continue
    home.played++; away.played++
    home.goalsFor    += m.homeGoals;  home.goalsAgainst += m.awayGoals
    away.goalsFor    += m.awayGoals;  away.goalsAgainst += m.homeGoals
    if (m.homeGoals > m.awayGoals) {
      home.won++;  home.points += 3;  away.lost++
    } else if (m.homeGoals < m.awayGoals) {
      away.won++;  away.points += 3;  home.lost++
    } else {
      home.drawn++; home.points += 1
      away.drawn++; away.points += 1
    }
  }
  for (const s of Object.values(acc)) s.goalDiff = s.goalsFor - s.goalsAgainst
  return Object.values(acc)
}

/** Sort: points desc, goal diff desc, goals for desc, team code asc. */
function sortByMerit(rows: GroupStanding[]): GroupStanding[] {
  return [...rows].sort((a, b) =>
    b.points - a.points ||
    b.goalDiff - a.goalDiff ||
    b.goalsFor - a.goalsFor ||
    a.teamFifa.localeCompare(b.teamFifa)
  )
}

const GROUP_LETTERS: GroupLetter[] = ["A","B","C","D","E","F","G","H","I","J","K","L"]

interface GroupedStandings {
  winners: string[]      // 1st place from each group, A..L (FIFA TLAs)
  runnersUp: string[]    // 2nd place
  thirds: GroupStanding[]
}

function groupByPlace(all: GroupStanding[]): GroupedStandings {
  const byGroup: Record<GroupLetter, GroupStanding[]> = {} as Record<GroupLetter, GroupStanding[]>
  for (const s of all) (byGroup[s.group] = byGroup[s.group] ?? []).push(s)
  for (const letter of GROUP_LETTERS) {
    byGroup[letter] = sortByMerit(byGroup[letter] ?? [])
  }
  return {
    winners:  GROUP_LETTERS.map((l) => byGroup[l][0]?.teamFifa).filter(Boolean) as string[],
    runnersUp: GROUP_LETTERS.map((l) => byGroup[l][1]?.teamFifa).filter(Boolean) as string[],
    thirds:   GROUP_LETTERS.map((l) => byGroup[l][2]).filter(Boolean) as GroupStanding[],
  }
}

/** After MD3: which 32 teams advance vs which 16 go home.
 *  Returns FIFA TLAs in both arrays.
 *
 *    Advancing (32) = 12 group winners + 12 runners-up + 8 best 3rds
 *    Eliminated (16) = 4 worst 3rds + 12 fourth-placed teams */
export function getEliminatedAfterGroupStage(
  groupMatches: PracticeMatchData[],
): { advancing: string[]; eliminated: string[] } {
  const standings = computeGroupStandings(groupMatches)
  const { winners, runnersUp, thirds } = groupByPlace(standings)
  const sortedThirds = sortByMerit(thirds)
  const advancingThirds = sortedThirds.slice(0, 8).map((s) => s.teamFifa)
  const eliminatedThirds = sortedThirds.slice(8).map((s) => s.teamFifa)

  // Fourths = every team minus winners + runnersUp + all-12-thirds.
  const knownByPlace = new Set<string>([
    ...winners, ...runnersUp, ...thirds.map((s) => s.teamFifa),
  ])
  const fourths = standings
    .filter((s) => !knownByPlace.has(s.teamFifa))
    .map((s) => s.teamFifa)

  return {
    advancing: [...winners, ...runnersUp, ...advancingThirds],
    eliminated: [...eliminatedThirds, ...fourths],
  }
}

// ============================================================
// Bracket builders
// ============================================================

/** Build 16 R32 pairings from completed group standings.
 *
 *  Pairing scheme (deterministic; no group-letter conflicts):
 *    8× (1st-place vs best-third)         — greedy assignment that
 *                                            skips same-group pairings;
 *                                            since the 8 best thirds
 *                                            come from at most 8 distinct
 *                                            groups, there's always a
 *                                            valid alternative.
 *    4× (1st-place vs runner-up, cross)   — 1I↔2J, 1J↔2I, 1K↔2L, 1L↔2K
 *    4× (runner-up vs runner-up)          — 2A-2B, 2C-2D, 2E-2F, 2G-2H */
export function buildR32Pairings(allStandings: GroupStanding[]): KnockoutPairing[] {
  const { winners, runnersUp, thirds } = groupByPlace(allStandings)
  const bestThirdsByMerit = sortByMerit(thirds).slice(0, 8)  // 8 GroupStanding entries

  const pairs: KnockoutPairing[] = []
  const usedThirdIdx = new Set<number>()

  // Winners A-H pair against best thirds, but never against a third
  // from their own group. Greedy: for each winner in turn, pick the
  // highest-merit unused third whose group differs. The 8 best thirds
  // come from at most 8 distinct groups (each group has exactly one
  // third), so a different-group third is always available unless
  // pathologically forced — the fallback in the second pass keeps the
  // algorithm total even in that case.
  for (let i = 0; i < 8; i++) {
    const winnerGroup = GROUP_LETTERS[i]   // winners[i] is the 1st-place of GROUP_LETTERS[i]
    let pickIdx = -1
    for (let j = 0; j < bestThirdsByMerit.length; j++) {
      if (usedThirdIdx.has(j)) continue
      if (bestThirdsByMerit[j].group !== winnerGroup) { pickIdx = j; break }
    }
    // Defensive fallback: if every remaining third is somehow same-
    // group (shouldn't happen given the math above), accept the
    // first unused so we still emit 8 pairs.
    if (pickIdx === -1) {
      for (let j = 0; j < bestThirdsByMerit.length; j++) {
        if (!usedThirdIdx.has(j)) { pickIdx = j; break }
      }
    }
    if (pickIdx === -1) break   // truly out of thirds — bail rather than throw
    usedThirdIdx.add(pickIdx)
    pairs.push({ home: winners[i], away: bestThirdsByMerit[pickIdx].teamFifa, stage: "R32" })
  }

  // Remaining 4 winners (I, J, K, L) cross-pair against runners-up
  // from a different group. The hand-picked cross indices (8↔9,
  // 10↔11) match the FIFA bracket convention and are always
  // different groups by construction.
  pairs.push({ home: winners[8],  away: runnersUp[9],  stage: "R32" })
  pairs.push({ home: winners[9],  away: runnersUp[8],  stage: "R32" })
  pairs.push({ home: winners[10], away: runnersUp[11], stage: "R32" })
  pairs.push({ home: winners[11], away: runnersUp[10], stage: "R32" })

  // Last 4 R32 slots: remaining 8 runners-up internally paired.
  pairs.push({ home: runnersUp[0], away: runnersUp[1], stage: "R32" })
  pairs.push({ home: runnersUp[2], away: runnersUp[3], stage: "R32" })
  pairs.push({ home: runnersUp[4], away: runnersUp[5], stage: "R32" })
  pairs.push({ home: runnersUp[6], away: runnersUp[7], stage: "R32" })
  return pairs
}

/** Standard advancement: winners of round N pair up sequentially
 *  for round N+1. The PRIOR round must be ordered by the bracket
 *  index it was generated with so the tree stays consistent. */
export function buildNextRoundPairings(
  priorRound: PracticeMatchData[],
  nextStage: "R16" | "QF" | "SF" | "F",
): KnockoutPairing[] {
  const winners = priorRound.map(matchWinner)
  const pairs: KnockoutPairing[] = []
  for (let i = 0; i < winners.length; i += 2) {
    pairs.push({ home: winners[i], away: winners[i + 1], stage: nextStage })
  }
  return pairs
}

/** 3rd-place playoff = the two semifinal LOSERS. */
export function build3rdPlacePairing(semifinals: PracticeMatchData[]): KnockoutPairing {
  if (semifinals.length !== 2) throw new Error("3rd-place playoff needs exactly 2 SF results")
  const losers = semifinals.map(matchLoser)
  return { home: losers[0], away: losers[1], stage: "3rd" }
}

function matchWinner(m: PracticeMatchData): string {
  if (m.homeGoals > m.awayGoals) return m.home
  if (m.awayGoals > m.homeGoals) return m.away
  if (m.homeShootoutScore !== null && m.awayShootoutScore !== null) {
    return m.homeShootoutScore > m.awayShootoutScore ? m.home : m.away
  }
  // Defensive: a knockout match should never resolve to neither
  // a regulation winner nor a shootout. If it does, pick the home
  // team rather than throwing — the cron will have already written
  // the rows.
  return m.home
}

function matchLoser(m: PracticeMatchData): string {
  return matchWinner(m) === m.home ? m.away : m.home
}

// ============================================================
// Lineup build — real + synth padding
// ============================================================
//
// Goal-allocation realism for sparse teams.
//
// The new seed (Kaggle-merged WC '26 squads) has uneven roster
// coverage — some nations land at 26 players, others at just 2-3.
// A naive "rolls per real player" goal generator misattributes:
// e.g. Curaçao (no FWDs in seed) would never produce a FWD goal
// because no player rolls against the FWD probability table. The
// team's 3 goals would dribble out onto the few real defenders /
// midfielders or get lost entirely.
//
// Fix: every team fields an 11-man lineup of LineupEntry. Real
// players (top-rated, per-matchday rotated) come first; synth
// markers pad each position to the 1+4+4+2 target. The goal +
// assist allocators sample across the full 11; real picks record
// stats, synth picks silently drop.
//
// Synth entries DO NOT generate match_scores rows, DO NOT exist
// as cards in player_cards, DO NOT appear in leaderboards / news /
// top-stats / in-form. They only exist for the duration of the
// match-generation function and inflate the "could have scored"
// denominator so real players' stats stay realistic.

const TARGET_LINEUP: Record<Position, number> = { GK: 1, DEF: 4, MID: 4, FWD: 2 }

export type LineupEntry =
  | { kind: "real"; id: string; position: Position }
  | { kind: "synth"; position: Position }

/** Build an 11-man lineup: as many real players as the seed has
 *  (top-rated, rotated by matchday), then synth padding to the
 *  1+4+4+2 target. Real-player pool is filtered by ISO alpha-2
 *  nationalityCode (the seed's convention). */
export function buildLineup(teamFifa: string, matchday: number): LineupEntry[] {
  const iso = fifaToIso(teamFifa)
  if (!iso) {
    // Unknown team — produce a pure synth lineup so the match
    // still has 11-vs-11 plumbing. No real stats will be written.
    return [
      ...synthPad("GK",  TARGET_LINEUP.GK),
      ...synthPad("DEF", TARGET_LINEUP.DEF),
      ...synthPad("MID", TARGET_LINEUP.MID),
      ...synthPad("FWD", TARGET_LINEUP.FWD),
    ]
  }

  const roster = ALL_PLAYERS.filter((p) => p.nationalityCode === iso)
  const lineup: LineupEntry[] = []

  function fill(pos: Position, target: number) {
    const sorted = roster.filter((p) => p.position === pos).sort((a, b) => b.rating - a.rating)
    if (sorted.length > 0) {
      const shift = (matchday - 1) % Math.max(sorted.length, 1)
      const rotated = [...sorted.slice(shift), ...sorted.slice(0, shift)]
      const taken = rotated.slice(0, Math.min(target, rotated.length))
      for (const p of taken) lineup.push({ kind: "real", id: p.id, position: pos })
    }
    const deficit = target - Math.min(sorted.length, target)
    for (let i = 0; i < deficit; i++) lineup.push({ kind: "synth", position: pos })
  }

  fill("GK",  TARGET_LINEUP.GK)
  fill("DEF", TARGET_LINEUP.DEF)
  fill("MID", TARGET_LINEUP.MID)
  fill("FWD", TARGET_LINEUP.FWD)
  return lineup
}

function synthPad(pos: Position, count: number): LineupEntry[] {
  const out: LineupEntry[] = []
  for (let i = 0; i < count; i++) out.push({ kind: "synth", position: pos })
  return out
}

// ============================================================
// Goal + assist allocation (conservation-aware)
// ============================================================
//
// Team scored N → sample N scorers from the 11-man lineup, weighted
// by position propensity. Real scorers record a goal; synth scorers
// silently drop. Same scheme for assists, gated by an ASSIST_RATE
// per team-goal (only ~60% of goals have a recorded assist in real
// top-flight football).

const GOAL_WEIGHT_BY_POS: Record<Position, number> = {
  FWD: 0.30,
  MID: 0.15,
  DEF: 0.05,
  GK:  0.01,
}
const ASSIST_WEIGHT_BY_POS: Record<Position, number> = {
  MID: 0.25,
  FWD: 0.15,
  DEF: 0.05,
  GK:  0.05,
}
const ASSIST_RATE = 0.60

function sampleWeighted(
  lineup: LineupEntry[],
  weights: number[],
  totalWeight: number,
): LineupEntry {
  // totalWeight is precomputed so we don't sum on every sample.
  const r = Math.random() * totalWeight
  let acc = 0
  for (let i = 0; i < lineup.length; i++) {
    acc += weights[i]
    if (r < acc) return lineup[i]
  }
  return lineup[lineup.length - 1]   // unreachable except for FP drift
}

/** Returns a map of real player_id → goals scored. Synth picks are
 *  rolled but discarded. The map's totals sum to ≤ teamGoals (the
 *  difference is the goals that landed on synths). */
function allocateGoals(lineup: LineupEntry[], teamGoals: number): Map<string, number> {
  const out = new Map<string, number>()
  if (teamGoals === 0 || lineup.length === 0) return out
  const weights = lineup.map((p) => GOAL_WEIGHT_BY_POS[p.position])
  const total = weights.reduce((s, w) => s + w, 0)
  if (total === 0) return out
  for (let g = 0; g < teamGoals; g++) {
    const pick = sampleWeighted(lineup, weights, total)
    if (pick.kind === "real") out.set(pick.id, (out.get(pick.id) ?? 0) + 1)
  }
  return out
}

/** Returns a map of real player_id → assists. Each team-goal has
 *  ASSIST_RATE chance of carrying an assist; if so we sample an
 *  assister from the lineup. */
function allocateAssists(lineup: LineupEntry[], teamGoals: number): Map<string, number> {
  const out = new Map<string, number>()
  if (teamGoals === 0 || lineup.length === 0) return out
  const weights = lineup.map((p) => ASSIST_WEIGHT_BY_POS[p.position])
  const total = weights.reduce((s, w) => s + w, 0)
  if (total === 0) return out
  for (let g = 0; g < teamGoals; g++) {
    if (Math.random() >= ASSIST_RATE) continue
    const pick = sampleWeighted(lineup, weights, total)
    if (pick.kind === "real") out.set(pick.id, (out.get(pick.id) ?? 0) + 1)
  }
  return out
}

// ============================================================
// Stat generation — post-overhaul fields only
// ============================================================

function randomScore(): number {
  const r = Math.random()
  if (r < 0.18) return 0
  if (r < 0.50) return 1
  if (r < 0.78) return 2
  if (r < 0.92) return 3
  return Math.floor(Math.random() * 3) + 4  // 4-6
}

function generatePlayerStats(
  playerId: string, matchId: string, position: Position,
  teamConceded: number,
  goals: number,
  assists: number,
): RawMatchStats {
  // Starter minutes distribution: ~75% play the full 90, ~25% get
  // subbed off between 45-89 mins. Bench players (not selected by
  // buildLineup) don't get a row at all.
  const minutes = Math.random() < 0.75 ? 90 : Math.floor(Math.random() * 45) + 45

  // Goals + assists are allocated centrally by the conservation-aware
  // allocator (allocateGoals + allocateAssists) so the team's total
  // goals are distributed across the 11-man lineup including synth
  // padding. Synth picks are dropped; real picks land here as
  // pre-allocated counts.

  // ---- Penalty subset of goals — Cristiano's scorer needs this
  // split to weight pens (2 pts) vs open-play (4 pts). Roughly 10%
  // of scored goals are pens at top-flight level.
  let penaltyGoals = 0
  for (let i = 0; i < goals; i++) if (Math.random() < 0.10) penaltyGoals++

  // ---- Discipline — Sergio's scoring depends entirely on these
  const yellowCards = Math.random() < 0.15 ? 1 : 0
  const redCards    = Math.random() < 0.02 ? 1 : 0
  const ownGoals    = Math.random() < 0.02 ? 1 : 0

  // ---- GK fields
  const cleanSheet   = teamConceded === 0 && minutes >= 60
  const saves        = position === "GK" ? Math.floor(Math.random() * 6) + (teamConceded > 0 ? 1 : 0) : 0
  const penaltySaves = position === "GK" && Math.random() < 0.05 ? 1 : 0
  const goalsConceded = position === "GK" ? teamConceded : 0

  // ---- Defensive — Ngolo's + Vicente's DEF/MID + Sergio's neutral
  const tacklesWon =
    position === "DEF" ? Math.floor(Math.random() * 5) :
    position === "MID" ? Math.floor(Math.random() * 3) :
    position === "FWD" ? Math.floor(Math.random() * 1) : 0
  const interceptions =
    position === "DEF" ? Math.floor(Math.random() * 4) :
    position === "MID" ? Math.floor(Math.random() * 2) : 0
  const blocks =
    position === "DEF" ? Math.floor(Math.random() * 3) :
    position === "MID" ? Math.floor(Math.random() * 1) : 0

  // ---- Creative / attacking — Lionel's + Vicente's MID/FWD
  const keyPasses =
    position === "MID" ? Math.floor(Math.random() * 4) :
    position === "FWD" ? Math.floor(Math.random() * 3) :
    position === "DEF" ? Math.floor(Math.random() * 1) : 0
  const dribblesCompleted =
    position === "FWD" ? Math.floor(Math.random() * 4) :
    position === "MID" ? Math.floor(Math.random() * 3) :
    position === "DEF" ? Math.floor(Math.random() * 1) : 0
  const shotsOnTarget =
    position === "FWD" ? Math.floor(Math.random() * 4) :
    position === "MID" ? Math.floor(Math.random() * 2) : 0

  const passCompletionPct = 65 + Math.floor(Math.random() * 30)  // 65-94

  return {
    playerId, matchId, position,
    minutesPlayed: minutes,
    goals, assists,
    yellowCards, redCards, ownGoals,
    cleanSheet,
    saves, goalsConceded, penaltySaves,
    tacklesWon, interceptions, blocks,
    // ---- Opta-only fields: not in API-Football paid tier, and
    // ---- the post-overhaul scorers don't read them. Generator
    // ---- leaves them at 0 so the synthetic data mirrors what
    // ---- the live provider will produce on real WC fixtures.
    clearances: 0,
    chancesCreated: 0,    // keyPasses absorbs the role in MID/FWD scoring
    keyPasses,
    throughBalls: 0,
    dribblesCompleted,
    passCompletionPct,
    shotsOnTarget,
    bigChancesMissed: 0,
    dribbledPast: 0,
    errorsLeadingToGoal: 0,
    manOfTheMatch: false,  // set later at match scope
    goalsInBox: 0,
    goalsOutsideBox: 0,
    freekickGoals: 0,
    penaltyGoals,
    bigChancesCreated: 0,
    goalLineClearances: 0,
  }
}

// ============================================================
// Match generator
// ============================================================

/** Generate a single match (team rosters, stats, scoreline).
 *
 *  For knockouts: scores are forced apart by tacking on a synthetic
 *  shootout when regulation ends level. The shootout score is
 *  written to the home/away_shootout_score columns; goals stay at
 *  the regulation tally.
 *
 *  `bracketIndex` encodes the match's slot in its matchday's bracket
 *  (0..15 for R32, 0..7 for R16, etc.). Embedding it in the id
 *  preserves structural pair order on read-back via ORDER BY id
 *  ASC — otherwise alphabetical-by-team-codes scrambles the tree
 *  and downstream rounds advance from wrong winners. Group-stage
 *  matchdays still pass an index (0..23) for parity but it doesn't
 *  affect tree wiring there. */
export function generateMatch(input: {
  home: string
  away: string
  matchday: number
  bracketIndex: number
  groupLetter: GroupLetter | null
  knockoutStage: KnockoutStageLabel | null
  kickoffUtc: Date
}): PracticeMatchData {
  const { home, away, matchday, bracketIndex, groupLetter, knockoutStage, kickoffUtc } = input
  const homeGoals = randomScore()
  const awayGoals = randomScore()

  let homeShootoutScore: number | null = null
  let awayShootoutScore: number | null = null
  if (knockoutStage && homeGoals === awayGoals) {
    // Penalty shootout: scores between 3-3 and 6-5 are realistic.
    homeShootoutScore = Math.floor(Math.random() * 3) + 3
    awayShootoutScore = Math.floor(Math.random() * 3) + 3
    while (homeShootoutScore === awayShootoutScore) {
      awayShootoutScore = Math.floor(Math.random() * 3) + 3
    }
  }

  const idx = String(bracketIndex).padStart(2, "0")
  const matchId = `practice-md${matchday}-p${idx}-${home}-${away}`

  // Build 11-man lineups (real + synth padding) so the goal +
  // assist allocators can sample over the full team. Sparse-roster
  // nations (Curaçao, UZB, etc.) still register realistic-looking
  // team-level distributions; real players just absorb fewer of the
  // events, and synth picks silently drop.
  const homeLineup = buildLineup(home, matchday)
  const awayLineup = buildLineup(away, matchday)

  const homeGoalsByPlayer = allocateGoals(homeLineup, homeGoals)
  const homeAssistsByPlayer = allocateAssists(homeLineup, homeGoals)
  const awayGoalsByPlayer = allocateGoals(awayLineup, awayGoals)
  const awayAssistsByPlayer = allocateAssists(awayLineup, awayGoals)

  const playerStats: PracticePlayerStats[] = []
  for (const entry of homeLineup) {
    if (entry.kind !== "real") continue   // synth padding — no stats written
    const stats = generatePlayerStats(
      entry.id, matchId, entry.position,
      awayGoals,
      homeGoalsByPlayer.get(entry.id) ?? 0,
      homeAssistsByPlayer.get(entry.id) ?? 0,
    )
    playerStats.push({
      playerId: entry.id, position: entry.position, stats,
      points: calculateMatchPoints(stats),
      opponentTla: away,
    })
  }
  for (const entry of awayLineup) {
    if (entry.kind !== "real") continue
    const stats = generatePlayerStats(
      entry.id, matchId, entry.position,
      homeGoals,
      awayGoalsByPlayer.get(entry.id) ?? 0,
      awayAssistsByPlayer.get(entry.id) ?? 0,
    )
    playerStats.push({
      playerId: entry.id, position: entry.position, stats,
      points: calculateMatchPoints(stats),
      opponentTla: home,
    })
  }

  // MOTM = highest Vicente's points in the match. The scoring engine
  // no longer counts MOTM as a bonus, but composite cards / news
  // strip / player detail still surface the flag if it's set.
  if (playerStats.length > 0) {
    let topIdx = 0
    let topPts = -Infinity
    for (let i = 0; i < playerStats.length; i++) {
      if (playerStats[i].points > topPts) { topPts = playerStats[i].points; topIdx = i }
    }
    playerStats[topIdx].stats.manOfTheMatch = true
  }

  return {
    id: matchId,
    matchday,
    stage: groupLetter ? "group" : "knockout",
    groupLetter,
    knockoutStage,
    home, away,
    homeGoals, awayGoals,
    homeShootoutScore, awayShootoutScore,
    kickoffUtc,
    playerStats,
  }
}

// ============================================================
// Convenience: matchday-level generation
// ============================================================

/** Generate every match for a given GROUP matchday (1, 2 or 3).
 *  Returns 24 PracticeMatchData entries with kickoff timestamps
 *  filled in by the caller via kickoffByIndex. */
export function generateGroupMatchday(
  matchday: 1 | 2 | 3,
  kickoffByIndex: Date[],
): PracticeMatchData[] {
  const pairs = WC26_GROUP_FIXTURES.filter((f) => f.matchday === matchday)
  if (kickoffByIndex.length < pairs.length) {
    throw new Error(`generateGroupMatchday(${matchday}): need ${pairs.length} kickoffs, got ${kickoffByIndex.length}`)
  }
  return pairs.map((f, i) => generateMatch({
    home: f.home,
    away: f.away,
    matchday,
    bracketIndex: i,
    groupLetter: f.group,
    knockoutStage: null,
    kickoffUtc: kickoffByIndex[i],
  }))
}

/** Generate the matches for a KO matchday given the pairings and
 *  kickoff timestamps. Pairings come from buildR32Pairings /
 *  buildNextRoundPairings / build3rdPlacePairing.
 *
 *  The pairings array order IS the bracket order — `pairings[0]`'s
 *  winner advances against `pairings[1]`'s winner in the next round,
 *  and so on. Embedding the array index in the match id preserves
 *  that order on read-back. */
export function generateKnockoutMatchday(
  matchday: number,
  pairings: KnockoutPairing[],
  kickoffByIndex: Date[],
): PracticeMatchData[] {
  if (kickoffByIndex.length < pairings.length) {
    throw new Error(`generateKnockoutMatchday(${matchday}): need ${pairings.length} kickoffs, got ${kickoffByIndex.length}`)
  }
  return pairings.map((p, i) => generateMatch({
    home: p.home,
    away: p.away,
    matchday,
    bracketIndex: i,
    groupLetter: null,
    knockoutStage: p.stage,
    kickoffUtc: kickoffByIndex[i],
  }))
}
