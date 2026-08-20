// Resolving which players a pack can contain.
//
// Two things narrow the full roster down to a pack's candidate pool:
//
//   1. Release state. The season opens with a limited pool (~200
//      players) and the rest enter circulation through Transfer
//      Booster waves. Unreleased players cannot appear in any pack.
//
//   2. SKU scope. The UCL Pack draws only from clubs in this season's
//      Champions League; the other SKUs draw from everything released.
//
// Sold-out players — those whose per-card max supply is fully minted —
// drop out of every pool permanently. That filter is applied here too,
// from a caller-supplied set, because supply lives on-chain and this
// module stays pure.

import type { Player } from "@/types"
import type { PackSku } from "./packs"

export interface PoolFilterInput {
  /** Every player in the seed. */
  all: Player[]
  /** Ids of players currently in circulation. `null` means "release
   *  tracking isn't configured" and everything counts as released —
   *  the dev/demo path, and the state before the first wave is
   *  recorded. */
  releasedPlayerIds: Set<string> | null
  /** Club ids participating in this season's UCL. Only consulted for
   *  the UCL Pack. Empty means the club list hasn't been ingested. */
  uclClubIds: Set<string>
  /** Player ids whose max supply is fully minted. Never appear again. */
  soldOutPlayerIds: Set<string>
}

/**
 * Candidate players for one pack SKU.
 *
 * Returns an empty array rather than silently widening when a filter
 * can't be satisfied — an empty UCL club list yields no UCL pack
 * rather than a pack of arbitrary players, which would be a worse
 * failure than visibly having nothing to sell.
 */
export function filterPoolForSku(sku: PackSku, input: PoolFilterInput): Player[] {
  const { all, releasedPlayerIds, uclClubIds, soldOutPlayerIds } = input

  let pool = all

  if (releasedPlayerIds) {
    pool = pool.filter((p) => releasedPlayerIds.has(p.id))
  }

  if (soldOutPlayerIds.size > 0) {
    pool = pool.filter((p) => !soldOutPlayerIds.has(p.id))
  }

  if (sku.pool === "ucl") {
    // No ingested club list means we cannot tell who is in Europe.
    // Sell nothing rather than sell the wrong thing.
    if (uclClubIds.size === 0) return []
    pool = pool.filter((p) => p.clubId != null && uclClubIds.has(p.clubId))
  }

  return pool
}

/**
 * Is there enough left in a pool to fill a pack?
 *
 * Checked before taking payment. A pack that ships short because the
 * pool ran dry is a refund conversation; refusing the sale isn't.
 */
export function canFillPack(sku: PackSku, pool: Player[]): boolean {
  return pool.length >= sku.cards
}

/**
 * Whole-roster pool for a SKU with no release or supply filtering.
 *
 * For seeding, previews and bot generation — paths that want a
 * plausible pack without depending on release state. Production pack
 * sales must go through `filterPoolForSku` with real inputs, so this
 * deliberately does not accept a SKU whose pool is scoped.
 */
export function unfilteredPool(all: Player[]): Player[] {
  return all
}
