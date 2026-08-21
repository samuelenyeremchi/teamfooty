// Matching a provider's player entries to our roster.
//
// Kept out of the provider file for one reason that matters and one
// that follows from it: this is pure logic over plain data, and the
// provider is `server-only`, which makes anything inside it
// untestable. Matching the wrong player to a goal is exactly the kind
// of thing that needs tests.
//
// ── Two routes, in order of trust ──
//
//   1. API-Football's own player id, once `ingest:rosters --link-ids`
//      has attached them. Exact.
//   2. A normalised name, SCOPED TO THE CLUB the entry was filed
//      under.
//
// The club scope is what makes route 2 acceptable. Two players called
// Silva in the same league is routine; two at the same club is not.
// Matching on name across the whole roster would attribute a goal to
// whichever namesake the map happened to hold first.

import { normalizeName } from "../player-ratings"
import type { PlayerLookup } from "./provider"

/**
 * The matchday number in an API-Football round string, or null.
 *
 * League rounds read "Regular Season - 12"; cup and knockout rounds
 * ("Round of 16", "Semi-finals") have no number, and null is the right
 * answer for them rather than a made-up one. The gameweek a fixture
 * scores into comes from the calendar either way — this is carried for
 * reporting and for the UCL's numbered league phase.
 */
export function matchdayFromRound(round: string): number | null {
  const m = round.match(/-\s*(\d+)\s*$/)
  return m ? Number(m[1]) : null
}

/** The two indexes `resolveApiPlayer` needs. */
export interface PlayerLookupIndex {
  byApiId: Map<number, PlayerLookup>
  /** club id → normalised name → player. Nested, because the name
   *  fallback is only safe inside a club. */
  byClubThenName: Map<string, Map<string, PlayerLookup>>
}

/**
 * Index a roster for match resolution.
 *
 * Exported and taking its roster as an argument so it can be tested
 * against a hand-built one — the module-level memo below is a cache,
 * not the implementation.
 */
export function buildPlayerLookups(
  roster: ReadonlyArray<{
    id: string
    name: string
    shortName?: string
    position: PlayerLookup["position"]
    clubId?: string
    apiFootballId?: number
  }>,
): PlayerLookupIndex {
  const byApiId = new Map<number, PlayerLookup>()
  const byClubThenName = new Map<string, Map<string, PlayerLookup>>()

  for (const p of roster) {
    // A player with no club cannot be on either side of a fixture, and
    // is not eligible for any competition either. Skipping them keeps
    // the name fallback from matching a clubless leftover.
    if (!p.clubId) continue

    const lookup: PlayerLookup = {
      playerId: p.id,
      position: p.position,
      clubId: p.clubId,
      apiFootballId: p.apiFootballId,
      name: p.name,
    }

    if (p.apiFootballId) byApiId.set(p.apiFootballId, lookup)

    let names = byClubThenName.get(p.clubId)
    if (!names) {
      names = new Map<string, PlayerLookup>()
      byClubThenName.set(p.clubId, names)
    }
    names.set(normalizeName(p.name), lookup)
    if (p.shortName) names.set(normalizeName(p.shortName), lookup)
  }

  return { byApiId, byClubThenName }
}

export function resolveApiPlayer(
  apiId: number,
  apiName: string,
  teamId: number,
  allowed: Set<string>,
  index: PlayerLookupIndex,
): PlayerLookup | null {
  const byId = index.byApiId.get(apiId)
  if (byId && allowed.has(byId.clubId)) return byId

  const clubId = String(teamId)
  if (!allowed.has(clubId)) return null

  return index.byClubThenName.get(clubId)?.get(normalizeName(apiName)) ?? null
}

