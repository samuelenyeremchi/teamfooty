// Burn mechanic helpers.
//
// Replaces the earlier hardcoded-arrays design. The live source of truth
// is the `tournament_state` table (see migration 025). These helpers read
// from it, with in-process caching so we don't hammer Supabase on every
// card-list render.
//
// Server-only. Clients should hit `/api/tournament-state` (or equivalent)
// to learn whether burn is active, never import this directly.

import "server-only"

import { PlayerCard, Player } from "@/types"
import { ALL_PLAYERS } from "@/data/players"
import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"

export interface TournamentState {
  id: string
  phase: "pre-start" | "group" | "ro32" | "ro16" | "qf" | "sf" | "final" | "complete"
  eliminatedTeams: string[]
  advancingTeams: string[]
}

// Short in-process cache. Tournament state changes rarely (on admin action);
// reading once a minute is plenty fresh and cuts Supabase reads dramatically.
const CACHE_TTL_MS = 60_000

interface CacheEntry {
  value: TournamentState
  expiresAt: number
}

const stateCache = new Map<string, CacheEntry>()

export function invalidateTournamentStateCache(tournamentId = "wc2026") {
  stateCache.delete(tournamentId)
}

export async function getTournamentState(
  tournamentId = "wc2026",
): Promise<TournamentState> {
  const now = Date.now()
  const cached = stateCache.get(tournamentId)
  if (cached && cached.expiresAt > now) return cached.value

  const db = getServiceClient()
  if (!db) {
    // Dev fallback: no DB configured, pretend the tournament hasn't started.
    return { id: tournamentId, phase: "pre-start", eliminatedTeams: [], advancingTeams: [] }
  }

  const { data, error } = await db
    .from("tournament_state")
    .select("id, phase, eliminated_teams, advancing_teams")
    .eq("id", tournamentId)
    .maybeSingle()

  if (error) {
    logger.warn("tournament_state read failed", { error: error.message, tournamentId })
    return { id: tournamentId, phase: "pre-start", eliminatedTeams: [], advancingTeams: [] }
  }

  const state: TournamentState = {
    id: tournamentId,
    phase: (data?.phase as TournamentState["phase"]) ?? "pre-start",
    eliminatedTeams: Array.isArray(data?.eliminated_teams) ? (data!.eliminated_teams as string[]) : [],
    advancingTeams: Array.isArray(data?.advancing_teams) ? (data!.advancing_teams as string[]) : [],
  }

  stateCache.set(tournamentId, { value: state, expiresAt: now + CACHE_TTL_MS })
  return state
}

// Burn unlocks once the group stage has concluded — i.e., phase has moved
// past 'group' AND we have at least one eliminated team recorded. Both
// checks are defensive: phase alone could be flipped without lists; lists
// alone don't imply phase was intentionally flipped.
export async function isBurnMechanicActive(tournamentId = "wc2026"): Promise<boolean> {
  const state = await getTournamentState(tournamentId)
  const phaseUnlocksBurn = state.phase !== "pre-start" && state.phase !== "group" && state.phase !== "complete"
  return phaseUnlocksBurn && state.eliminatedTeams.length > 0 && state.advancingTeams.length > 0
}

/**
 * Whether Forge (combine / burn / replace) is open.
 *
 * ── Two reasons it isn't ──
 *
 * The first is a decision: Forge is out of scope for the 1 September
 * launch. That was always the plan.
 *
 * The second is that it could not settle if it were open. Combine and
 * burn DESTROY cards and create new ones, and they did that in the
 * database alone: a burned card stayed in its owner's wallet as a live
 * ERC-1155 token, and the card it produced had no token at all. The
 * cards contract exposes `burn` and `burnBatch`, but only to the holder
 * or an approved operator — so a correct Forge has the same shape as a
 * pack purchase: the user signs the burn, the server verifies the
 * event, then mints the reward.
 *
 * ── Why this replaced a tournament-state check ──
 *
 * The gate used to read `tournament_state` for the practice
 * tournament, falling back to the World Cup, and unlocked once the
 * group stage had eliminated teams — reward cards were drawn from
 * teams still in the bracket. Both tournaments are gone (migration
 * 078), so the check returned null and Forge was locked by ACCIDENT
 * rather than on purpose. A feature that is off because its data
 * source died is one deploy away from being on again.
 *
 * Flip this when the on-chain burn flow lands, not before.
 */
export const FORGE_ENABLED = false

/** Kept async so call sites don't change shape when Forge returns and
 *  this needs to read real state again. */
export async function getActiveBurnState(): Promise<{
  tournamentId: string
  state: TournamentState
} | null> {
  return null
}


export async function isEliminatedPlayer(player: Player, tournamentId = "wc2026"): Promise<boolean> {
  const state = await getTournamentState(tournamentId)
  return state.eliminatedTeams.includes(player.nationalityCode)
}

export async function getEliminatedCards(cards: PlayerCard[], tournamentId = "wc2026"): Promise<PlayerCard[]> {
  const state = await getTournamentState(tournamentId)
  const eliminated = new Set(state.eliminatedTeams)
  return cards.filter((c) => eliminated.has(c.player.nationalityCode))
}

export async function getActiveCards(cards: PlayerCard[], tournamentId = "wc2026"): Promise<PlayerCard[]> {
  const state = await getTournamentState(tournamentId)
  const eliminated = new Set(state.eliminatedTeams)
  return cards.filter((c) => !eliminated.has(c.player.nationalityCode))
}

// Synchronous variants for code paths that already have the state loaded
// (e.g., scoring pipeline, batch jobs). Prefer these in hot loops.
export function isEliminatedPlayerSync(player: Player, state: TournamentState): boolean {
  return state.eliminatedTeams.includes(player.nationalityCode)
}

export function isPlayerAdvancingSync(player: Player, state: TournamentState): boolean {
  return state.advancingTeams.includes(player.nationalityCode)
}

// Generate a mini-pack from advancing-team players for a burn reward.
// Rarity weighting matches the base pack curves (WC 2% / Elite 8% / FT 25% / SP 65%).
export async function generateBurnRewardCards(
  burnCount: number,
  existingPlayerIds: Set<string>,
  tournamentId = "wc2026",
): Promise<Player[]> {
  const state = await getTournamentState(tournamentId)
  const advancing = new Set(state.advancingTeams)

  const advancingPlayers = ALL_PLAYERS.filter(
    (p) => advancing.has(p.nationalityCode) && !existingPlayerIds.has(p.id),
  )

  if (advancingPlayers.length === 0) return []

  const rewards: Player[] = []
  const used = new Set<string>()

  for (let i = 0; i < burnCount; i++) {
    const available = advancingPlayers.filter((p) => !used.has(p.id))
    if (available.length === 0) break

    const roll = Math.random()
    let pool: Player[]
    if (roll < 0.02) {
      pool = available.filter((p) => p.rank === "world-class")
    } else if (roll < 0.10) {
      pool = available.filter((p) => p.rank === "elite")
    } else if (roll < 0.35) {
      pool = available.filter((p) => p.rank === "first-team")
    } else {
      pool = available.filter((p) => p.rank === "squad-player")
    }

    // Fall through to the full available set if the rolled rank has no one
    // left in the advancing pool.
    if (pool.length === 0) pool = available

    const picked = pool[Math.floor(Math.random() * pool.length)]
    rewards.push(picked)
    used.add(picked.id)
  }

  return rewards
}
