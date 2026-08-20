// Card economy constants — pack SKUs, per-class supply caps, pull rates.
//
// Client-safe: pure values and pure functions, no DB or chain calls.
// The shop, the pack generator and the economy model all read from
// here so a price or a cap changes in exactly one place.
//
// ── The invariant that holds this together ──
//
// Each class's max supply is deliberately proportional to its pull
// rate: cap = rate × 1000, for every class. That is not a coincidence
// and it must not drift.
//
// Why it matters: a class runs dry after (cap ÷ rate) × N cards are
// dealt, where N is how many players are in that class. When cap ÷
// rate is identical across classes, that expression reduces to
// 1000 × N — so with equal player counts per class, every class
// exhausts on the same card. Break the proportionality and one tier
// dies while another sits untouched (on a realistic football pyramid,
// World Class would run out ~40× earlier than Squad).
//
// `packs.spec.ts` asserts this. If you change a cap, change its rate
// to match, or the test will tell you what you broke.

import type { PlayerRank } from "@/types"

// ── Supply ──

/** Max copies of any single player card, by class. Permanent: the
 *  cards contract rejects re-registration, so a player's cap is fixed
 *  at the moment they are registered on-chain. */
export const CLASS_MAX_SUPPLY: Record<PlayerRank, number> = {
  "world-class": 20,
  "elite": 80,
  "first-team": 250,
  "squad-player": 650,
}

/** Chance of rolling each class on a single card. Identical across
 *  every pack SKU — a pack's premium comes from its player pool, not
 *  from better odds. */
export const CLASS_PULL_RATE: Record<PlayerRank, number> = {
  "world-class": 0.02,
  "elite": 0.08,
  "first-team": 0.25,
  "squad-player": 0.65,
}

export const RANKS: PlayerRank[] = [
  "world-class",
  "elite",
  "first-team",
  "squad-player",
]

/** Display points per class, used by squad strength. Cosmetic. */
export const CLASS_POINTS: Record<PlayerRank, number> = {
  "world-class": 100,
  "elite": 60,
  "first-team": 30,
  "squad-player": 10,
}

/** Total cards mintable per "player set" — one player in every class.
 *  Multiply by the per-class player count to get total supply. */
export const CARDS_PER_PLAYER_SET = RANKS.reduce(
  (sum, r) => sum + CLASS_MAX_SUPPLY[r],
  0,
)

// ── Pack SKUs ──

export type PackSkuId = "starter" | "ucl" | "transfer"

/** Which players a SKU can draw from. */
export type PackPool =
  /** Every player currently released. */
  | "released"
  /** Released players whose club is in this season's UCL. */
  | "ucl"

export interface PackSku {
  id: PackSkuId
  label: string
  /** Price in USDG. USDG is dollar-pegged, so this is also the price
   *  in dollars. */
  price: number
  /** How many cards the pack contains. */
  cards: number
  pool: PackPool
  /** One purchase per user, ever. */
  oncePerUser: boolean
  /** Weekly supply cap as a fraction of active users, or null for
   *  uncapped. */
  weeklyCapFraction: number | null
  description: string
}

export const PACK_SKUS: Record<PackSkuId, PackSku> = {
  starter: {
    id: "starter",
    label: "Starter Pack",
    price: 5,
    cards: 11,
    pool: "released",
    oncePerUser: true,
    weeklyCapFraction: null,
    description:
      "Eleven cards covering every position — enough to field a full squad on day one.",
  },
  ucl: {
    id: "ucl",
    label: "UCL Pack",
    price: 5,
    cards: 11,
    pool: "ucl",
    oncePerUser: true,
    weeklyCapFraction: null,
    description:
      "Eleven cards drawn only from clubs in this season's UCL. Same odds as any pack — the edge is the pool.",
  },
  transfer: {
    id: "transfer",
    label: "Transfer Booster",
    price: 3,
    cards: 4,
    pool: "released",
    oncePerUser: false,
    weeklyCapFraction: 0.10,
    description:
      "Four cards, one per position. Drops Thursdays in limited supply — half the wave is players entering circulation for the first time.",
  },
}

export const PACK_SKU_LIST: PackSku[] = [
  PACK_SKUS.starter,
  PACK_SKUS.ucl,
  PACK_SKUS.transfer,
]

// ── Transfer Booster wave composition ──

/** Fraction of a Thursday wave's cards drawn from players entering
 *  circulation for the first time.
 *
 *  This applies **across the wave, not within a pack**. Any individual
 *  booster may be all-new, all-existing, or mixed; only the wave total
 *  is held to the ratio. Enforcing it per-pack would collide with the
 *  positional guarantee — a wave with no newly-released goalkeeper
 *  could not satisfy both.
 *
 *  Expected to drift downward as more of the pool releases. */
export const WAVE_NEW_PLAYER_FRACTION = 0.5

/** Round a raw weekly cap to something that reads as a deliberate
 *  number rather than a computed one. Scarcity is the point; precision
 *  isn't. */
export function roundWeeklyCap(raw: number): number {
  if (raw <= 0) return 0
  if (raw < 10) return Math.max(1, Math.round(raw))
  if (raw < 100) return Math.round(raw / 10) * 10
  return Math.round(raw / 100) * 100
}

/** Weekly Transfer Booster supply for a given active-user count. */
export function weeklyBoosterSupply(activeUsers: number): number {
  const fraction = PACK_SKUS.transfer.weeklyCapFraction
  if (fraction == null) return 0
  return roundWeeklyCap(activeUsers * fraction)
}
