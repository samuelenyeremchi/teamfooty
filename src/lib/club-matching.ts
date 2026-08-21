// Matching EA's club names to API-Football's.
//
// Two datasets, two naming conventions, one join that has to be right.
// API-Football supplies club ids — the thing `participating_clubs`
// gates eligibility on — and EA supplies ratings. A club that fails to
// match takes its whole squad out of the game.
//
// The disagreements are systematic rather than random:
//
//   EA                  API-Football
//   Man Utd             Manchester United      abbreviation
//   Spurs               Tottenham              nickname
//   Paris SG            Paris Saint Germain    initialism
//   Milan               AC Milan               dropped prefix
//   Bayern München      Bayern Munich          exonym
//   Atlético Madrid     Atletico Madrid        accents
//
// So: normalize both sides, expand the abbreviations, then match on
// token containment within a league. Anything left over is reported
// for hand-mapping rather than guessed — a wrong club id attaches a
// rating to the wrong player, which is worse than a missing one.

import { normalizeName } from "./player-ratings"

/**
 * Corporate and legal noise that carries no identifying information.
 *
 * Dropped from both sides before comparison, because the two sources
 * disagree about whether to include them at all. Kept as whole tokens
 * — substring removal would turn "Sassuolo" into "assuolo" via "s".
 */
const NOISE_TOKENS = new Set([
  "fc", "cf", "afc", "ac", "sc", "ss", "ssc", "acf", "as", "aas", "asd", "ssd",
  "sv", "vfl", "vfb", "tsg", "fsv", "fk", "sk",
  "bsc", "rc", "cd", "ud", "sd", "rcd", "us", "usl", "ogc", "losc",
  "club", "de", "the", "calcio", "spa", "ev", "ev1899", "1899", "1900", "04",
  "05", "1846", "1848", "1893", "1904", "1907", "1909",
  // German clubs prefix a founding order — "1. FC Köln", "1. FSV Mainz
  // 05". No club is named "1".
  "1",
])

/**
 * Abbreviations and exonyms, expanded before matching.
 *
 * Every entry here replaces a token that no amount of normalization
 * would reconcile. They are one-directional on purpose: both sides get
 * expanded to the long form, so "Man Utd" and "Manchester United"
 * converge rather than one having to know about the other.
 */
const TOKEN_EXPANSIONS: Record<string, string> = {
  man: "manchester",
  utd: "united",
  munchen: "munich",
  muenchen: "munich",
  koln: "cologne",
  koeln: "cologne",
  gladbach: "monchengladbach",
  moenchengladbach: "monchengladbach",
  internazionale: "inter",
  juve: "juventus",
  atl: "atletico",
  dep: "deportivo",
  st: "saint",
  psg: "paris saint germain",
}

/**
 * Nicknames, which are not abbreviations of anything.
 *
 * Applied to the whole normalized string rather than per token, since
 * "Spurs" shares no token at all with "Tottenham Hotspur".
 */
const WHOLE_NAME_ALIASES: Record<string, string> = {
  spurs: "tottenham hotspur",
  wolves: "wolverhampton wanderers",
  lyon: "olympique lyonnais",
  ol: "olympique lyonnais",
  "paris sg": "paris saint germain",
  // "Inter Milan" would otherwise contain "AC Milan" as well as
  // "Inter" — the one case where containment finds two Serie A clubs.
  "inter milan": "inter",
  "athletic club": "athletic bilbao",
  "athletic de bilbao": "athletic bilbao",
  "borussia monchengladbach": "monchengladbach",
  "1 fc koln": "cologne",
}

// Deliberately NOT listed above: "Newcastle United" → "Newcastle",
// "West Ham United" → "West Ham", "AC Milan" → "Milan" and the like.
// Containment already handles a name that is a subset of the other,
// and rewriting the longer form to the shorter one throws away the
// token that made it distinctive — "United" then matches Manchester
// but not Newcastle.

/** Lowercase, transliterate, drop noise tokens, expand abbreviations. */
export function normalizeClubName(raw: string): string {
  const base = normalizeName(raw)
  const aliased = WHOLE_NAME_ALIASES[base] ?? base

  return aliased
    .split(" ")
    .filter((t) => t.length > 0 && !NOISE_TOKENS.has(t))
    .flatMap((t) => (TOKEN_EXPANSIONS[t] ?? t).split(" "))
    .filter((t) => t.length > 0)
    .join(" ")
}

function tokensOf(name: string): Set<string> {
  return new Set(normalizeClubName(name).split(" ").filter(Boolean))
}

/**
 * How strongly two names agree: 2 exact, 1 contained, 0 unrelated.
 *
 * The distinction matters because containment alone is ambiguous in
 * one real and unavoidable case. Paris Saint-Germain and Paris FC are
 * both in Ligue 1, and "Paris FC" normalizes to the single token
 * "paris" — a subset of every Parisian club. Containment says both
 * match; only exactness tells them apart.
 *
 * Banning single-token subsets outright would be simpler and wrong:
 * "Dortmund" against "Borussia Dortmund" and "Leverkusen" against
 * "Bayer Leverkusen" are exactly that shape and are exactly right.
 * So both kinds of match are kept and ranked, and an exact match wins
 * whenever one exists.
 */
export function clubMatchStrength(a: string, b: string): 0 | 1 | 2 {
  const ta = tokensOf(a)
  const tb = tokensOf(b)
  if (ta.size === 0 || tb.size === 0) return 0

  const [small, large] = ta.size <= tb.size ? [ta, tb] : [tb, ta]
  for (const t of small) if (!large.has(t)) return 0
  return small.size === large.size ? 2 : 1
}

/** Do these two names refer to the same club, at any strength? */
export function namesReferToSameClub(a: string, b: string): boolean {
  return clubMatchStrength(a, b) > 0
}

export interface ApiClub {
  id: number
  name: string
  leagueId: number
}

export interface ClubMatchResult {
  /** Normalized EA club name → API-Football club. */
  matched: Map<string, ApiClub>
  /** EA club names, with squad sizes, that matched nothing. */
  unmatchedEa: Array<{ name: string; leagueId: number; players: number }>
  /** API-Football clubs no EA club matched. */
  unmatchedApi: ApiClub[]
  /** EA names that matched more than one API club — never resolved
   *  automatically, always reported. */
  ambiguous: Array<{ name: string; leagueId: number; candidates: string[] }>
}

export interface EaClubRef {
  name: string
  leagueId: number
  players: number
}

/**
 * Match EA's clubs to API-Football's, league by league.
 *
 * Scoping to a league is what makes containment safe. Across the whole
 * of Europe "Inter" is Milan, Miami and Turku; inside Serie A it is
 * one club. It also means a club that changed division between the two
 * datasets' snapshots reports as unmatched rather than binding to a
 * same-named club elsewhere.
 *
 * `overrides` maps a normalized EA name to an API-Football club id, and
 * is applied before anything else. That is the escape hatch for the
 * handful this can't do: the operator reads the unmatched list, adds
 * entries, and re-runs. No fuzzy threshold to tune.
 */
export function matchClubs(
  eaClubs: EaClubRef[],
  apiClubs: ApiClub[],
  overrides: Record<string, number> = {},
): ClubMatchResult {
  const matched = new Map<string, ApiClub>()
  const unmatchedEa: ClubMatchResult["unmatchedEa"] = []
  const ambiguous: ClubMatchResult["ambiguous"] = []
  const claimed = new Set<number>()

  const apiById = new Map(apiClubs.map((c) => [c.id, c]))
  const apiByLeague = new Map<number, ApiClub[]>()
  for (const c of apiClubs) {
    const list = apiByLeague.get(c.leagueId)
    if (list) list.push(c)
    else apiByLeague.set(c.leagueId, [c])
  }

  for (const ea of eaClubs) {
    const key = normalizeClubName(ea.name)

    const forced = overrides[key] ?? overrides[ea.name]
    if (forced !== undefined) {
      const club = apiById.get(forced)
      if (club) {
        matched.set(key, club)
        claimed.add(club.id)
        continue
      }
      // An override pointing at a club id that isn't in the fetched
      // set is a stale mapping, not a match. Fall through and report.
    }

    // Only the strongest tier competes. An exact match and a
    // containment match in the same league is not ambiguity — it is
    // Paris Saint-Germain and Paris FC, and the exact one is right.
    const scored = (apiByLeague.get(ea.leagueId) ?? [])
      .map((c) => ({ club: c, strength: clubMatchStrength(ea.name, c.name) }))
      .filter((s) => s.strength > 0)
    const best = Math.max(0, ...scored.map((s) => s.strength))
    const candidates = scored.filter((s) => s.strength === best).map((s) => s.club)

    if (candidates.length === 1) {
      matched.set(key, candidates[0])
      claimed.add(candidates[0].id)
    } else if (candidates.length > 1) {
      ambiguous.push({
        name: ea.name,
        leagueId: ea.leagueId,
        candidates: candidates.map((c) => `${c.name} (${c.id})`),
      })
    } else {
      unmatchedEa.push({ name: ea.name, leagueId: ea.leagueId, players: ea.players })
    }
  }

  return {
    matched,
    unmatchedEa: unmatchedEa.sort((a, b) => b.players - a.players),
    unmatchedApi: apiClubs.filter((c) => !claimed.has(c.id)),
    ambiguous,
  }
}
