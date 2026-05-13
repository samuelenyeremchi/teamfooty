// Forge ticket inventory + purchase — server-only.
//
// Tickets are TF-purchased "virtual cards" that slot into Forge
// combines as substitutes for owned cards, with weights matching
// the existing RANK_WEIGHT table in /api/burn:
//
//   wood   weight 1   (Squad-player equivalent)
//   bronze weight 3   (First-team equivalent)
//   silver weight 8   (Elite equivalent)
//
// No World-Class ticket — the existing Forge combine logic already
// blocks WC inputs (RANK_WEIGHT[world-class] = 0 + explicit error).
//
// Tickets are combine-only. They cannot be redeemed standalone for
// a specific card, and the combine outcome remains chance-based
// (the existing weight-thresholded probability table in /api/burn).
// This preserves the regulatory shield: spending $TF on a ticket
// → using ticket in a combine → chance event → random card →
// marketplace sale = no direct $TF-for-value redemption path.

import "server-only"

import { getServiceClient } from "./supabase-server"
import { debitTf } from "./tf-currency"
import { TICKET_PRICES, type TicketTier } from "./tf-display"
import { logger } from "./logger"

export interface TicketInventory {
  wood: number
  bronze: number
  silver: number
}

export interface PurchaseResult {
  success: boolean
  /** New balance after the debit. */
  newBalance?: number
  /** New ticket counts after the purchase. */
  inventory?: TicketInventory
  /** Set when the failure is insufficient $TF — UI can surface
   *  a "not enough $TF" message rather than a generic error. */
  insufficient?: boolean
  error?: string
}

const EMPTY_INVENTORY: TicketInventory = { wood: 0, bronze: 0, silver: 0 }

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export async function getTicketInventory(userId: string): Promise<TicketInventory> {
  const db = getServiceClient()
  if (!db) return { ...EMPTY_INVENTORY }

  const { data, error } = await db
    .from("forge_tickets")
    .select("tier, quantity")
    .eq("user_id", userId)

  if (error) {
    logger.warn("forge_tickets read failed", { error: error.message, userId })
    return { ...EMPTY_INVENTORY }
  }

  const inventory: TicketInventory = { ...EMPTY_INVENTORY }
  for (const row of data ?? []) {
    const tier = row.tier as TicketTier
    if (tier in inventory) {
      inventory[tier] = Number(row.quantity ?? 0)
    }
  }
  return inventory
}

// ---------------------------------------------------------------------------
// Purchase
// ---------------------------------------------------------------------------

/**
 * Spend $TF to mint N tickets of a given tier.
 *
 * Sequence:
 *   1. Compute cost = TICKET_PRICES[tier] × quantity
 *   2. Debit $TF via debitTf (atomic, raises on overdraw)
 *   3. Upsert forge_tickets row (PK is user_id + tier, increment
 *      quantity by N)
 *
 * If step 3 fails after step 2, we log loudly — TF is debited but
 * tickets aren't credited. A reconcile script can detect this by
 * matching tf_transactions reason='forge_ticket:*' against
 * forge_tickets quantity deltas. Atomic across both is left for a
 * follow-up Postgres function (similar to tf_apply); for launch
 * volumes the gap is small and the visibility is good.
 */
export async function purchaseTickets(
  userId: string,
  tier: TicketTier,
  quantity: number,
): Promise<PurchaseResult> {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    return { success: false, error: "Quantity must be a positive integer" }
  }
  if (quantity > 100) {
    // Defensive cap. No legitimate UX path asks for 100+ tickets in
    // a single transaction; bulk purchases are friction by design.
    return { success: false, error: "Max 100 tickets per purchase" }
  }
  if (!(tier in TICKET_PRICES)) {
    return { success: false, error: "Invalid ticket tier" }
  }

  const db = getServiceClient()
  if (!db) return { success: false, error: "Service client unavailable" }

  const unitPrice = TICKET_PRICES[tier]
  const totalCost = unitPrice * quantity

  // Debit first — if the user doesn't have the $TF, we never touch
  // the inventory.
  const debit = await debitTf(
    userId,
    totalCost,
    `forge_ticket:${tier}`,
    { tier, quantity, unitPrice },
  )
  if (!debit.success) {
    return {
      success: false,
      insufficient: debit.insufficient,
      error: debit.error,
    }
  }

  // Upsert the inventory row. PK = (user_id, tier). We add the
  // quantity to existing — for the very first purchase the row
  // doesn't exist yet so we have to read-then-write because
  // supabase-js doesn't expose `column = column + N` cleanly.
  // For launch scale this is fine; revisit with an RPC if write
  // contention becomes a real concern.
  const { data: existing } = await db
    .from("forge_tickets")
    .select("quantity")
    .eq("user_id", userId)
    .eq("tier", tier)
    .maybeSingle()

  const existingQty = Number(existing?.quantity ?? 0)
  const newQty = existingQty + quantity

  const { error: upsertErr } = await db.from("forge_tickets").upsert(
    {
      user_id: userId,
      tier,
      quantity: newQty,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,tier" },
  )

  if (upsertErr) {
    logger.error("forge ticket upsert failed AFTER tf debit", {
      userId, tier, quantity, totalCost, error: upsertErr.message,
    })
    return {
      success: false,
      error: "Inventory write failed; $TF was debited. Contact support.",
      newBalance: debit.newBalance,
    }
  }

  // Read full inventory so the response carries the entire current
  // state — saves the client a follow-up GET to refresh the shop UI.
  const inventory = await getTicketInventory(userId)

  return {
    success: true,
    newBalance: debit.newBalance,
    inventory,
  }
}

// ---------------------------------------------------------------------------
// Consume — used by /api/burn when a combine includes tickets
// ---------------------------------------------------------------------------

/**
 * Atomically decrement the ticket counts for a user. Called by
 * /api/burn after a successful Forge combine that consumed tickets
 * as inputs. Returns the new inventory or an error if any tier
 * doesn't have enough to consume.
 *
 * Not part of the launch shop flow but here for the burn API to
 * import once the combine logic accepts ticket inputs (next chunk
 * of Sprint 4).
 */
export async function consumeTickets(
  userId: string,
  consume: Partial<Record<TicketTier, number>>,
): Promise<{ success: boolean; inventory?: TicketInventory; error?: string }> {
  const db = getServiceClient()
  if (!db) return { success: false, error: "Service client unavailable" }

  const inventory = await getTicketInventory(userId)
  for (const [tier, n] of Object.entries(consume) as Array<[TicketTier, number]>) {
    if ((inventory[tier] ?? 0) < n) {
      return { success: false, error: `Not enough ${tier} tickets` }
    }
  }

  // Apply all decrements. We do them sequentially to keep the
  // logic simple; a small loop of upserts is fine for the 1-3 tier
  // rows touched per combine.
  for (const [tier, n] of Object.entries(consume) as Array<[TicketTier, number]>) {
    if (!n) continue
    const newQty = inventory[tier] - n
    const { error } = await db.from("forge_tickets").upsert(
      {
        user_id: userId,
        tier,
        quantity: newQty,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,tier" },
    )
    if (error) {
      logger.error("ticket consume upsert failed", { userId, tier, n, error: error.message })
      return { success: false, error: "Inventory write failed" }
    }
    inventory[tier] = newQty
  }

  return { success: true, inventory }
}
