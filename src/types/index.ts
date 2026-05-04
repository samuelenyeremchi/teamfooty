export type Position = "GK" | "DEF" | "MID" | "FWD"

// Specific role/sub-position. One value per player when known —
// drives the position chip on the player card (LW/ST/RW vs FWD,
// AM/CM/DM/LM/RM vs MID, LB/CB/RB vs DEF) and informs the MID default
// cell mapping in the marketplace browse row (AMs read like
// forwards, DMs read like defenders). Optional/null when the data
// source hasn't labelled the player yet — UI falls back to the
// primary `position` field.
//
// 12 specific roles total:
//   GK · LB · CB · RB · DM · CM · AM · LM · RM · LW · ST · RW
export type SubPosition =
  | "GK"
  | "LB" | "CB" | "RB"
  | "DM" | "CM" | "AM" | "LM" | "RM"
  | "LW" | "ST" | "RW"

/**
 * Returns the player's slot-eligibility list. Versatile players who
 * have a `positions` array honour it; legacy data without the field
 * falls back to a single-element list with the primary position.
 *
 * Used by:
 *   - marketplace position filter (chip filter)
 *   - team-builder slot eligibility (which slot can a card fill)
 *
 * Scoring multipliers + pack composition do NOT use this — those
 * always read `player.position` directly to keep the model simple
 * (a defender scoring is still a defender goal, regardless of which
 * slot they're in).
 */
export function getPlayerPositions(player: { position: Position; positions?: Position[] }): Position[] {
  return player.positions && player.positions.length > 0 ? player.positions : [player.position]
}

// V2: Ranks replace rarities — reflect real-world player quality, change over time
export type PlayerRank = "world-class" | "elite" | "first-team" | "squad-player"

// Pull rates per card slot (no hard supply caps)
export const RANK_PULL_RATES: Record<PlayerRank, number> = {
  "world-class": 0.02,   // 2% chance per card slot
  "elite": 0.08,         // 8%
  "first-team": 0.25,    // 25%
  "squad-player": 0.65,  // 65%
}

export const RANK_LABELS: Record<PlayerRank, string> = {
  "world-class": "World Class",
  "elite": "Elite",
  "first-team": "First Team",
  "squad-player": "Squad Player",
}

export const RANK_COLORS: Record<PlayerRank, { text: string; bg: string; border: string; gradient: string }> = {
  "world-class": { text: "text-yellow-400", bg: "bg-yellow-500/10", border: "border-yellow-500/30", gradient: "from-amber-400 via-yellow-300 to-amber-500" },
  "elite": { text: "text-purple-400", bg: "bg-purple-500/10", border: "border-purple-500/30", gradient: "from-purple-400 via-violet-300 to-purple-500" },
  "first-team": { text: "text-blue-400", bg: "bg-blue-500/10", border: "border-blue-500/30", gradient: "from-blue-400 via-sky-300 to-blue-500" },
  "squad-player": { text: "text-slate-400", bg: "bg-slate-500/10", border: "border-slate-500/30", gradient: "from-slate-400 via-gray-300 to-slate-500" },
}

export interface Player {
  id: string
  name: string
  shortName: string
  nationality: string
  nationalityCode: string // ISO 3166-1 alpha-2
  position: Position
  /** Primary specific role label — LW/ST/RW for FWD, AM/CM/DM/LM/RM
   *  for MID, LB/CB/RB for DEF, GK for GK. Optional; null when
   *  unknown, surfaces as the primary `position` instead. When
   *  `subPositions` is populated this stays in sync with the
   *  first entry. */
  subPosition?: SubPosition | null
  /** All specific roles a player can fill, primary first. Used by
   *  the composite-card-modal positions slide to highlight every
   *  pitch dot the player covers. Versatile players list multiple;
   *  e.g. Valverde = ["CM", "RB", "RW"]. Optional — falls back to
   *  [subPosition] when only the primary is known. */
  subPositions?: SubPosition[]
  /** All primary positions this player can fill. First entry is
   *  the canonical primary (matches `position`). Versatile players
   *  list multiple — e.g. Valverde = ["MID", "DEF", "FWD"]. The
   *  marketplace position filter and squad-builder slot eligibility
   *  read this list; scoring multipliers always use the primary
   *  `position`. Optional — defaults to [position] when absent. */
  positions?: Position[]
  rank: PlayerRank        // V2: replaces "rarity"
  rating: number          // 1-99 overall rating
  imageUrl?: string
  /** Domestic club at squad-announcement time. Used for post-WC
   *  carryover (top-5-league check) + future card UI. Optional —
   *  hand-typed seed entries don't include it. */
  club?: string
  /** ISO 8601 date string. Provided by the squad scrapers; helps
   *  with cross-source player matching. Optional. */
  dateOfBirth?: string
  /** Squad number. Provided by Wikipedia/Transfermarkt scrapers
   *  on confirmed rosters. Optional. */
  jerseyNumber?: number
  /** Height in centimetres. Sourced from Transfermarkt/Sofifa scrape.
   *  Optional. */
  heightCm?: number
  /** Preferred foot. Sourced from Transfermarkt/Sofifa scrape. */
  preferredFoot?: "left" | "right" | "both"
  /** API-Football player id. Populated by the one-time pre-WC
   *  mapping script (`scripts/build-api-football-id-map.ts`); used
   *  by ApiFootballProvider to resolve per-fixture stats back to
   *  our seed without name-matching ambiguity. Optional — falls
   *  back to normalised-name match when absent. */
  apiFootballId?: number
  stats: PlayerStats
  // Post-WC carry-over flag. Players on top-5 league rosters (Premier
  // League, La Liga, Bundesliga, Serie A, Ligue 1) + WC roster stay
  // relevant for S26/27 leagues and keep their cards tradable. WC-only
  // internationals (not on a top-5 club) flip to burn-only same-class
  // exchange post-WC. Unset during WC 2026 (every card is equally live);
  // populated at S26/27 seed time when club data is available.
  isPersistent?: boolean
  // S26/27+ domestic-club affiliation. Populated when the seed
  // refresh runs post-WC; unset during WC 2026. Used by
  // isCardEligibleIn to gate cards into domestic / continental
  // competitions.
  clubId?: string
}

export interface PlayerStats {
  pace: number
  shooting: number
  passing: number
  dribbling: number
  defending: number
  physical: number
}

// Display labels are position-dependent. Outfield cards show the classic FIFA
// six (PAC/SHO/PAS/DRI/DEF/PHY). Goalkeepers show the GK-specific six
// (DIV/HAN/KIC/REF/SPD/POS).
//
// IMPORTANT: this is a label-only swap, not a semantic remap. The underlying
// PlayerStats numeric values are POSITIONAL — slot 0 always renders as the
// first label (PAC for outfield, DIV for GK), regardless of what the seed
// author "meant" by it. For Season Zero we don't have real per-player
// attribute data anyway, so the values are placeholders. When authoring GK
// seed data, treat the slots as { pace=diving, shooting=handling,
// passing=kicking, dribbling=reflexes, defending=speed, physical=positioning }
// so the rendered numbers reflect GK-relevant skills.
//
// When a paid stats feed lands we'll author real per-GK stats into the same
// six-slot shape and this nuance disappears.
export interface StatDisplayEntry {
  /** Short label rendered on the card (3 chars, caps). */
  label: string
  /** Full name shown in tooltips / modal tooltips. */
  fullName: string
  /** Numeric value 0-99. */
  value: number
}

const OUTFIELD_LABELS: readonly [string, string][] = [
  ["PAC", "Pace"],
  ["SHO", "Shooting"],
  ["PAS", "Passing"],
  ["DRI", "Dribbling"],
  ["DEF", "Defending"],
  ["PHY", "Physical"],
]

const GK_LABELS: readonly [string, string][] = [
  ["DIV", "Diving"],
  ["HAN", "Handling"],
  ["KIC", "Kicking"],
  ["REF", "Reflexes"],
  ["SPD", "Speed"],
  ["POS", "Positioning"],
]

export function getStatDisplay(player: Player): StatDisplayEntry[] {
  const labels = player.position === "GK" ? GK_LABELS : OUTFIELD_LABELS
  const values = [
    player.stats.pace,
    player.stats.shooting,
    player.stats.passing,
    player.stats.dribbling,
    player.stats.defending,
    player.stats.physical,
  ]
  return labels.map(([label, fullName], i) => ({ label, fullName, value: values[i] }))
}

export interface RankHistoryEntry {
  season: string          // e.g. "World Cup 2026", "2026/27 Season"
  rank: PlayerRank
  date: string            // ISO date
}

export interface PlayerCard {
  id: string              // Supabase UUID
  playerId: string
  player: Player
  mintNumber: number
  ownerId: string
  isListed: boolean
  listPrice?: number | null
  listExpiresAt?: string | null  // ISO string when the listing auto-ages off
  acquiredAt: Date
  listableAfter?: Date    // V2: 48-hour marketplace lockout
  rankHistory?: RankHistoryEntry[]
  /** Card-as-ledger: per-instance narrative stamps. Surfaced on the
   *  composite modal Stats slide as the "This card" block. Populated by
   *  the scoring pipeline; null/0 pre-tournament. See migration 038. */
  captainedCount?: number
  captainBonusPoints?: number
  motmCount?: number
  bestRoundPoints?: number | null
  bestRoundOpponent?: string | null
  qualifiedToKnockoutsAt?: string | null
  /** What the current owner paid (cash trades only). NULL for pack-claimed
   *  and barter-acquired cards. Surfaced on the Market slide as the
   *  unrealized P&L line. See migration 039. */
  acquisitionPrice?: number | null
  /** Platform-wide ordinal of the pack-claim that minted this card.
   *  Travels with the card across trades. UI shows an early-adopter
   *  chip ("OPENED PACK #N") for ordinals <= 100. See migration 040. */
  packOrdinal?: number | null
}

export interface Pack {
  id: string
  userId: string
  cards: PlayerCard[]
  claimedAt: Date
  openedAt?: Date
  isOpened: boolean
}

export interface Squad {
  id: string
  userId: string
  formationId?: string
  starters: {
    gk: PlayerCard | null
    def1: PlayerCard | null
    def2: PlayerCard | null
    def3: PlayerCard | null
    mid1: PlayerCard | null
    mid2: PlayerCard | null
    mid3: PlayerCard | null
    fwd1: PlayerCard | null
    [key: string]: PlayerCard | null  // Allow dynamic slot names
  }
  bench: (PlayerCard | null)[]
  captainCardId: string | null
}

export interface User {
  id: string
  displayName: string
  walletAddress: string
  hasClaimed: boolean
  hasPlayedMatchday: boolean   // V2: must play 1 matchday before selling
  totalPoints: number
  groupStagePoints: number
  knockoutPoints: number
  weightedScore: number
  rank: number
  balance: number
  squad?: Squad
  cards: PlayerCard[]
}

export interface MatchScoring {
  playerId: string
  matchId: string
  minutesPlayed: number
  goals: number
  assists: number
  yellowCards: number
  redCards: number
  ownGoals: number
  cleanSheet: boolean
  saves: number
  goalsConceded: number
  penaltySaves: number
  tacklesWon: number
  interceptions: number
  blocks: number
  clearances: number
  chancesCreated: number
  keyPasses: number
  throughBalls: number
  dribblesCompleted: number
  passCompletionPct: number
  shotsOnTarget: number
  bigChancesMissed: number
  dribbledPast: number
  errorsLeadingToGoal: number
  manOfTheMatch: boolean
  totalPoints: number
  isCaptain: boolean
  finalPoints: number
}

export interface LeaderboardEntry {
  rank: number
  userId: string
  displayName: string
  totalPoints: number
  weightedScore: number
  teamName?: string
}

export interface MarketplaceListing {
  id: string
  card: PlayerCard
  seller: { id: string; displayName: string }
  price: number
  listedAt: Date
  offers: MarketplaceOffer[]
}

export interface MarketplaceOffer {
  id: string
  buyer: { id: string; displayName: string }
  amount: number
  createdAt: Date
  expiresAt: Date
  status: "pending" | "accepted" | "declined" | "expired"
}

// V2: Burn types
export type BurnType = "upward" | "downward" | "retirement" | "elimination"

export interface BurnResult {
  type: BurnType
  inputCards: PlayerCard[]
  outputCards: PlayerCard[]
  burnedAt: Date
}
