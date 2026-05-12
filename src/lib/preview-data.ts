// Mock data for /dev/preview — populates every screen with realistic
// fixtures + manager activity without touching Supabase.
//
// All generation is deterministic: seeded pseudo-random output so
// reloading the preview page lands on the same managers, scores, and
// rewards. That makes screenshots stable while iterating on UI.
//
// Tier definitions, the BadgeTier type, and the reward UI shape have
// moved to src/lib/rewards-tiers.ts and src/types/rewards.ts so the
// real /api/rewards/list endpoint can produce the same shapes. This
// file now generates UiReward values; renderers consume one shape.

import type { GroupStanding } from "@/types/fixtures"
import type { Player, MatchLogEvent, PlayerCard } from "@/types"
import { WC2022_BUNDLE } from "@/data/wc2022-reference"
import { tierForRank } from "@/lib/rewards-tiers"
import { ALL_PLAYERS } from "@/data/players"
import type { UiReward } from "@/types/rewards"
import type { RoundPlayerContribution } from "@/components/team/round-peek"
import type { ListingData } from "@/lib/marketplace"

// ---- scenarios -------------------------------------------------------

export type PreviewScenario = "pre" | "group-md1" | "group-md3" | "knockout" | "complete"

export interface ScenarioMeta {
  id: PreviewScenario
  label: string
  description: string
  tournamentPhase: "pre" | "group" | "knockout" | "complete"
}

export const SCENARIOS: ScenarioMeta[] = [
  { id: "pre",        label: "Pre-tournament",     description: "Pack claimed, squad set, no fixtures kicked off yet.",          tournamentPhase: "pre" },
  { id: "group-md1",  label: "Group Stage · MD 1", description: "First matchday in flight. Some matches live, some scheduled.", tournamentPhase: "group" },
  { id: "group-md3",  label: "Group Stage · MD 3", description: "Group stage closing. Standings near final, some R16 known.",   tournamentPhase: "group" },
  { id: "knockout",   label: "Knockouts",          description: "QF underway. Half the field eliminated. Burn mechanic active.", tournamentPhase: "knockout" },
  { id: "complete",   label: "Complete",           description: "Final whistle. Leaderboard locked. Rewards queued.",            tournamentPhase: "complete" },
]

// ---- seeded RNG ------------------------------------------------------
// Mulberry32 — small, deterministic, plenty good enough for mock data.

function mulberry32(seed: number) {
  let t = seed >>> 0
  return function () {
    t = (t + 0x6d2b79f5) >>> 0
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

const PREVIEW_SEED = 0xC0FFEE

// ---- mock manager generation ----------------------------------------

const MANAGER_FIRST = [
  "Vincenzo", "Aria", "Kasper", "Renata", "Tomás", "Yuki", "Elena", "Idris",
  "Marisol", "Otis", "Priya", "Bruno", "Selma", "Hiro", "Nadia", "Quinn",
  "Solene", "Mateo", "Linnea", "Theo", "Camila", "Adeline", "Jovan", "Imani",
  "Cassian", "Esme", "Niklas", "Rio", "Soraya", "Bram", "Wren", "Zeno",
]

const MANAGER_LAST = [
  "Iron", "Phoenix", "Apex", "Blaze", "Pulse", "Rebel", "Quartz", "Vector",
  "Anchor", "Vortex", "Nova", "Crest", "Prime", "Solo", "Drift", "Ember",
  "Atlas", "Slate", "Halo", "Spire", "Rook", "Glide", "Mesa", "Forge",
  "Strider", "Coil", "Helix", "Briar", "Tundra", "Valor",
]

export interface MockManager {
  id: string
  displayName: string
  avatarHue: number          // 0-360, used to derive avatar gradient
  isBot: boolean
  rank: number
  weightedScore: number      // 0-300 typical range
  groupPoints: number
  knockoutPoints: number
  cardsHeld: number
  starterCount: number       // out of 8 (incomplete squads possible early)
  captainCode: string        // FIFA team code captain plays for
  cashBalanceUsd: number     // marketplace earnings preview
  joinedAt: string           // ISO date
  squadValueUsd: number
  isCurrentUser: boolean
}

export function generateMockManagers(scenario: PreviewScenario, count = 80): MockManager[] {
  const rng = mulberry32(PREVIEW_SEED + scenarioSalt(scenario))
  const managers: MockManager[] = []

  // Score distribution by scenario — pre/early scenarios cluster near
  // zero, mid scenarios spread out, complete has a long tail.
  const scoreCurve = curveForScenario(scenario)

  for (let i = 0; i < count; i++) {
    const first = MANAGER_FIRST[Math.floor(rng() * MANAGER_FIRST.length)]
    const last  = MANAGER_LAST [Math.floor(rng() * MANAGER_LAST.length)]
    const rawScore = scoreCurve(rng(), i / count)
    const groupPart = rawScore * 0.35
    const koPart = rawScore * 0.65 * (scenario === "complete" || scenario === "knockout" ? 1 : scenario === "group-md3" ? 0.4 : 0)
    const total = Math.round((groupPart + koPart) * 10) / 10

    managers.push({
      id: `mgr_${i.toString().padStart(3, "0")}`,
      displayName: `${first} ${last}`,
      avatarHue: Math.floor(rng() * 360),
      isBot: i !== 0,                  // index 0 is "you"
      rank: 0,                         // assigned after sort
      weightedScore: total,
      groupPoints: Math.round(groupPart * 10) / 10,
      knockoutPoints: Math.round(koPart * 10) / 10,
      cardsHeld: 11 + Math.floor(rng() * 12),
      starterCount: scenario === "pre" ? 6 + Math.floor(rng() * 3) : 8,
      captainCode: pickCaptainCode(rng),
      cashBalanceUsd: Math.round(rng() * 80 * 100) / 100,
      joinedAt: stepDate("2026-04-01", Math.floor(rng() * 35)),
      squadValueUsd: 30 + Math.floor(rng() * 400),
      isCurrentUser: i === 0,
    })
  }

  managers.sort((a, b) => b.weightedScore - a.weightedScore)
  managers.forEach((m, idx) => { m.rank = idx + 1 })

  // Force "you" into a satisfying preview position — top-10% so the
  // claim card on the wallet renders with a winner-tier badge.
  const youIdx = managers.findIndex((m) => m.isCurrentUser)
  if (youIdx > 0 && scenario === "complete") {
    const targetRank = Math.max(2, Math.floor(count * 0.05))
    const you = managers.splice(youIdx, 1)[0]
    you.rank = targetRank
    you.weightedScore = managers[targetRank - 1].weightedScore + 0.4
    managers.splice(targetRank - 1, 0, you)
    managers.forEach((m, idx) => { m.rank = idx + 1 })
  }

  return managers
}

function scenarioSalt(scenario: PreviewScenario): number {
  return { pre: 1, "group-md1": 2, "group-md3": 3, knockout: 4, complete: 5 }[scenario]
}

function curveForScenario(scenario: PreviewScenario): (u: number, p: number) => number {
  switch (scenario) {
    case "pre":
      return () => 0
    case "group-md1":
      return (u) => 4 + u * 12
    case "group-md3":
      return (u) => 22 + u * 35
    case "knockout":
      return (u) => 55 + u * 60
    case "complete":
      return (u) => 95 + u * 110 + (u > 0.95 ? 35 : 0) // long tail at the top
  }
}

function pickCaptainCode(rng: () => number): string {
  const stars = ["ARG", "FRA", "BRA", "ENG", "POR", "ESP", "GER", "NED", "BEL", "URU"]
  return stars[Math.floor(rng() * stars.length)]
}

function stepDate(startIso: string, days: number): string {
  const d = new Date(startIso + "T00:00:00Z")
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// ---- queued rewards (mock) ------------------------------------------

const S26_27_KICKOFF = "2026-08-15T00:00:00Z"

/**
 * Generates one mock reward per active competition the manager would
 * have qualified for. In the live system the rank a user finishes at
 * varies per competition (different leaderboards), but for visual
 * iteration we reuse the same overall rank across each comp so every
 * comp pack shows up on the wallet preview.
 *
 * Pass an explicit `competitionIds` array to scope output (e.g. just
 * Vicente's). Default returns one reward for the lineup comp so the
 * preview screen renders a single well-known badge.
 */
export function rewardsForRank(
  rank: number,
  totalManagers: number,
  tournamentId: string,
  competitionIds: string[] = ["wc2026-vicentes"],
): UiReward[] {
  const tier = tierForRank(rank, totalManagers)
  if (!tier) return []
  return competitionIds.map((compId) => ({
    id: `prize_${tournamentId}_${compId}_${rank}_${tier}`,
    managerId: `mgr_000`,
    tournamentId,
    competitionId: compId,
    rank,
    tier,
    status: "queued" as const,
    awardedAt: "2026-07-19T22:00:00Z",
    claimedAt: null,
    unlocksAt: S26_27_KICKOFF,
  }))
}

// ---- standings filter for in-progress scenarios ---------------------

export function standingsForScenario(
  scenario: PreviewScenario,
  full: GroupStanding[],
): GroupStanding[] {
  if (scenario === "pre") {
    return full.map((s) => ({
      ...s,
      played: 0, won: 0, drawn: 0, lost: 0,
      goalsFor: 0, goalsAgainst: 0, goalDiff: 0, points: 0,
    }))
  }
  if (scenario === "group-md1") {
    return full.map((s) => ({
      ...s,
      played: Math.min(s.played, 1),
      won: s.played >= 1 ? Math.min(s.won, 1) : 0,
      drawn: s.played >= 1 ? Math.min(s.drawn, 1) : 0,
      lost: s.played >= 1 ? Math.min(s.lost, 1) : 0,
      points: s.played >= 1 ? Math.min(s.points, 3) : 0,
    }))
  }
  return full
}

// ---- mock match log generator ---------------------------------------
//
// Produces a realistic, deterministic per-player match log that the
// PlayerDetail screen renders against in /dev/preview. Same shape as
// the real /api/match-log response so the component's aggregator and
// performance-bar graph behave exactly like prod.
//
// The generator scales the output by the player's overall rating
// (better players score more, save more, etc.) and shapes per-match
// stats around their position so a GK never racks up assists, a
// striker rarely posts saves, and so on. Group-stage matches use the
// canonical WC '22 group fixtures (team A vs B for matchday 1, etc.)
// from the WC2022_BUNDLE so opponent abbreviations look real.

interface MockMatchLogOptions {
  scenario: PreviewScenario
  /** ISO 3-letter codes of opponents per matchday. Defaults to 7 generic codes. */
  opponents?: string[]
}

const DEFAULT_OPPONENTS: { tla: string; name: string }[] = [
  { tla: "ENG", name: "England" },
  { tla: "BRA", name: "Brazil" },
  { tla: "ARG", name: "Argentina" },
  { tla: "FRA", name: "France" },
  { tla: "POR", name: "Portugal" },
  { tla: "ESP", name: "Spain" },
  { tla: "GER", name: "Germany" },
]

/**
 * Per-position score envelopes for a single matchday. Numbers are
 * intentionally conservative — we want the preview log to feel
 * plausible, not packed with every event.
 */
const POSITION_PROFILE: Record<
  Player["position"],
  {
    goalsRange: [number, number]
    assistsRange: [number, number]
    savesRange: [number, number]
    keyPassesRange: [number, number]
    tacklesRange: [number, number]
    interceptionsRange: [number, number]
    cleanSheetOdds: number      // probability per match
    yellowOdds: number
  }
> = {
  GK:  { goalsRange: [0, 0], assistsRange: [0, 0], savesRange: [1, 7], keyPassesRange: [0, 1], tacklesRange: [0, 0], interceptionsRange: [0, 0], cleanSheetOdds: 0.45, yellowOdds: 0.05 },
  DEF: { goalsRange: [0, 1], assistsRange: [0, 1], savesRange: [0, 0], keyPassesRange: [0, 2], tacklesRange: [1, 5], interceptionsRange: [0, 4], cleanSheetOdds: 0.40, yellowOdds: 0.18 },
  MID: { goalsRange: [0, 1], assistsRange: [0, 2], savesRange: [0, 0], keyPassesRange: [0, 4], tacklesRange: [0, 4], interceptionsRange: [0, 3], cleanSheetOdds: 0.30, yellowOdds: 0.12 },
  FWD: { goalsRange: [0, 2], assistsRange: [0, 1], savesRange: [0, 0], keyPassesRange: [0, 2], tacklesRange: [0, 1], interceptionsRange: [0, 1], cleanSheetOdds: 0.20, yellowOdds: 0.10 },
}

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h = (h ^ s.charCodeAt(i)) >>> 0
    h = (h + ((h << 1) | (h << 4) | (h << 7) | (h << 8) | (h << 24))) >>> 0
  }
  return h >>> 0
}

function pickInRange(rng: () => number, [lo, hi]: [number, number], skill: number): number {
  // Skill in [0..1] biases the result toward the upper end.
  const t = rng() * 0.7 + skill * 0.3
  return Math.round(lo + (hi - lo) * t)
}

/**
 * Build a deterministic match log for a player. Reload-stable: same
 * player.id + scenario yields the same events.
 */
export function generateMockMatchLog(
  player: Player,
  { scenario, opponents }: MockMatchLogOptions,
): MatchLogEvent[] {
  // How many matchdays the scenario has surfaced so far.
  const matchdayCount = matchdaysForScenario(scenario)
  if (matchdayCount === 0) return []

  const seed = hashString(`${player.id}:${scenario}`)
  const rng = mulberry32(seed)
  const profile = POSITION_PROFILE[player.position]
  // Player skill normalized — top-rated stars hit the upper end of
  // each stat envelope more often, lower-rated players closer to the
  // lower bound.
  const skill = Math.max(0, Math.min(1, (player.rating - 65) / 30))

  const opponentList = opponents ?? DEFAULT_OPPONENTS.slice(0, matchdayCount).map((o) => o.tla)
  const events: MatchLogEvent[] = []

  for (let md = 1; md <= matchdayCount; md++) {
    const opponentTla = opponentList[md - 1] ?? `T${md}`
    const opponentName =
      DEFAULT_OPPONENTS.find((o) => o.tla === opponentTla)?.name ?? opponentTla

    // Minutes — most starters play 70-95, rotation/injuries trim
    // ~15% of fixtures to a sub appearance.
    const fullMatch = rng() > 0.15
    const minutes = fullMatch
      ? Math.round(70 + rng() * 25)
      : Math.round(15 + rng() * 35)

    const goals     = fullMatch ? pickInRange(rng, profile.goalsRange, skill) : 0
    const assists   = fullMatch ? pickInRange(rng, profile.assistsRange, skill) : 0
    const saves     = pickInRange(rng, profile.savesRange, skill)
    const keyPasses = pickInRange(rng, profile.keyPassesRange, skill)
    const tackles   = pickInRange(rng, profile.tacklesRange, skill)
    const intercepts = pickInRange(rng, profile.interceptionsRange, skill)
    const blocks    = Math.round(rng() * 2)
    const cleanSheet = rng() < profile.cleanSheetOdds
    const goalsConceded = cleanSheet ? 0 : Math.round(rng() * 2)
    const yellow   = rng() < profile.yellowOdds ? 1 : 0
    const red      = 0
    const passCompletionPct = Math.round(70 + rng() * 25)
    // Shots on target loosely correlated with goals + position.
    const shotsOnTarget = player.position === "FWD"
      ? Math.max(goals, Math.round(rng() * 4))
      : player.position === "MID"
        ? Math.round(rng() * 2)
        : 0
    // Dribbles: FWD/MID active stat, DEF/GK rare.
    const dribblesCompleted = player.position === "FWD"
      ? Math.round(rng() * 4)
      : player.position === "MID"
        ? Math.round(rng() * 3)
        : 0

    // Approximate fantasy points — close enough that the bar graph
    // visualises sensibly. Real scoring happens server-side. Tracks
    // the locked spec: MOTM dropped, FWD shots/dribbles/keyPasses ×1,
    // MID dribbles ×0.5, DEF blocks ×0.5, GK saves floored per 3.
    const pos = player.position
    const totalPoints =
      (minutes >= 60 ? 2 : 1) +
      goals * (pos === "GK" ? 10 : pos === "DEF" ? 6 : pos === "MID" ? 5 : 4) +
      assists * 3 +
      (cleanSheet && (pos === "DEF" || pos === "GK") ? 4 : 0) +
      (yellow ? -1 : 0) +
      Math.floor(saves / 3) * 1 +
      (pos === "MID" ? keyPasses * 1 + tackles * 0.5 + intercepts * 0.5 + dribblesCompleted * 0.5 : 0) +
      (pos === "DEF" ? tackles * 0.5 + intercepts * 0.5 + blocks * 0.5 : 0) +
      (pos === "FWD" ? shotsOnTarget * 1 + dribblesCompleted * 1 + keyPasses * 1 : 0)

    events.push({
      matchId: `mock_${player.id}_md${md}`,
      matchday: md,
      opponentTla,
      opponentName,
      goals,
      assists,
      minutesPlayed: minutes,
      cleanSheet,
      yellowCards: yellow,
      redCards: red,
      totalPoints: Math.round(totalPoints * 10) / 10,
      keyPasses,
      passCompletionPct,
      saves,
      goalsConceded,
      tacklesWon: tackles,
      interceptions: intercepts,
      blocks,
      shotsOnTarget,
      dribblesCompleted,
    })
  }

  return events
}

function matchdaysForScenario(scenario: PreviewScenario): number {
  switch (scenario) {
    case "pre":         return 0
    case "group-md1":   return 1
    case "group-md3":   return 3
    case "knockout":    return 5   // group + R16 + QF
    case "complete":    return 7   // group + KO bracket
  }
}

// ---- mock comp score series (team logs section) ---------------------
//
// Drives /team's Logs section against deterministic round-by-round
// scores. The shape mirrors the /api/user-comp-scores response so the
// LogsSection component renders without a fetch when this is supplied
// as initialSeries.

export interface MockCompScoreRow {
  roundId: string
  roundLabel: string
  roundNumber: number
  stage: "group" | "knockout"
  lockAt: string
  points: number
  hasPlayed: boolean
}

const ROUND_LABELS: { num: number; label: string; stage: "group" | "knockout" }[] = [
  { num: 1, label: "MD1",  stage: "group" },
  { num: 2, label: "MD2",  stage: "group" },
  { num: 3, label: "MD3",  stage: "group" },
  { num: 4, label: "R32",  stage: "knockout" },
  { num: 5, label: "R16",  stage: "knockout" },
  { num: 6, label: "QF",   stage: "knockout" },
  { num: 7, label: "SF",   stage: "knockout" },
  { num: 8, label: "F",    stage: "knockout" },
]

export function generateMockCompScoreSeries(
  scenario: PreviewScenario,
  compId: string,
): { series: MockCompScoreRow[]; totalPoints: number } {
  const playedCount = matchdaysForScenario(scenario)
  const rng = mulberry32(hashString(`compScores:${compId}:${scenario}`))
  let totalPoints = 0
  const series = ROUND_LABELS.map(({ num, label, stage }) => {
    const hasPlayed = num <= playedCount
    // Knockout rounds tend to score higher (captain bumps + clutch
    // performers); group stage is steadier. Scale lightly per round.
    const base = stage === "knockout" ? 18 + rng() * 22 : 8 + rng() * 16
    const points = hasPlayed ? Math.round(base * 10) / 10 : 0
    if (hasPlayed) totalPoints += points
    return {
      roundId: `${compId}_r${num}`,
      roundLabel: label,
      roundNumber: num,
      stage,
      lockAt: stepDate("2026-06-11", num * 4) + "T16:00:00Z",
      points,
      hasPlayed,
    }
  })
  return { series, totalPoints: Math.round(totalPoints * 10) / 10 }
}

// ---- mock analyze match log (team analyze section) ------------------
//
// AnalyzeSection's MatchLogRow has slightly different fields than the
// MatchLogEvent shape used by PlayerDetail (it carries comp-stat
// fields like goalsInBox / freekickGoals that some comps surface in
// their summary line). We synthesize a row by extending the base
// match-log generator with conservative comp-stat values so the
// AnalyzeSection summary copy renders with non-zero numbers where
// realistic.

export interface MockAnalyzeMatchRow {
  matchId: string
  matchday: number
  opponentTla: string | null
  goals: number
  assists: number
  yellowCards: number
  redCards: number
  totalPoints: number
  penaltyGoals?: number
  saves?: number
  goalsConceded?: number
  cleanSheet?: boolean
  tacklesWon?: number
  interceptions?: number
  blocks?: number
  keyPasses?: number
  shotsOnTarget?: number
  dribblesCompleted?: number
  passCompletionPct?: number | null
}

export function generateMockAnalyzeLog(
  player: Player,
  scenario: PreviewScenario,
): MockAnalyzeMatchRow[] {
  // Reuse the canonical match-log generator and project onto the
  // analyze shape — same per-player determinism, same realistic stat
  // ranges. Comp-stat fields default to a fraction of the base goal
  // count for outfield players (most goals are in-box).
  const base: MatchLogEvent[] = generateMockMatchLog(player, { scenario })
  return base.map((b) => ({
    matchId: b.matchId,
    matchday: b.matchday,
    opponentTla: b.opponentTla,
    goals: b.goals,
    assists: b.assists,
    yellowCards: b.yellowCards,
    redCards: b.redCards,
    totalPoints: b.totalPoints,
    // ~15% of goals modelled as penalties — matches typical WC ratio.
    penaltyGoals: Math.round(b.goals * 0.15),
    saves: b.saves,
    goalsConceded: b.goalsConceded,
    cleanSheet: b.cleanSheet,
    tacklesWon: b.tacklesWon,
    interceptions: b.interceptions,
    blocks: b.blocks,
    keyPasses: b.keyPasses,
    shotsOnTarget: b.shotsOnTarget,
    dribblesCompleted: b.dribblesCompleted,
    passCompletionPct: b.passCompletionPct,
  }))
}

// ---- mock owned cards (team analyze section card picker) ------------
//
// Wraps a list of Players into PlayerCard rows so AnalyzeSection's
// picker has something to render in /dev/preview. The mock owner is
// the bot user ('mgr_000' from generateMockManagers).

export function generateMockOwnedCards(players: Player[]): PlayerCard[] {
  const acquired = new Date("2026-04-15T10:00:00Z")
  return players.map((player, i) => ({
    id: `mock_card_${player.id}`,
    playerId: player.id,
    player,
    mintNumber: 100 + i,
    ownerId: "mgr_000",
    isListed: false,
    listPrice: null,
    listExpiresAt: null,
    acquiredAt: acquired,
  }))
}

// ---- mock per-round player breakdowns (team logs popup) ------------
//
// When the user taps a bar in the team Logs section we open RoundPeek
// — the popup that lists every player's contribution for that round.
// This generator produces the contribution list deterministically per
// (compId, roundNumber) so flipping scenarios + comps stays stable
// across reloads.
//
// Squad shape: 8 starters in the canonical 1-3-3-1 plus 3 bench so
// the popup can surface DNP rows alongside scorers (matches what a
// real squad looks like in production).

interface MockSquadSlot {
  player: Player
  isStarter: boolean
  isCaptain: boolean
}

function defaultPreviewSquad(): MockSquadSlot[] {
  // Pull a curated, diverse 11 from the seed roster. Prefer
  // World-Class names so the popup feels recognisable; fall back to
  // any-rank lookups if the seed shape changes.
  const findOr = (id: string, fallback: (p: Player) => boolean): Player | null => {
    const byId = ALL_PLAYERS.find((p) => p.id === id)
    if (byId) return byId
    return ALL_PLAYERS.find(fallback) ?? null
  }
  // FWD x1, MID x3, DEF x3, GK x1, plus 3 bench (any).
  const captain = findOr("e-fwd-1", (p) => p.position === "FWD")  // Mbappé
  const mid1    = findOr("e-mid-2", (p) => p.position === "MID")  // KDB
  const mid2    = findOr("e-mid-9", (p) => p.position === "MID")  // Rodri
  const mid3    = findOr("e-mid-3", (p) => p.position === "MID")  // Pedri
  const def1    = findOr("e-def-1", (p) => p.position === "DEF")  // VVD
  const def2    = findOr("e-def-3", (p) => p.position === "DEF")  // Koundé
  const def3    = findOr("e-def-5", (p) => p.position === "DEF")  // Theo
  const gk      = findOr("e-gk-1",  (p) => p.position === "GK")   // Courtois
  const bench1  = findOr("e-fwd-3", (p) => p.position === "FWD")  // Vinícius
  const bench2  = findOr("e-mid-7", (p) => p.position === "MID")  // Yamal
  const bench3  = findOr("s-def-1", (p) => p.position === "DEF")  // Marquinhos

  const slots: MockSquadSlot[] = []
  for (const p of [captain, mid1, mid2, mid3, def1, def2, def3, gk]) {
    if (p) slots.push({ player: p, isStarter: true, isCaptain: p === captain })
  }
  for (const p of [bench1, bench2, bench3]) {
    if (p) slots.push({ player: p, isStarter: false, isCaptain: false })
  }
  return slots
}

/**
 * Build the per-player contribution list for a single round.
 *
 * Scenario controls how many rounds have actually been played; the
 * caller passes a `roundNumber` corresponding to ROUND_LABELS[i].num.
 * Bench rows always render as DNP (in the simple preview model the
 * bench never comes on).
 */
export function generateMockRoundBreakdown({
  compId, roundNumber, squad,
}: {
  compId: string
  roundNumber: number
  squad?: MockSquadSlot[]
}): RoundPlayerContribution[] {
  const slots = squad ?? defaultPreviewSquad()
  const seed = hashString(`round:${compId}:${roundNumber}`)
  const rng = mulberry32(seed)
  const stage: "group" | "knockout" = roundNumber <= 3 ? "group" : "knockout"

  return slots.map((slot) => {
    if (!slot.isStarter) {
      return {
        playerId: slot.player.id,
        playerName: slot.player.shortName ?? slot.player.name,
        position: slot.player.position,
        isCaptain: false,
        points: 0,
        played: false,
      }
    }

    // Reuse per-player envelope so a striker's points feel like a
    // striker's points round-over-round. Skill scaled by overall
    // rating — Mbappé tends to outscore a regular DEF.
    const profile = POSITION_PROFILE[slot.player.position]
    const skill = Math.max(0, Math.min(1, (slot.player.rating - 65) / 30))
    // Slight per-row noise so a single round isn't uniform across the
    // squad. Bumps slightly for knockouts (clutch goal multipliers).
    const noise = rng() * 0.4 + (stage === "knockout" ? 0.1 : 0)
    const goals    = pickInRange(rng, profile.goalsRange,    Math.min(1, skill + noise * 0.5))
    const assists  = pickInRange(rng, profile.assistsRange,  Math.min(1, skill + noise * 0.5))
    const yellow   = rng() < profile.yellowOdds ? 1 : 0
    const cleanSheet = rng() < profile.cleanSheetOdds
    const saves      = pickInRange(rng, profile.savesRange, skill)
    const tackles    = pickInRange(rng, profile.tacklesRange, skill)
    const intercepts = pickInRange(rng, profile.interceptionsRange, skill)
    const keyPasses  = pickInRange(rng, profile.keyPassesRange, skill)

    // Approximate fantasy points — close to scoring.ts ranges so the
    // popup sums roughly match the LogsSection bar total. Captain
    // gets the 1.5x multiplier baked in here. MOTM bonus + chance-
    // created bonus dropped to match the locked scoring spec.
    const pos = slot.player.position
    let pts =
      2 + // appearance
      goals * (pos === "GK" ? 10 : pos === "DEF" ? 6 : pos === "MID" ? 5 : 4) +
      assists * 3 +
      (cleanSheet && (pos === "DEF" || pos === "GK") ? 4 : 0) +
      Math.floor(saves / 3) * 1 +
      (pos === "MID" || pos === "FWD" ? keyPasses * 1 : 0) +
      (pos === "DEF" || pos === "MID" ? tackles * 0.5 + intercepts * 0.5 : 0) +
      (yellow ? -1 : 0)

    if (slot.isCaptain) pts *= 1.5

    return {
      playerId: slot.player.id,
      playerName: slot.player.shortName ?? slot.player.name,
      position: slot.player.position,
      isCaptain: slot.isCaptain,
      points: Math.round(pts * 10) / 10,
      played: true,
    }
  })
}

// ---- mock leaderboard data (production /leaderboard surface) --------
//
// Drives the real Leaderboard component in /dev/preview against
// deterministic mock data. Same shapes as the live API responses so
// the component renders without any fetch — the chrome (your
// position card, rankings list, prize pool widget) reads exactly
// like production.

export interface MockLeaderboardEntry {
  rank: number
  userId: string
  displayName: string
  points: number
}

export interface MockRoundInfo {
  id: string
  roundLabel: string
  roundNumber: number
  stage: "group" | "knockout"
  firstKickoffAt: string
  lockAt: string
}

export interface MockPoolSnapshot {
  accruedUsdc: number
  activeUsers: number
  placesPaid: number
}

export interface MockPrizePoolData {
  accruedUsdc: number
  paidOutUsdc: number
  pendingPayoutUsdc: number
  activeUsers: number
  placesPaid: number
}

/**
 * Adapt a MockManager list to the leaderboard entry + user-row +
 * total-active shape the production Leaderboard component consumes.
 * The current user (mgr_000 by convention) is also returned as
 * `userEntry` so the YourPosition card has something to render.
 */
export function generateMockLeaderboardEntries(
  scenario: PreviewScenario,
  totalManagers = 80,
): {
  entries: MockLeaderboardEntry[]
  userEntry: MockLeaderboardEntry | null
  totalActive: number
} {
  const managers = generateMockManagers(scenario, totalManagers)
  const sorted = [...managers].sort((a, b) => b.weightedScore - a.weightedScore)
  // Top 50 is plenty for the rendered list — production paginates
  // anyway, and the YourPosition card surfaces the user separately.
  const entries = sorted.slice(0, 50).map((m, i) => ({
    rank: i + 1,
    userId: m.id,
    displayName: m.displayName,
    points: m.weightedScore,
  }))
  const userIndex = sorted.findIndex((m) => m.isCurrentUser)
  const userEntry = userIndex === -1
    ? null
    : {
        rank: userIndex + 1,
        userId: sorted[userIndex].id,
        displayName: sorted[userIndex].displayName,
        points: sorted[userIndex].weightedScore,
      }
  return { entries, userEntry, totalActive: managers.length }
}

/**
 * 8-round bracket (MD1-MD3 + R32 + R16 + QF + SF + F) with lock_at
 * timestamps spread around June-July 2026. The scenario controls how
 * many rounds have ALREADY locked — lockAt sits in the past for
 * those, in the future for the rest. Drives the Last Round tab gate.
 */
export function generateMockCompRounds(
  scenario: PreviewScenario,
  compId: string,
): MockRoundInfo[] {
  const playedCount = matchdaysForScenario(scenario)
  // Anchor "now" to the project's current date so the lock_at offsets
  // make sense relative to whatever day the preview is loaded on.
  const nowMs = Date.now()
  const dayMs = 24 * 60 * 60 * 1000
  return ROUND_LABELS.map(({ num, label, stage }) => {
    // Locked rounds: 4 days apart, ending one day before "today".
    // Future rounds: 4 days apart, starting one day after "today".
    const offsetDays = num <= playedCount
      ? -((playedCount - num) * 4 + 1)
      : ((num - playedCount) * 4) + 1
    const lockAt = new Date(nowMs + offsetDays * dayMs).toISOString()
    return {
      id: `${compId}_r${num}`,
      roundLabel: label,
      roundNumber: num,
      stage,
      firstKickoffAt: lockAt,
      lockAt,
    }
  })
}

/**
 * Pool snapshot used inside Leaderboard for the per-row Pool Share
 * Estimate. Pool size scales with active-user count — same heuristic
 * as the live trigger (more managers = more trades = more pool).
 */
export function generateMockPoolSnapshot(
  scenario: PreviewScenario,
  totalActive: number,
): MockPoolSnapshot {
  const rng = mulberry32(hashString(`pool:${scenario}:${totalActive}`))
  // Pool ramps with scenario progression — pre-tournament has barely
  // any accrual, complete has the full bake.
  const ramp = matchdaysForScenario(scenario) / 7
  const accruedUsdc = Math.round((100 + 60 * totalActive * ramp + rng() * 200) * 100) / 100
  const placesPaid = Math.max(1, Math.round(totalActive * 0.1))
  return { accruedUsdc, activeUsers: totalActive, placesPaid }
}

/**
 * Variant of the above for the embedded PrizePoolWidget — same
 * underlying numbers, plus the paidOut + pending fields the widget
 * renders. We fake paidOut at 40% of accrued in the `complete`
 * scenario (post-final settlement) and 0 elsewhere.
 */
export function generateMockPrizePoolData(
  scenario: PreviewScenario,
  totalActive: number,
): MockPrizePoolData {
  const base = generateMockPoolSnapshot(scenario, totalActive)
  const paidOutUsdc = scenario === "complete"
    ? Math.round(base.accruedUsdc * 0.4 * 100) / 100
    : 0
  return {
    accruedUsdc: base.accruedUsdc,
    paidOutUsdc,
    pendingPayoutUsdc: 0,
    activeUsers: base.activeUsers,
    placesPaid: base.placesPaid,
  }
}

// ---- mock marketplace listings (browse tab) -------------------------
//
// Adapts the seed roster into ListingData rows the production
// /marketplace component renders against. Distribution mirrors a
// realistic mid-tournament market: top players priced highest,
// per-row noise on price + offer count, deterministic per scenario.

export interface MockMarketplaceStats {
  totalListings: number
  totalVolume: number
  totalTrades: number
  prizePool: number
}

const SELLER_NAMES = [
  "Niklas Quartz", "Camila Crest", "Jovan Quartz", "Zeno Slate", "Mira Frost",
  "Luka Vega", "Saif Halo", "Nia Storm", "Ren Jade", "Pia Onyx",
]

/**
 * Build a realistic browse-tab listings page.
 * Returns a typed pair of listings + summary stats matching the
 * shape /api/listings would have returned in production.
 */
export function generateMockMarketplaceListings(
  scenario: PreviewScenario,
  count = 24,
): { listings: ListingData[]; stats: MockMarketplaceStats } {
  const rng = mulberry32(hashString(`market:${scenario}`))
  // Sample players roughly ordered by rating so the rows feel
  // recognisable. Slice rather than shuffle so reloads stay stable.
  const sampledPlayers = [...ALL_PLAYERS]
    .sort((a, b) => b.rating - a.rating)
    .slice(0, count)

  const listings: ListingData[] = sampledPlayers.map((player, i) => {
    // Price loosely tracks overall rating with per-listing noise.
    // Top players (rating 90+) sit in the $15-$30 band, mid 80s
    // in the $5-$15 band, lower in the $1-$5 band.
    const ratingBand = player.rating >= 90 ? 18 : player.rating >= 85 ? 8 : 3
    const price = Math.round((ratingBand + rng() * ratingBand * 0.6) * 100) / 100
    const offerCount = rng() < 0.4 ? Math.floor(rng() * 4) + 1 : 0
    const highestOffer = offerCount > 0 ? Math.round((price * (0.7 + rng() * 0.25)) * 100) / 100 : null
    const sellerName = SELLER_NAMES[i % SELLER_NAMES.length]
    const card: PlayerCard = {
      id: `mock_listing_card_${player.id}`,
      playerId: player.id,
      player,
      mintNumber: 100 + i,
      ownerId: `mock_seller_${i}`,
      isListed: true,
      listPrice: price,
      listExpiresAt: null,
      acquiredAt: new Date("2026-04-01T00:00:00Z"),
    }
    return {
      cardId: card.id,
      playerId: player.id,
      sellerId: card.ownerId,
      sellerName,
      price,
      mintNumber: card.mintNumber,
      offerCount,
      highestOffer,
      listExpiresAt: null,
      card,
    }
  })

  const totalVolume = Math.round(listings.reduce((s, l) => s + l.price, 0) * 100) / 100
  const stats: MockMarketplaceStats = {
    totalListings: listings.length,
    totalVolume,
    totalTrades: Math.round(listings.length * (1.2 + rng())),
    prizePool: Math.round(totalVolume * 0.05 * 100) / 100,
  }
  return { listings, stats }
}

// ---- export for renderers -------------------------------------------

export const PREVIEW_TOURNAMENT = WC2022_BUNDLE.tournament
