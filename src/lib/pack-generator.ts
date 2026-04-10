import { type Player, type PlayerRank, type Position, type PlayerCard, type Pack } from "@/types"
import { ALL_PLAYERS } from "@/data/players"

// Pack generation algorithm — V2 with correct pull rates
// Pull rates per card: WC 2%, Elite 8%, First Team 25%, Squad Player 65%
// Guarantees: 1 GK, 1 DEF, 1 MID, 1 FWD minimum
// Constraints: max 2 per nationality, max 2 GK, no duplicate players

const PULL_RATES: { rank: PlayerRank; weight: number }[] = [
  { rank: "world-class", weight: 2 },
  { rank: "elite", weight: 8 },
  { rank: "first-team", weight: 25 },
  { rank: "squad-player", weight: 65 },
]

// Build rank pools once at module load
const RANK_POOLS: Record<PlayerRank, Player[]> = {
  "world-class": ALL_PLAYERS.filter((p) => p.rank === "world-class"),
  "elite": ALL_PLAYERS.filter((p) => p.rank === "elite"),
  "first-team": ALL_PLAYERS.filter((p) => p.rank === "first-team"),
  "squad-player": ALL_PLAYERS.filter((p) => p.rank === "squad-player"),
}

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

function rollRank(): PlayerRank {
  return weightedRandom(
    PULL_RATES.map((r) => r.rank),
    PULL_RATES.map((r) => r.weight)
  )
}

interface PackConstraints {
  nationalityCounts: Record<string, number>
  positionCounts: Record<Position, number>
  rankCounts: Record<PlayerRank, number>
  selectedPlayerIds: Set<string>
}

function canAddPlayer(player: Player, constraints: PackConstraints): boolean {
  if ((constraints.nationalityCounts[player.nationalityCode] || 0) >= 2) return false
  if (player.position === "GK" && (constraints.positionCounts["GK"] || 0) >= 2) return false
  if (constraints.selectedPlayerIds.has(player.id)) return false
  return true
}

function addToConstraints(player: Player, constraints: PackConstraints): void {
  constraints.nationalityCounts[player.nationalityCode] = (constraints.nationalityCounts[player.nationalityCode] || 0) + 1
  constraints.positionCounts[player.position] = (constraints.positionCounts[player.position] || 0) + 1
  constraints.rankCounts[player.rank] = (constraints.rankCounts[player.rank] || 0) + 1
  constraints.selectedPlayerIds.add(player.id)
}

function pickFromPool(
  pool: Player[],
  position: Position | null,
  constraints: PackConstraints
): Player | null {
  const eligible = pool.filter((p) => {
    if (position && p.position !== position) return false
    return canAddPlayer(p, constraints)
  })
  if (eligible.length === 0) return null
  return eligible[Math.floor(Math.random() * eligible.length)]
}

// Try to pick a player of a given rank and position, falling back through ranks
function pickPlayerWithFallback(
  rank: PlayerRank,
  position: Position | null,
  constraints: PackConstraints
): Player | null {
  // Try the rolled rank first
  const player = pickFromPool(RANK_POOLS[rank], position, constraints)
  if (player) return player

  // Fallback: try other ranks (prefer lower ranks to not inflate value)
  const fallbackOrder: PlayerRank[] = ["squad-player", "first-team", "elite", "world-class"]
  for (const fbRank of fallbackOrder) {
    if (fbRank === rank) continue
    const fb = pickFromPool(RANK_POOLS[fbRank], position, constraints)
    if (fb) return fb
  }
  return null
}

export function generatePack(userId: string, _totalPacksClaimed: number = 0): Pack {
  const constraints: PackConstraints = {
    nationalityCounts: {},
    positionCounts: { GK: 0, DEF: 0, MID: 0, FWD: 0 },
    rankCounts: { "world-class": 0, "elite": 0, "first-team": 0, "squad-player": 0 },
    selectedPlayerIds: new Set(),
  }

  const selectedPlayers: Player[] = []

  // Step 1: Guarantee positional minimums (1 GK, 1 DEF, 1 MID, 1 FWD)
  // Each guaranteed slot still rolls rank by pull rates
  const guaranteedPositions: Position[] = ["GK", "DEF", "MID", "FWD"]
  for (const pos of guaranteedPositions) {
    const rank = rollRank()
    const player = pickPlayerWithFallback(rank, pos, constraints)
    if (player) {
      selectedPlayers.push(player)
      addToConstraints(player, constraints)
    }
  }

  // Step 2: Fill remaining slots (up to 11 total) with rank-weighted random picks
  while (selectedPlayers.length < 11) {
    const rank = rollRank()
    const player = pickPlayerWithFallback(rank, null, constraints)
    if (player) {
      selectedPlayers.push(player)
      addToConstraints(player, constraints)
    } else {
      break // no eligible players left (shouldn't happen with 170 players)
    }
  }

  // Step 3: Formation rebalancing — ensure enough DEF and MID for 1-3-3-1
  const posCount = { GK: 0, DEF: 0, MID: 0, FWD: 0 }
  selectedPlayers.forEach((p) => posCount[p.position]++)

  // Need at least 3 DEF
  while (posCount.DEF < 3) {
    const swapIdx = selectedPlayers.findIndex(
      (p) => p.position !== "GK" && p.position !== "DEF" &&
        posCount[p.position] > (p.position === "MID" ? 3 : 1)
    )
    if (swapIdx < 0) break
    const replacement = pickFromPool(
      RANK_POOLS[selectedPlayers[swapIdx].rank] || ALL_PLAYERS.filter((p) => p.rank === selectedPlayers[swapIdx].rank),
      "DEF",
      constraints
    )
    if (!replacement) break
    posCount[selectedPlayers[swapIdx].position]--
    constraints.selectedPlayerIds.delete(selectedPlayers[swapIdx].id)
    selectedPlayers[swapIdx] = replacement
    addToConstraints(replacement, constraints)
    posCount.DEF++
  }

  // Need at least 3 MID
  while (posCount.MID < 3) {
    const swapIdx = selectedPlayers.findIndex(
      (p) => p.position !== "GK" && p.position !== "MID" &&
        posCount[p.position] > (p.position === "DEF" ? 3 : 1)
    )
    if (swapIdx < 0) break
    const replacement = pickFromPool(
      RANK_POOLS[selectedPlayers[swapIdx].rank] || ALL_PLAYERS.filter((p) => p.rank === selectedPlayers[swapIdx].rank),
      "MID",
      constraints
    )
    if (!replacement) break
    posCount[selectedPlayers[swapIdx].position]--
    constraints.selectedPlayerIds.delete(selectedPlayers[swapIdx].id)
    selectedPlayers[swapIdx] = replacement
    addToConstraints(replacement, constraints)
    posCount.MID++
  }

  // Convert to PlayerCards
  const cards: PlayerCard[] = shuffleArray(selectedPlayers).map((player) => ({
    id: `card-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
    playerId: player.id,
    player,
    mintNumber: Math.floor(Math.random() * 5000) + 1,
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

export function calculatePackValue(pack: Pack): { worldClassCount: number; eliteCount: number; firstTeamCount: number; squadPlayerCount: number } {
  let worldClassCount = 0, eliteCount = 0, firstTeamCount = 0, squadPlayerCount = 0
  pack.cards.forEach((card) => {
    if (card.player.rank === "world-class") worldClassCount++
    else if (card.player.rank === "elite") eliteCount++
    else if (card.player.rank === "first-team") firstTeamCount++
    else squadPlayerCount++
  })
  return { worldClassCount, eliteCount, firstTeamCount, squadPlayerCount }
}
