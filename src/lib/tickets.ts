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
 * Atomic via the purchase_tickets Postgres RPC (migration 070).
 * Single transaction wraps the debit + ledger insert + inventory
 * upsert so concurrent same-tier purchases can't lose updates.
 * Raises "insufficient $TF" via the users.tf_balance CHECK
 * constraint when the user can't afford.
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
    return { success: false, error: "Max 100 tickets per purchase" }
  }
  if (!(tier in TICKET_PRICES)) {
    return { success: false, error: "Invalid ticket tier" }
  }

  const db = getServiceClient()
  if (!db) return { success: false, error: "Service client unavailable" }

  const unitPrice = TICKET_PRICES[tier]

  const { data, error } = await db.rpc("purchase_tickets", {
    p_user_id: userId,
    p_tier: tier,
    p_quantity: quantity,
    p_unit_price: unitPrice,
  })

  if (error) {
    // CHECK (tf_balance >= 0) violation → user couldn't afford.
    if (/tf_balance|violates check constraint|new row.*violates/i.test(error.message)) {
      return { success: false, insufficient: true, error: "Insufficient $TF balance" }
    }
    if (/user_not_found/i.test(error.message)) {
      return { success: false, error: "User not found" }
    }
    if (/invalid_quantity|invalid_tier/i.test(error.message)) {
      return { success: false, error: "Invalid purchase parameters" }
    }
    logger.warn("purchase_tickets rpc failed", { error: error.message, userId, tier, quantity })
    return { success: false, error: error.message }
  }

  const payload = (data ?? {}) as { newBalance?: number; tier?: string; newQuantity?: number }

  // Build the full inventory snapshot for the response so the
  // client can update without a follow-up GET. The RPC only
  // returns the touched tier's new quantity, so we read the
  // other two from a separate select.
  const inventory = await getTicketInventory(userId)

  return {
    success: true,
    newBalance: Number(payload.newBalance ?? 0),
    inventory,
  }
}

// ---------------------------------------------------------------------------
// Consume — called by /api/burn when a combine includes tickets
// ---------------------------------------------------------------------------

/**
 * Atomically decrement the ticket counts for a user. Wraps the
 * consume_tickets Postgres RPC (migration 070) which locks each
 * involved row via SELECT … FOR UPDATE in sorted-key order to
 * prevent both lost-update races and deadlocks across concurrent
 * combines.
 */
export async function consumeTickets(
  userId: string,
  consume: Partial<Record<TicketTier, number>>,
): Promise<{ success: boolean; inventory?: TicketInventory; error?: string }> {
  const db = getServiceClient()
  if (!db) return { success: false, error: "Service client unavailable" }

  // Build the JSONB-friendly payload. Skip zero/missing tiers so
  // the RPC doesn't lock rows it won't touch.
  const payload: Record<string, number> = {}
  for (const [tier, n] of Object.entries(consume) as Array<[TicketTier, number]>) {
    if (n && n > 0) payload[tier] = n
  }
  if (Object.keys(payload).length === 0) {
    // Nothing to consume — return current inventory.
    return { success: true, inventory: await getTicketInventory(userId) }
  }

  const { error } = await db.rpc("consume_tickets", {
    p_user_id: userId,
    p_consume: payload,
  })

  if (error) {
    if (/insufficient_tickets:(\w+)/i.test(error.message)) {
      const m = error.message.match(/insufficient_tickets:(\w+)/i)
      const tier = m?.[1] ?? "tickets"
      return { success: false, error: `Not enough ${tier} tickets` }
    }
    if (/invalid_tier/i.test(error.message)) {
      return { success: false, error: "Invalid ticket tier" }
    }
    logger.error("consume_tickets rpc failed", { userId, payload, error: error.message })
    return { success: false, error: "Inventory write failed" }
  }

  const inventory = await getTicketInventory(userId)
  return { success: true, inventory }
}
