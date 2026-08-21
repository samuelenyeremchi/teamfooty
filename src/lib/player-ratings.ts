// Ratings in, classes out.
//
// A card's class — World Class, Elite, First Team, Squad Player — is
// the only thing that matters to the game. It sets the supply cap, the
// pull rate, the colour, and the squad-strength points. The underlying
// rating never reaches the card face; it exists solely to decide which
// of the four buckets a player lands in.
//
// ── Where the rating comes from ──
//
// EA Sports FC's overall rating, scraped from the ratings database.
// Not from API-Football, which doesn't publish one, and not derived
// from season aggregates, which is what the first pass did — a number
// invented from goals and minutes sorted a holding midfielder below a
// backup striker, and it changed every time the ingest ran.
//
// EA's number is opinionated but it is stable, public, comparable
// across leagues and positions, and it is the number this audience
// already argues about. `src/lib/eafc-dataset.ts` loads it.
//
// ── Why quotas, not thresholds ──
//
// The obvious implementation is `if (ovr >= 87) return "world-class"`.
// It is wrong here, because the card economy depends on the four
// classes holding EQUAL numbers of players.
//
// The supply caps are 20 / 80 / 250 / 650 and the pull rates are
// 2% / 8% / 25% / 65%. Each cap is exactly its rate × 1000, so a class
// containing N players is exhausted after 1000 × N cards are dealt —
// the same number for every class, but only if N is the same. Give
// World Class 12 players and Squad Player 400 and the gold cards run
// out thirty times sooner than the grey ones, and every pack after
// that is grey. See src/lib/packs.ts, which asserts the arithmetic.
//
// A fixed threshold applied to a real squad list produces a pyramid,
// not four equal groups. So the rating is used to RANK, and the ranks
// are cut into four equal parts. What "world class" means is then
// relative to the pool, which is the honest reading anyway: in a pool
// of 200 curated players, the top quarter are the pool's best quarter.

import type { PlayerRank } from "@/types"

/** Highest class first. The order is load-bearing — quota assignment
 *  walks it. */
export const CLASS_ORDER: PlayerRank[] = ["world-class", "elite", "first-team", "squad-player"]

/**
 * Letters NFD does not touch.
 *
 * NFD splits a base letter from its diacritic, so "é" becomes "e" plus
 * a combining mark that the next pass strips. But Ø, Đ, ł, æ and ß are
 * not accented letters — they are letters in their own right, and NFD
 * leaves them whole for the non-ASCII filter to delete outright.
 *
 * That is not cosmetic. "Ødegaard" normalizes to "degaard" and matches
 * nothing; so do Łukasz, Đorđe and every Turkish ı. These are common
 * enough in the top five leagues to lose dozens of players silently.
 */
const LATIN_EXTRAS: Record<string, string> = {
  ø: "o", Ø: "o",
  đ: "d", Đ: "d", ð: "d", Ð: "d",
  ł: "l", Ł: "l",
  æ: "ae", Æ: "ae",
  œ: "oe", Œ: "oe",
  ß: "ss",
  þ: "th", Þ: "th",
  ı: "i", İ: "i",
  ŋ: "n",
}

/**
 * Strip a name to something two datasets can agree on.
 *
 * API-Football and EA disagree about accents, about whether a player
 * is "Rodrigo Hernández" or "Rodri", and about HTML entity encoding —
 * API-Football ships a literal `&apos;` in O'Riley. Matching on raw
 * strings loses hundreds of players silently.
 */
export function normalizeName(raw: string): string {
  return (raw ?? "")
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/[øØđĐðÐłŁæÆœŒßþÞıİŋ]/g, (ch) => LATIN_EXTRAS[ch] ?? ch)
    .normalize("NFD")
    // Combining diacritics. Kept as an explicit range rather than \p{M}
    // so the behaviour doesn't shift with the Unicode data version.
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

/**
 * Last name only, as a fallback match key.
 *
 * Deliberately NOT used on its own — "Silva" is a dozen players. The
 * matcher pairs it with the club, which makes it safe: two players of
 * the same surname at the same club is rare enough to report rather
 * than resolve.
 */
export function surnameKey(raw: string): string {
  const parts = normalizeName(raw).split(" ")
  return parts.length > 1 ? parts[parts.length - 1] : parts[0] ?? ""
}

export interface RatedPlayer {
  id: string
  rating: number
}

export interface QuotaResult<T extends RatedPlayer> {
  /** player id → class. */
  assignments: Map<string, PlayerRank>
  /** How many players landed in each class. */
  counts: Record<PlayerRank, number>
  /** The rating range each class ended up spanning. Reported rather
   *  than configured — the interesting output of a quota split is
   *  where the cuts fell. */
  ranges: Record<PlayerRank, { min: number; max: number } | null>
  /** Players in rating order, highest first. */
  ordered: T[]
}

/**
 * Cut a pool into four equally-sized classes by rating.
 *
 * The remainder when the pool doesn't divide by four goes to the
 * LOWEST class. Giving it to the highest would mean a pool of 202
 * having 51 world-class players against 50 squad players, which
 * inverts the scarcity the caps are meant to create; the bottom class
 * absorbing it costs nothing, since squad players are the ones there
 * are most cards of anyway.
 *
 * Ties are broken by id so two runs over the same pool produce the
 * same assignment. A player silently changing class between ingests
 * would change what is already minted.
 */
export interface QuotaOptions {
  /**
   * Classes already assigned to players in circulation, by player id.
   *
   * A player who appears here keeps their class no matter where they
   * now rank. This is not a nicety: a card's class is baked into an
   * on-chain supply cap the contract refuses to re-register, so
   * reclassifying a minted player would put the database and the chain
   * into permanent disagreement about how many of that card can exist.
   *
   * The quotas then apply to everyone else. That means the counts can
   * come out uneven after a few transfer windows — which is the right
   * trade. Uneven classes drain at slightly different rates; a
   * reclassified minted card is unfixable.
   */
  locked?: ReadonlyMap<string, PlayerRank>
}

export function assignClassesByQuota<T extends RatedPlayer>(
  players: T[],
  { locked }: QuotaOptions = {},
): QuotaResult<T> {
  const ordered = [...players].sort((a, b) => b.rating - a.rating || a.id.localeCompare(b.id))

  const assignments = new Map<string, PlayerRank>()
  const counts: Record<PlayerRank, number> = {
    "world-class": 0,
    elite: 0,
    "first-team": 0,
    "squad-player": 0,
  }
  const ranges: Record<PlayerRank, { min: number; max: number } | null> = {
    "world-class": null,
    elite: null,
    "first-team": null,
    "squad-player": null,
  }

  const record = (id: string, rank: PlayerRank, rating: number) => {
    assignments.set(id, rank)
    counts[rank] += 1
    const r = ranges[rank]
    if (!r) ranges[rank] = { min: rating, max: rating }
    else {
      r.min = Math.min(r.min, rating)
      r.max = Math.max(r.max, rating)
    }
  }

  // Locked players are placed first and consume nothing: their class
  // was decided by a previous run and, in most cases, already minted.
  const free: T[] = []
  for (const p of ordered) {
    const held = locked?.get(p.id)
    if (held) record(p.id, held, p.rating)
    else free.push(p)
  }

  const per = Math.floor(free.length / CLASS_ORDER.length)

  free.forEach((p, i) => {
    // Everything past the first three quotas is squad-player, which is
    // how the remainder lands at the bottom.
    const slot =
      per === 0 ? CLASS_ORDER.length - 1 : Math.min(Math.floor(i / per), CLASS_ORDER.length - 1)
    record(p.id, CLASS_ORDER[slot], p.rating)
  })

  return { assignments, counts, ranges, ordered }
}

/**
 * How lopsided a fixed-threshold split would be, for comparison.
 *
 * Kept because the quota split is counter-intuitive — "the 50th best
 * player in the pool is World Class?" — and the answer is easier to
 * see next to what thresholds actually produce on the same pool.
 * Nothing in the game reads this; the ingest prints it.
 */
export function thresholdSplit<T extends RatedPlayer>(
  players: T[],
  thresholds: { worldClass: number; elite: number; firstTeam: number } = {
    worldClass: 87,
    elite: 82,
    firstTeam: 75,
  },
): Record<PlayerRank, number> {
  const counts: Record<PlayerRank, number> = {
    "world-class": 0,
    elite: 0,
    "first-team": 0,
    "squad-player": 0,
  }
  for (const p of players) {
    if (p.rating >= thresholds.worldClass) counts["world-class"] += 1
    else if (p.rating >= thresholds.elite) counts.elite += 1
    else if (p.rating >= thresholds.firstTeam) counts["first-team"] += 1
    else counts["squad-player"] += 1
  }
  return counts
}

export interface PoolSelectionOptions {
  /** How many players the launch pool should contain. Rounded down to
   *  a multiple of four so the quota split comes out even. */
  size: number
  /** Never take more than this many from one club. Without it the
   *  pool is Real Madrid, Manchester City and Bayern, and every user's
   *  cards come from the same six teams. */
  maxPerClub: number
  /** Never take fewer than this from a club that has any eligible
   *  players, so no club in the five leagues is entirely absent. */
  minPerClub: number
}

export interface PoolCandidate extends RatedPlayer {
  clubId: string
  position: string
}

/**
 * Choose the launch pool from every eligible player.
 *
 * ~98 clubs across the top five leagues carry ~2,500 players. The
 * launch pool is ~200. Taking the top 200 by rating gives a pool with
 * no goalkeepers below the elite tier and eight clubs represented;
 * taking at random gives a pool nobody wants cards from.
 *
 * So: guarantee every club a floor, cap every club at a ceiling, and
 * spend what's left on the highest-rated players available. The result
 * spans the real rating range, which is what makes the quota split
 * meaningful — the bottom quarter of a well-spread pool really are
 * squad players.
 *
 * Positions are not quota'd here. The pack generator enforces a valid
 * XI at deal time (src/lib/pack-generator.ts); constraining both ends
 * over-determines the pool. `positionCounts` in the result is there so
 * the operator can see whether it came out playable.
 */
export function selectLaunchPool<T extends PoolCandidate>(
  candidates: T[],
  { size, maxPerClub, minPerClub }: PoolSelectionOptions,
): { pool: T[]; positionCounts: Record<string, number>; clubsRepresented: number } {
  const target = Math.floor(size / CLASS_ORDER.length) * CLASS_ORDER.length
  const byRating = [...candidates].sort((a, b) => b.rating - a.rating || a.id.localeCompare(b.id))

  const takenPerClub = new Map<string, number>()
  const chosen: T[] = []
  const push = (p: T) => {
    chosen.push(p)
    takenPerClub.set(p.clubId, (takenPerClub.get(p.clubId) ?? 0) + 1)
  }

  // Floor first: every club's best `minPerClub`, in club order of
  // their best player so the strongest clubs still lead the pool.
  const byClub = new Map<string, T[]>()
  for (const p of byRating) {
    const list = byClub.get(p.clubId)
    if (list) list.push(p)
    else byClub.set(p.clubId, [p])
  }
  // Scale the floor down if the pool is too small to give every club
  // its share. Otherwise the clubs at the end of the iteration order —
  // the weakest ones — silently get nothing, which is the opposite of
  // what the floor is for.
  const effectiveFloor = Math.max(
    1,
    Math.min(minPerClub, Math.floor(target / Math.max(1, byClub.size))),
  )
  for (const list of byClub.values()) {
    for (const p of list.slice(0, effectiveFloor)) {
      if (chosen.length >= target) break
      push(p)
    }
  }

  // Then fill by rating, respecting the ceiling.
  const alreadyIn = new Set(chosen.map((p) => p.id))
  for (const p of byRating) {
    if (chosen.length >= target) break
    if (alreadyIn.has(p.id)) continue
    if ((takenPerClub.get(p.clubId) ?? 0) >= maxPerClub) continue
    push(p)
    alreadyIn.add(p.id)
  }

  const positionCounts: Record<string, number> = {}
  for (const p of chosen) positionCounts[p.position] = (positionCounts[p.position] ?? 0) + 1

  return {
    pool: chosen,
    positionCounts,
    clubsRepresented: takenPerClub.size,
  }
}
