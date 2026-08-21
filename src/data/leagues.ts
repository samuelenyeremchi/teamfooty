// The competitions TeamFooty scores, and the clubs in them.
//
// Two things live here:
//
//   LEAGUES        — the top five European leagues, unified into one
//                    competition (Pep's Madness). API-Football league
//                    ids so the ingest can pull squads and fixtures.
//   UCL            — the Champions League, scored separately by
//                    Carlo's Stoicism.
//
// ── Why club ids matter more than they look ──
//
// `isCardEligibleIn` gates domestic and continental comps on
// `player.clubId ∈ competition.participatingClubs`. If either side is
// empty, nothing is eligible for anything — no picks, no scoring, no
// game. The WC-era seed had no club data at all, so populating this is
// the first thing that has to happen.
//
// Club ids are API-Football team ids, used verbatim rather than
// remapped to slugs. They are stable, they are what the fixture and
// squad endpoints return, and inventing a parallel id space would mean
// maintaining a mapping that can silently drift.

/** API-Football league id + the season year its fixtures are filed
 *  under. API-Football keys a European season by its starting year, so
 *  2026/27 is season 2026. */
export interface LeagueRef {
  /** API-Football league id. */
  id: number
  /** Display name. */
  name: string
  /** Short label for tight UI (fixture rows, club chips). */
  shortName: string
  /** ISO country code, for flags. */
  country: string
  /** Matchdays in a normal season. Used to generate rounds before the
   *  real fixture list is ingested. */
  matchdays: number
}

/** The five domestic leagues, unified into one competition. */
export const LEAGUES: LeagueRef[] = [
  { id: 39,  name: "Premier League", shortName: "EPL",     country: "GB", matchdays: 38 },
  { id: 140, name: "La Liga",        shortName: "La Liga", country: "ES", matchdays: 38 },
  { id: 78,  name: "Bundesliga",     shortName: "BUN",     country: "DE", matchdays: 34 },
  { id: 135, name: "Serie A",        shortName: "Serie A", country: "IT", matchdays: 38 },
  { id: 61,  name: "Ligue 1",        shortName: "Ligue 1", country: "FR", matchdays: 34 },
]

/** UEFA Champions League. */
export const UCL: LeagueRef = {
  id: 2,
  name: "UEFA Champions League",
  shortName: "UCL",
  country: "EU",
  // Swiss-model league phase. Knockout rounds are added separately —
  // they aren't matchdays in the same sense.
  matchdays: 8,
}

/** Season year as API-Football files it. 2026/27 → 2026. */
export const SEASON_YEAR = 2026

/** Human season label, for display. */
export const SEASON_LABEL = "2026/27"

/** Season key as it appears in `competitions.season_id` and
 *  `season_gameweeks.season_id`. */
export const SEASON_ID = "s2627"

/**
 * Longest league season across the five.
 *
 * Pep's is one competition over five leagues that don't share a
 * matchday count — the Bundesliga and Ligue 1 run 34 where the others
 * run 38. Rounds are generated to the longest so no league's final
 * matchdays fall outside the competition; the shorter leagues simply
 * contribute no fixtures to the last few rounds.
 */
export const MAX_LEAGUE_MATCHDAYS = Math.max(...LEAGUES.map((l) => l.matchdays))

/**
 * EA Sports FC's names for the five leagues → our league ids.
 *
 * EA renames these every year as sponsors change: La Liga has been
 * "LaLiga Santander", "LALIGA EA SPORTS"; Serie A has been "Serie A
 * TIM" and is now "Serie A Enilive"; Ligue 1 has been "Uber Eats" and
 * is now "McDonald's". A rename means every player in that league
 * silently loses their rating, so the table is explicit and the
 * scripts that use it report a league that comes back empty.
 *
 * Prefix matching would be less maintenance and is not safe: "LALIGA
 * HYPERMOTION" is the Spanish second division and "Bundesliga 2" is
 * the German one, and both would match.
 *
 * Keys are compared after `normalizeLeagueName`.
 */
const EA_LEAGUE_ALIASES: Record<string, number> = {
  // England
  "premier league": 39,
  // Spain
  "laliga": 140,
  "laliga ea sports": 140,
  "laliga santander": 140,
  "la liga": 140,
  // Germany
  "bundesliga": 78,
  // Italy
  "serie a": 135,
  "serie a enilive": 135,
  "serie a tim": 135,
  // France
  "ligue 1": 61,
  "ligue 1 mcdonalds": 61,
  "ligue 1 uber eats": 61,
}

/**
 * Lowercase, decompose accents, drop punctuation, collapse whitespace.
 * "Ligue 1 McDonald's" and "Ligue 1 McDonalds" are the same league.
 *
 * The NFD pass is load-bearing, not cosmetic. Stripping non-ASCII
 * outright turns the Austrian "Ö. Bundesliga" into "bundesliga" — an
 * exact match for the German one, and 300-odd Austrian players
 * silently join the top five leagues. Decomposing first leaves an "o"
 * behind, so the two names stay distinct.
 */
export function normalizeLeagueName(raw: string): string {
  return (raw ?? "")
    .normalize("NFD")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
}

/** EA's league name → our league id, or null if it isn't one of the
 *  five. Null is the common case — EA ships 60-odd leagues. */
export function leagueIdFromEaName(raw: string): number | null {
  return EA_LEAGUE_ALIASES[normalizeLeagueName(raw)] ?? null
}

export function getLeague(id: number): LeagueRef | null {
  if (id === UCL.id) return UCL
  return LEAGUES.find((l) => l.id === id) ?? null
}

/** Every league id Pep's Madness draws from. */
export const DOMESTIC_LEAGUE_IDS: number[] = LEAGUES.map((l) => l.id)
