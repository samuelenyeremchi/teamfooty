import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { isAdminSecretValid, logAdminAction, auditAdminCall } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"

export const maxDuration = 60

/**
 * POST /api/admin/migrate-offers-to-open
 *
 * One-off migration that converts card-specific offers into player-level
 * open offers. Part of the "offers are about the player, not the card"
 * architecture change. After this runs, the `offers` table is effectively
 * read-only (kept for audit); new bids all write to `open_offers`.
 *
 * Idempotent: rows that already have an equivalent open_offer from the same
 * buyer for the same player are skipped.
 *
 * Body:  { secret: <CRON_SECRET> }
 * Returns: { success, scanned, migrated, skipped, errors[] }
 */
export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  const body = await req.json().catch(() => ({ secret: "" }))
  const secret = body?.secret
  const endpoint = "/api/admin/migrate-offers-to-open"

  if (!isAdminSecretValid(secret)) {
    await logAdminAction({ req, endpoint, payload: null, secret, status: 401, error: "Unauthorized" })
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  return auditAdminCall({ req, endpoint, body, secret }, async () => {
    const db = getServiceClient()
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    try {
      const { data: pending, error } = await db
        .from("offers")
        .select("id, card_id, player_id, buyer_id, amount, expires_at, created_at")
        .eq("status", "pending")
        .gt("expires_at", new Date().toISOString())
      if (error) throw error

      if (!pending || pending.length === 0) {
        return NextResponse.json({ success: true, scanned: 0, migrated: 0, skipped: 0, errors: [] })
      }

      // Some offers in the old system had missing player_id (older rows).
      // Back-fill from the referenced card when possible.
      const orphanCardIds = [...new Set(pending.filter((o) => !o.player_id).map((o) => o.card_id))]
      const playerByCard = new Map<string, string>()
      if (orphanCardIds.length > 0) {
        const { data: cards } = await db.from("player_cards").select("id, player_id").in("id", orphanCardIds)
        for (const c of cards || []) playerByCard.set(c.id, c.player_id)
      }

      let migrated = 0
      let skipped = 0
      const errors: Array<{ offerId: string; error: string }> = []

      for (const o of pending) {
        const playerId = o.player_id || playerByCard.get(o.card_id)
        if (!playerId) {
          errors.push({ offerId: o.id, error: "no player_id, couldn't resolve from card" })
          continue
        }

        // Skip if the buyer already has an open offer for this player.
        const { data: existing } = await db
          .from("open_offers")
          .select("id")
          .eq("buyer_id", o.buyer_id)
          .eq("player_id", playerId)
          .eq("status", "open")
          .maybeSingle()
        if (existing) {
          // Mark the legacy card offer as migrated so we don't keep showing it.
          await db.from("offers").update({ status: "cancelled" }).eq("id", o.id)
          skipped++
          continue
        }

        const { error: insErr } = await db.from("open_offers").insert({
          buyer_id: o.buyer_id,
          player_id: playerId,
          price_per_card: o.amount,
          quantity: 1,
          filled: 0,
          status: "open",
          // Keep the original expiry window if it's still in the future,
          // otherwise give it a fresh 14-day runway.
          expires_at: o.expires_at ?? new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
          created_at: o.created_at,
        })
        if (insErr) {
          errors.push({ offerId: o.id, error: insErr.message })
          continue
        }

        // Mark the legacy row so subsequent runs skip it.
        await db.from("offers").update({ status: "cancelled" }).eq("id", o.id)
        migrated++
      }

      logger.info("Offer migration complete", { scanned: pending.length, migrated, skipped, errorCount: errors.length })
      return NextResponse.json({
        success: true,
        scanned: pending.length,
        migrated,
        skipped,
        errors,
      })
    } catch (err) {
      logger.error("migrate-offers-to-open failed", { error: err instanceof Error ? err.message : String(err) })
      return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
    }
  })
}
