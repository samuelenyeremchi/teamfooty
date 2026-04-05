// Burn Mechanic
// After group stage: burn eliminated team cards → receive knockout mini-pack
// Burn 3 eliminated cards → get 3 cards from advancing teams

import { PlayerCard, Player } from "@/types"
import { ALL_PLAYERS } from "@/data/players"

// Teams eliminated after group stage (will be updated live during tournament)
// For now, empty — populated when group stage results come in
const ELIMINATED_TEAMS: string[] = []

// Teams that advanced to knockout stage
const ADVANCING_TEAMS: string[] = []

export function setEliminatedTeams(teams: string[]) {
  ELIMINATED_TEAMS.length = 0
  ELIMINATED_TEAMS.push(...teams)
}

export function setAdvancingTeams(teams: string[]) {
  ADVANCING_TEAMS.length = 0
  ADVANCING_TEAMS.push(...teams)
}

export function isEliminatedPlayer(player: Player): boolean {
  return ELIMINATED_TEAMS.includes(player.nationalityCode)
}

export function getEliminatedCards(cards: PlayerCard[]): PlayerCard[] {
  return cards.filter((c) => isEliminatedPlayer(c.player))
}

export function getActiveCards(cards: PlayerCard[]): PlayerCard[] {
  return cards.filter((c) => !isEliminatedPlayer(c.player))
}

// Generate a mini-pack from advancing team players
export function generateBurnRewardCards(
  burnCount: number,
  existingPlayerIds: Set<string>
): Player[] {
  const advancingPlayers = ALL_PLAYERS.filter(
    (p) =>
      ADVANCING_TEAMS.includes(p.nationalityCode) &&
      !existingPlayerIds.has(p.id)
  )

  if (advancingPlayers.length === 0) return []

  const rewards: Player[] = []
  const used = new Set<string>()

  for (let i = 0; i < burnCount && advancingPlayers.length > 0; i++) {
    const available = advancingPlayers.filter((p) => !used.has(p.id))
    if (available.length === 0) break

    // Weight by rank pull rates
    const roll = Math.random()
    let pool = available
    if (roll < 0.02) {
      pool = available.filter((p) => p.rank === "world-class")
      if (pool.length === 0) pool = available
    } else if (roll < 0.10) {
      pool = available.filter((p) => p.rank === "elite")
      if (pool.length === 0) pool = available
    } else if (roll < 0.35) {
      pool = available.filter((p) => p.rank === "first-team")
      if (pool.length === 0) pool = available
    } else {
      pool = available.filter((p) => p.rank === "squad-player")
      if (pool.length === 0) pool = available
    }

    const picked = pool[Math.floor(Math.random() * pool.length)]
    rewards.push(picked)
    used.add(picked.id)
  }

  return rewards
}

// Check if burn mechanic is active (only after group stage)
export function isBurnMechanicActive(): boolean {
  return ELIMINATED_TEAMS.length > 0 && ADVANCING_TEAMS.length > 0
}
