import { type Player, type PlayerRank, type Position, type PlayerCard, type Pack } from "@/types"
import { WORLD_CLASS_PLAYERS, ELITE_PLAYERS, SQUAD_PLAYERS } from "@/data/players"

// Pack generation algorithm
// Guarantees: 1 GK, 1 DEF, 1 MID, 1 FWD minimum
// Constraints: max 2 per national team, max 2 GK, min 6 Common
// Rarity: ~60-70% chance of at least 1 Elite, 2-3 Standard, rest Common

function weightedRandom<T>(items: T[], weights: number[]): T {
  const totalWeight = weights.reduce((sum, w) => sum + w, 0)
  let random = Math.random() * totalWeight
  for (let i = 0; i < items.length; i++) {
    random -= weights[i]
    if (random <= 0) return items[i]
  }
  return items[items.length - 1]
}

function shuffleArray<T>(arr: T[]): T[] {
  const shuffled = [...arr]
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
  }
  return shuffled
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

function generateCardId(): string {
  return `card-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
}

interface PackConstraints {
  nationalityCounts: Record<string, number>
  positionCounts: Record<Position, number>
  rankCounts: Record<PlayerRank, number>
  selectedPlayerIds: Set<string>
}

function canAddPlayer(player: Player, constraints: PackConstraints): boolean {
  // Max 2 from same nationality
  if ((constraints.nationalityCounts[player.nationalityCode] || 0) >= 2) return false
  // Max 2 GKs
  if (player.position === "GK" && (constraints.positionCounts["GK"] || 0) >= 2) return false
  // No duplicate players
  if (constraints.selectedPlayerIds.has(player.id)) return false
  return true
}

function addToConstraints(player: Player, constraints: PackConstraints): void {
  constraints.nationalityCounts[player.nationalityCode] = (constraints.nationalityCounts[player.nationalityCode] || 0) + 1
  constraints.positionCounts[player.position] = (constraints.positionCounts[player.position] || 0) + 1
  constraints.rankCounts[player.rank] = (constraints.rankCounts[player.rank] || 0) + 1
  constraints.selectedPlayerIds.add(player.id)
}

function pickPlayerFromPool(
  pool: Player[],
  position: Position | null,
  constraints: PackConstraints
): Player | null {
  const filtered = pool.filter((p) => {
    if (position && p.position !== position) return false
    return canAddPlayer(p, constraints)
  })
  if (filtered.length === 0) return null
  return pickRandom(filtered)
}

export function generatePack(userId: string, totalPacksClaimed: number = 0): Pack {
  const constraints: PackConstraints = {
    nationalityCounts: {},
    positionCounts: { GK: 0, DEF: 0, MID: 0, FWD: 0 },
    rankCounts: { "world-class": 0, "elite": 0, "first-team": 0, "squad-player": 0 },
    selectedPlayerIds: new Set(),
  }

  const selectedPlayers: Player[] = []

  // Step 1: Guarantee positional minimums (1 GK, 1 DEF, 1 MID, 1 FWD)
  // These guaranteed picks are from Common pool to ensure min 6 Common
  const guaranteedPositions: Position[] = ["GK", "DEF", "MID", "FWD"]
  for (const pos of guaranteedPositions) {
    const player = pickPlayerFromPool(SQUAD_PLAYERS, pos, constraints)
    if (player) {
      selectedPlayers.push(player)
      addToConstraints(player, constraints)
    }
  }

  // Step 2: Determine rarity distribution for remaining 7 slots
  // Dynamic rarity based on how many packs have been claimed (front-loaded scarcity)
  const eliteChance = calculateEliteChance(totalPacksClaimed)
  const hasElite = Math.random() < eliteChance
  const standardCount = hasElite ? Math.floor(Math.random() * 2) + 2 : Math.floor(Math.random() * 2) + 2 // 2-3 standard

  // Step 3: Add Elite player(s) if lucky
  if (hasElite) {
    const elite = pickPlayerFromPool(WORLD_CLASS_PLAYERS, null, constraints)
    if (elite) {
      selectedPlayers.push(elite)
      addToConstraints(elite, constraints)
    }
  }

  // Step 4: Add Standard players
  for (let i = 0; i < standardCount && selectedPlayers.length < 11; i++) {
    const standard = pickPlayerFromPool(ELITE_PLAYERS, null, constraints)
    if (standard) {
      selectedPlayers.push(standard)
      addToConstraints(standard, constraints)
    }
  }

  // Step 5: Fill remaining slots with Common players
  while (selectedPlayers.length < 11) {
    const common = pickPlayerFromPool(SQUAD_PLAYERS, null, constraints)
    if (common) {
      selectedPlayers.push(common)
      addToConstraints(common, constraints)
    } else {
      // Fallback: if we run out of eligible commons, break
      break
    }
  }

  // Step 6: Verify we have enough for a legal 1-3-3-1 formation
  const posCount = { GK: 0, DEF: 0, MID: 0, FWD: 0 }
  selectedPlayers.forEach((p) => posCount[p.position]++)

  // If we don't have enough for formation, swap some commons
  if (posCount.DEF < 3) {
    const needed = 3 - posCount.DEF
    for (let i = 0; i < needed; i++) {
      // Find a swappable common (not in a required position)
      const swapIdx = selectedPlayers.findIndex(
        (p) => p.rank === "squad-player" && p.position !== "GK" && p.position !== "DEF" &&
          posCount[p.position] > (p.position === "MID" ? 3 : p.position === "FWD" ? 1 : 1)
      )
      if (swapIdx >= 0) {
        posCount[selectedPlayers[swapIdx].position]--
        const def = pickPlayerFromPool(SQUAD_PLAYERS, "DEF", constraints)
        if (def) {
          constraints.selectedPlayerIds.delete(selectedPlayers[swapIdx].id)
          selectedPlayers[swapIdx] = def
          addToConstraints(def, constraints)
          posCount.DEF++
        }
      }
    }
  }

  if (posCount.MID < 3) {
    const needed = 3 - posCount.MID
    for (let i = 0; i < needed; i++) {
      const swapIdx = selectedPlayers.findIndex(
        (p) => p.rank === "squad-player" && p.position !== "GK" && p.position !== "MID" &&
          posCount[p.position] > (p.position === "DEF" ? 3 : p.position === "FWD" ? 1 : 1)
      )
      if (swapIdx >= 0) {
        posCount[selectedPlayers[swapIdx].position]--
        const mid = pickPlayerFromPool(SQUAD_PLAYERS, "MID", constraints)
        if (mid) {
          constraints.selectedPlayerIds.delete(selectedPlayers[swapIdx].id)
          selectedPlayers[swapIdx] = mid
          addToConstraints(mid, constraints)
          posCount.MID++
        }
      }
    }
  }

  // Convert to PlayerCards
  const cards: PlayerCard[] = shuffleArray(selectedPlayers).map((player, idx) => ({
    id: generateCardId(),
    playerId: player.id,
    player,
    mintNumber: Math.floor(Math.random() * (5000)) + 1,
    ownerId: userId,
    isListed: false,
    acquiredAt: new Date(),
  }))

  return {
    id: `pack-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
    userId,
    cards,
    claimedAt: new Date(),
    isOpened: false,
  }
}

function calculateEliteChance(totalPacksClaimed: number): number {
  // Front-loaded scarcity curve
  // Early packs: ~40% chance of elite
  // Mid packs (5k-20k): ~60% chance
  // Late packs (20k+): ~70% chance
  if (totalPacksClaimed < 5000) return 0.4
  if (totalPacksClaimed < 20000) return 0.5 + (totalPacksClaimed - 5000) / 150000
  return 0.65 + Math.min(0.05, (totalPacksClaimed - 20000) / 600000)
}

export function calculatePackValue(pack: Pack): { worldClassCount: number; eliteCount: number; firstTeamCount: number; squadPlayerCount: number } {
  let worldClassCount = 0, eliteCount = 0, firstTeamCount = 0, squadPlayerCount = 0
  pack.cards.forEach((card) => {
    if (card.player.rank === "world-class") worldClassCount++
    else if (card.player.rank === "elite") eliteCount++
    else if (card.player.rank === "first-team") firstTeamCount++; else squadPlayerCount++
  })
  return { worldClassCount, eliteCount, firstTeamCount, squadPlayerCount }
}
