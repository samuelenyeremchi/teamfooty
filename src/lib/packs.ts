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
  /**
   * Days after launch this SKU stops being sold. `null` means it is a
   * permanent fixture of the shop.
   *
   * This exists because of sybil farming, and because the honest
   * response to it was to accept it rather than to fight it.
   *
   * A once-per-account pack priced as an acquisition loss-leader is
   * +EV against its own price — that is what makes it a good deal, and
   * a good deal that anyone can take N times by making N accounts is a
   * faucet. Gas on an L2 is cents and email signups are free, so no
   * plausible per-account cost closes that gap.
   *
   * Every defence that would have worked ruins the product instead:
   * cutting World Class from the pool makes the intro pack boring for
   * the people who actually want to play, and locking the cards from
   * trading chases off the people who came to speculate. Both trade a
   * real audience for a hypothetical attacker.
   *
   * So the intro packs are a launch window, not a permanent
   * entitlement. Farming them is bounded by a deadline rather than by
   * a defence: the loss is capped, known in advance, and buys real
   * distribution. After the window, new users enter through the weekly
   * drop or the marketplace — which is where we want liquidity anyway.
   */
  availableForDays: number | null
  description: string
}

/**
 * How long the intro packs stay on sale after launch.
 *
 * Two weeks is a starting position, not a fixed truth — it should move
 * with what traction actually looks like. `PACK_INTRO_WINDOW_DAYS`
 * overrides it without a deploy.
 */
export const INTRO_WINDOW_DAYS = (() => {
  const raw = Number(process.env.NEXT_PUBLIC_PACK_INTRO_WINDOW_DAYS)
  return Number.isFinite(raw) && raw > 0 ? raw : 14
})()

export const PACK_SKUS: Record<PackSkuId, PackSku> = {
  starter: {
    id: "starter",
    label: "Starter Pack",
    price: 5,
    cards: 11,
    pool: "released",
    oncePerUser: true,
    weeklyCapFraction: null,
    availableForDays: INTRO_WINDOW_DAYS,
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
    // Closes with the Starter, and for the same reason. This is the
    // same deal wearing a different pool: $5, eleven cards, once per
    // account. Closing only the Starter would move the farm, not end
    // it.
    availableForDays: INTRO_WINDOW_DAYS,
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
    // Permanent. Repeatable and supply-capped, so it is the opposite
    // shape to the intro packs — farming it competes with everyone
    // else for the same fixed weekly wave rather than minting new
    // supply out of nothing.
    availableForDays: null,
    description:
      "Four cards, one per position. Drops Thursdays in limited supply — half the wave is players entering circulation for the first time.",
  },
}

export const PACK_SKU_LIST: PackSku[] = [
  PACK_SKUS.starter,
  PACK_SKUS.ucl,
  PACK_SKUS.transfer,
]

// ── Availability windows ──

/**
 * When a SKU stops being sold, or null if it never does.
 *
 * Pure in `launchAt` so it can be tested against a fixed clock, and so
 * a preview environment pointing at a different launch date gets a
 * consistent shop without a second source of truth.
 */
export function packClosesAt(sku: PackSku, launchAt: Date): Date | null {
  if (sku.availableForDays == null) return null
  return new Date(launchAt.getTime() + sku.availableForDays * 24 * 60 * 60 * 1000)
}

/**
 * Is this SKU on sale?
 *
 * Note what this deliberately does NOT check: whether launch has
 * happened. A SKU is "on sale" here from the beginning of time up to
 * its closing moment, and the launch gate is enforced separately in
 * the quote route. Two independent reasons a purchase can be refused,
 * kept independent — folding them together would mean a pre-launch
 * preview environment couldn't exercise the shop at all.
 */
export function isPackOnSale(sku: PackSku, launchAt: Date, now: Date): boolean {
  const closesAt = packClosesAt(sku, launchAt)
  return closesAt == null || now.getTime() < closesAt.getTime()
}

/** SKUs a user can actually buy right now. */
export function packsOnSale(launchAt: Date, now: Date): PackSku[] {
  return PACK_SKU_LIST.filter((sku) => isPackOnSale(sku, launchAt, now))
}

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
