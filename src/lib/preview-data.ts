// Mock data for /dev/preview — populates every screen with realistic
// fixtures + manager activity without touching Supabase.
//
// All generation is deterministic: seeded pseudo-random output so
// reloading the preview page lands on the same managers, scores, and
// rewards. That makes screenshots stable while iterating on UI.
//
// Once the real simulation orchestrator (Phase 2) ships, the same
// shapes flow off /api/admin/run-simulation; the preview page can
// flip its source without changing the renderers.

import type { GroupStanding } from "@/types/fixtures"
import { WC2022_BUNDLE } from "@/data/wc2022-reference"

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
  // claim card on the rewards page renders as the elite-bundle tier.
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

// ---- queued rewards (claim pack tier) -------------------------------

export type RewardType = "elite_bundle" | "elite_card" | "pack" | "starter_pack"
export type RewardStatus = "queued" | "delivered"

export interface MockReward {
  id: string
  managerId: string
  tournamentId: string
  phase: "group" | "final"
  rank: number
  rewardType: RewardType
  status: RewardStatus
  awardedAt: string
  deliveredAt: string | null
  // Pack-flavour fields, used by the claim pack card to render the
  // tier-specific copy. Mirrors what /api/rewards/claim will return.
  tierLabel: string
  packArt: "gold" | "cream"
  guaranteedRarity: "elite" | "common"
  cardCount: number
}

export function rewardsForRank(rank: number, totalManagers: number, tournamentId: string): MockReward[] {
  const ratio = rank / totalManagers
  const rewards: MockReward[] = []
  if (ratio <= 0.10) {
    rewards.push(makeReward(rank, tournamentId, "elite_bundle"))
  } else if (ratio <= 0.15) {
    rewards.push(makeReward(rank, tournamentId, "elite_card"))
  } else if (ratio <= 0.30) {
    rewards.push(makeReward(rank, tournamentId, "pack"))
  } else {
    rewards.push(makeReward(rank, tournamentId, "starter_pack"))
  }
  return rewards
}

function makeReward(rank: number, tournamentId: string, type: RewardType): MockReward {
  const meta: Record<RewardType, { label: string; art: "gold" | "cream"; rarity: "elite" | "common"; count: number }> = {
    elite_bundle: { label: "Elite Bundle",  art: "gold",  rarity: "elite",  count: 11 },
    elite_card:   { label: "Elite Card",    art: "gold",  rarity: "elite",  count: 1  },
    pack:         { label: "Free Pack",     art: "cream", rarity: "common", count: 11 },
    starter_pack: { label: "Starter Pack",  art: "cream", rarity: "common", count: 11 },
  }
  const m = meta[type]
  return {
    id: `prize_${tournamentId}_${rank}_${type}`,
    managerId: `mgr_000`,
    tournamentId,
    phase: "final",
    rank,
    rewardType: type,
    status: "queued",
    awardedAt: "2026-07-19T22:00:00Z",
    deliveredAt: null,
    tierLabel: m.label,
    packArt: m.art,
    guaranteedRarity: m.rarity,
    cardCount: m.count,
  }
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

// ---- export for renderers -------------------------------------------

export const PREVIEW_TOURNAMENT = WC2022_BUNDLE.tournament
