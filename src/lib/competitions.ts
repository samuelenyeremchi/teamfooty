import type { Player } from "@/types"

// Competition shape — matches the `competitions` table after migrations
// 027 + 041. WC 2026 is the only seeded row today; S26/27 adds the
// five top-domestic-leagues + UCL + private league instances.
//
// `participatingClubs` semantics:
//   - WC competitions: array of nation codes (e.g. ["FR","BR","ARG"]).
//     Empty = no restriction (every nation eligible).
//   - Domestic / continental: array of club identifiers. Empty = no
//     restriction (used during pre-season setup).
//   - Private: delegate to parent_competition_id (resolve via the
//     `parent` field below; isCardEligibleIn falls back to "eligible"
//     if a private comp is passed unresolved, which is the safer
//     default for ambiguous setups).
export interface Competition {
  id: string
  name: string
  type: "domestic" | "continental" | "world_cup" | "private"
  seasonId: string | null
  startDate: string | null
  endDate: string | null
  participatingClubs: string[]
  isPublic: boolean
  parentCompetitionId: string | null
  phase: "pre-start" | "group" | "knockouts" | "complete"
}

// Is a player eligible to participate in this competition? Pure
// function — no DB calls, no async. Server + client both consume.
//
// Convention by competition type:
//   - world_cup:        nationalityCode ∈ participatingClubs
//                       (or participatingClubs empty = anyone)
//   - domestic:         player.clubId ∈ participatingClubs
//   - continental:      same as domestic
//   - private:          delegate to parent (caller pre-resolves);
//                       returns true if no parent given (lets the
//                       caller's UI gate via membership instead).
export function isCardEligibleIn(player: Player, competition: Competition): boolean {
  if (competition.participatingClubs.length === 0 && competition.type !== "domestic" && competition.type !== "continental") {
    // Empty list with non-club-scoped competitions = no restriction.
    // For domestic / continental we still require a clubId match —
    // an empty list there is a setup error, not "everyone eligible".
    return true
  }
  switch (competition.type) {
    case "world_cup":
      return competition.participatingClubs.length === 0
        || competition.participatingClubs.includes(player.nationalityCode)
    case "domestic":
    case "continental":
      return player.clubId != null
        && competition.participatingClubs.includes(player.clubId)
    case "private":
      // Private competitions delegate to their parent. The caller is
      // expected to pre-resolve via parentCompetitionId before
      // calling, but we don't error on the unresolved case — we
      // return true so private-league UI fall-throughs default to
      // "show the card", letting league-membership-based gating
      // happen elsewhere.
      return true
    default:
      return false
  }
}

// Which competition is the user "currently viewing"? S26/27 introduces
// a header toggle that switches the active competition; for v0 the
// only competition is wc2026, so this is a thin wrapper that the
// future toggle UI can swap implementations under.
export const DEFAULT_COMPETITION_ID = "wc2026" as const
