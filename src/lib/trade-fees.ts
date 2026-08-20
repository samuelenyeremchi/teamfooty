// Trade fee arithmetic — mirrors TeamFootyMarket.quote() exactly.
//
// The contract is authoritative: it computes the split at settlement and
// nothing off-chain can change what a seller actually receives. This
// module exists so the UI can show that number *before* the trade
// without reimplementing the maths differently and quoting something the
// contract then contradicts.
//
// Kept in lockstep with the Solidity by construction:
//   fee            = price * feeBps / 10_000
//   poolFee        = fee   * poolShareBps / 10_000
//   treasuryFee    = fee - poolFee          ← remainder, never recomputed
//   sellerProceeds = price - fee
//
// `treasuryFee` is the remainder rather than its own multiplication, in
// both places. That is what guarantees the three legs sum to exactly the
// price with no dust stranded — computing it independently would leave
// rounding crumbs that the contract's transfers can't account for.

import { MARKETPLACE_FEE_RATE, REWARDS_FEE_SHARE } from "./utils"

/** Basis-point denominator. Matches BPS_DENOMINATOR in the contract. */
export const BPS_DENOMINATOR = 10_000

/** Current fee in basis points (10% → 1000). */
export const FEE_BPS = Math.round(MARKETPLACE_FEE_RATE * BPS_DENOMINATOR)

/** Share of the fee going to the rewards pool, in basis points
 *  (90% → 9000). */
export const POOL_SHARE_BPS = Math.round(REWARDS_FEE_SHARE * BPS_DENOMINATOR)

/** Permanent ceiling passed to the market contract at deploy. The fee
 *  can be tuned down but never above this, and users can verify it
 *  on-chain. Set well above the launch rate so the rate has somewhere to
 *  move, and far enough below "confiscatory" to still mean something. */
export const MAX_FEE_BPS = 1500 // 15%

export interface TradeSplit {
  /** What the seller receives. */
  sellerProceeds: bigint
  /** Fee share to the rewards pool. */
  poolFee: bigint
  /** Fee share to the platform treasury. */
  treasuryFee: bigint
  /** Total fee — poolFee + treasuryFee. */
  totalFee: bigint
}

/**
 * Split a sale price into its three legs.
 *
 * Works in bigint token base units (USDG has 6 decimals) rather than
 * floats — a fee computed in floating point and then converted can
 * disagree with the contract by a unit, which is exactly the kind of
 * discrepancy that turns into a support ticket.
 */
export function splitTrade(
  price: bigint,
  feeBps: number = FEE_BPS,
  poolShareBps: number = POOL_SHARE_BPS,
): TradeSplit {
  if (price < 0n) throw new Error("price must be non-negative")
  if (feeBps < 0 || feeBps > BPS_DENOMINATOR) throw new Error("feeBps out of range")
  if (poolShareBps < 0 || poolShareBps > BPS_DENOMINATOR) throw new Error("poolShareBps out of range")

  const denom = BigInt(BPS_DENOMINATOR)
  const totalFee = (price * BigInt(feeBps)) / denom
  const poolFee = (totalFee * BigInt(poolShareBps)) / denom
  // Remainder, not a second multiplication — see the header.
  const treasuryFee = totalFee - poolFee
  const sellerProceeds = price - totalFee

  return { sellerProceeds, poolFee, treasuryFee, totalFee }
}

/** USDG decimals. */
export const USDG_DECIMALS = 6

/** Whole USDG → base units. */
export function toUsdgUnits(amount: number): bigint {
  return BigInt(Math.round(amount * 10 ** USDG_DECIMALS))
}

/** Base units → whole USDG, for display. */
export function fromUsdgUnits(units: bigint): number {
  return Number(units) / 10 ** USDG_DECIMALS
}
