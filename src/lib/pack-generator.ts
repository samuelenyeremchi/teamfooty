// Pack generation.
//
// One generator, three SKUs. What differs between them is captured in
// `PackSku` (size, price, candidate pool) plus the composition rules
// below — not in three near-identical functions.
//
// ── The pool is an argument, not a module constant ──
//
// Players are released in waves rather than all at once: the season
// opens with a limited pool and Transfer Boosters bring the rest into
// circulation over time. So "which players can this pack contain" is
// runtime state.
//
// The previous version built its rank pools once at module load from
// ALL_PLAYERS, which cannot express that. Instead the caller passes
// the candidate players in, and this file stays a pure function —
// no DB reads, no chain reads, fully testable. Resolving "what is
// released right now" belongs to the caller.
//
// ── Composition ──
//
// Every pack guarantees one of each position (GK/DEF/MID/FWD), then
// fills remaining slots by rank-weighted roll. Packs of 5+ additionally
// rebalance toward a fieldable formation (≥3 DEF, ≥3 MID) so a first
// pack can put out a valid XI without immediate trading.
//
// The 4-card Transfer Booster lands exactly on the four positional
// guarantees, so its composition is deterministic — only rank rolls.
// That is why it is four cards and not three.

import { type Player, type PlayerRank, type Position, type PlayerCard, type Pack } from "@/types"
import { CLASS_PULL_RATE, RANKS, type PackSku } from "./packs"

/** Max copies of one club's players in a single pack. Replaces the
 *  WC-era max-2-per-nationality rule: in club football the equivalent
 *  concentration risk is opening a pack that is half one squad. */
const MAX_PER_CLUB = 2

/** Max goalkeepers per pack. Two is already one more than any
 *  formation needs. */
const MAX_GK = 2

/** Packs at least this size get formation rebalancing. Below it there
 *  aren't enough slots for ≥3 DEF and ≥3 MID to be meaningful. */
const REBALANCE_MIN_CARDS = 5

const GUARANTEED_POSITIONS: Position[] = ["GK", "DEF", "MID", "FWD"]

export interface GeneratePackOptions {
  /** Candidate players for this pack — the released pool, already
   *  filtered to the SKU's scope (e.g. UCL clubs for the UCL Pack)
   *  and with sold-out players removed. */
  pool: Player[]
}

// ── Randomness helpers ──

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
  return weightedRandom(RANKS, RANKS.map((r) => CLASS_PULL_RATE[r]))
}

// ── Constraints ──

interface PackConstraints {
  clubCounts: Record<string, number>
  positionCounts: Record<Position, number>
  rankCounts: Record<PlayerRank, number>
  selectedPlayerIds: Set<string>
}

function newConstraints(): PackConstraints {
  return {
    clubCounts: {},
    positionCounts: { GK: 0, DEF: 0, MID: 0, FWD: 0 },
    rankCounts: { "world-class": 0, "elite": 0, "first-team": 0, "squad-player": 0 },
    selectedPlayerIds: new Set(),
  }
}

/** Club key for concentration limits. Players without a clubId fall
 *  back to nationality so the limit still bites during the pre-ingest
 *  window when clubId isn't populated — better an approximate limit
 *  than none. */
function clubKey(player: Player): string {
  return player.clubId ?? player.nationalityCode
}

function canAddPlayer(player: Player, constraints: PackConstraints): boolean {
  if (constraints.selectedPlayerIds.has(player.id)) return false
  if ((constraints.clubCounts[clubKey(player)] ?? 0) >= MAX_PER_CLUB) return false
  if (player.position === "GK" && constraints.positionCounts.GK >= MAX_GK) return false
  return true
}

function addToConstraints(player: Player, constraints: PackConstraints): void {
  const key = clubKey(player)
  constraints.clubCounts[key] = (constraints.clubCounts[key] ?? 0) + 1
  constraints.positionCounts[player.position]++
  constraints.rankCounts[player.rank]++
  constraints.selectedPlayerIds.add(player.id)
}

// ── Selection ──

type RankPools = Record<PlayerRank, Player[]>

function buildRankPools(pool: Player[]): RankPools {
  const pools: RankPools = {
    "world-class": [],
    "elite": [],
    "first-team": [],
    "squad-player": [],
  }
  for (const p of pool) pools[p.rank]?.push(p)
  return pools
}

function pickFromPool(
  candidates: Player[],
  position: Position | null,
  constraints: PackConstraints,
): Player | null {
  const eligible = candidates.filter((p) => {
    if (position && p.position !== position) return false
    return canAddPlayer(p, constraints)
  })
  if (eligible.length === 0) return null
  return eligible[Math.floor(Math.random() * eligible.length)]
}

// Pick a player of the rolled rank, falling back through other ranks
// if that one can't be satisfied.
//
// ⚠ Fallback makes realised pull rates diverge from advertised ones
// whenever a rank is exhausted — and with hard per-card supply caps,
// exhaustion is expected rather than hypothetical. World Class runs dry
// first. Surfacing live remaining-supply per class in the UI, rather
// than a static rate card, is the honest answer; see
// docs/REBUILD_S2627.md. Falling back downward (cheapest first) at
// least means exhaustion never inflates what a pack is worth.
function pickPlayerWithFallback(
  pools: RankPools,
  rank: PlayerRank,
  position: Position | null,
  constraints: PackConstraints,
): Player | null {
  const direct = pickFromPool(pools[rank], position, constraints)
  if (direct) return direct

  const fallbackOrder: PlayerRank[] = ["squad-player", "first-team", "elite", "world-class"]
  for (const fbRank of fallbackOrder) {
    if (fbRank === rank) continue
    const fb = pickFromPool(pools[fbRank], position, constraints)
    if (fb) return fb
  }
  return null
}

/** Swap a non-essential card for one at `position`, keeping the same
 *  rank so rebalancing never changes a pack's value. Returns false if
 *  no swap was possible. */
function rebalanceToward(
  position: Position,
  minimum: number,
  selected: Player[],
  pools: RankPools,
  constraints: PackConstraints,
): void {
  const count = () => selected.filter((p) => p.position === position).length

  while (count() < minimum) {
    // Only take from a position that has slack — never strip the GK,
    // and never drop another position below its own floor.
    const swapIdx = selected.findIndex((p) => {
      if (p.position === "GK" || p.position === position) return false
      const others = selected.filter((s) => s.position === p.position).length
      return others > (p.position === "DEF" || p.position === "MID" ? minimum : 1)
    })
    if (swapIdx < 0) return

    const outgoing = selected[swapIdx]
    const replacement = pickFromPool(pools[outgoing.rank], position, constraints)
    if (!replacement) return

    constraints.selectedPlayerIds.delete(outgoing.id)
    const key = clubKey(outgoing)
    constraints.clubCounts[key] = Math.max(0, (constraints.clubCounts[key] ?? 1) - 1)
    constraints.positionCounts[outgoing.position]--
    constraints.rankCounts[outgoing.rank]--

    selected[swapIdx] = replacement
    addToConstraints(replacement, constraints)
  }
}

// ── Entry point ──

export function generatePack(
  userId: string,
  sku: PackSku,
  options: GeneratePackOptions,
): Pack {
  const pools = buildRankPools(options.pool)
  const constraints = newConstraints()
  const selected: Player[] = []

  // 1. Positional guarantees — one of each, rank still rolled.
  for (const position of GUARANTEED_POSITIONS) {
    if (selected.length >= sku.cards) break
    const player = pickPlayerWithFallback(pools, rollRank(), position, constraints)
    if (player) {
      selected.push(player)
      addToConstraints(player, constraints)
    }
  }

  // 2. Fill the rest by rank-weighted roll, any position.
  while (selected.length < sku.cards) {
    const player = pickPlayerWithFallback(pools, rollRank(), null, constraints)
    if (!player) break // pool exhausted — ship a short pack rather than loop
    selected.push(player)
    addToConstraints(player, constraints)
  }

  // 3. Formation feasibility, for packs big enough to field an XI.
  if (sku.cards >= REBALANCE_MIN_CARDS) {
    rebalanceToward("DEF", 3, selected, pools, constraints)
    rebalanceToward("MID", 3, selected, pools, constraints)
  }

  const cards: PlayerCard[] = shuffleArray(selected).map((player) => ({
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

export function calculatePackValue(pack: Pack): Record<PlayerRank, number> {
  const counts: Record<PlayerRank, number> = {
    "world-class": 0,
    "elite": 0,
    "first-team": 0,
    "squad-player": 0,
  }
  for (const card of pack.cards) counts[card.player.rank]++
  return counts
}
