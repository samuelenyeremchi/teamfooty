import { NextRequest, NextResponse } from "next/server"
import { randomUUID } from "crypto"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"

// /api/user/account
//
// DELETE — self-serve soft account deletion. The privy_id is
// rotated to a 'deleted:<uuid>' sentinel so existing
// eq("privy_id", X) lookups across the codebase naturally return
// zero rows for the deleted user; PII columns (display_name,
// wallet_address, avatar_url) are cleared / sentinel'd; the
// original Privy id moves to deleted_privy_id for audit.
//
// What's preserved:
//   - The users row itself (id, created_at, deleted_at, prize
//     history, NFTs minted, leaderboard rank). Required for the
//     on-chain card history to remain attributable + for prize
//     pool accounting to balance.
//   - player_cards remain owned by the deleted users.id row but
//     no client surface will resolve back to a logged-in session.
//
// What's cleared:
//   - display_name → '[deleted]' (NOT NULL constraint so we can't
//     null it; sentinel marks the row in admin queries)
//   - wallet_address → NULL
//   - avatar_url → NULL
//   - privy_id → 'deleted:<uuid>' sentinel (UNIQUE constraint
//     stays intact; old privy_id moves to deleted_privy_id)
//
// What client must do after success:
//   - Privy logout (we can't do that server-side; the OAuth
//     session lives in their browser)
//   - Clear local store / redirect to /
//
// If the user re-authenticates with the same Privy id later, our
// auth-sync /api/user POST sees no row (privy_id rotated) and
// creates a fresh row — they start a new account. Old data stays
// isolated under the deleted users.id with deleted_at set.

export async function DELETE(req: NextRequest) {
  // Resolve auth first so the rate-limit bucket is per-user
  // (privyId) instead of falling back to per-IP. Otherwise two
  // signed-in users behind the same NAT would share one bucket.
  const auth = await verifyAuth(req)
  if (!auth.authenticated || !auth.privyId || auth.privyId === "unverified") {
    return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
  }

  const rl = await enforceRateLimit(req, "mutation", auth.privyId)
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  // Resolve the active row. If it's already soft-deleted, the
  // privy_id wouldn't match — that's the desired terminal state, so
  // we 404 instead of silently no-op'ing.
  const { data: existing } = await db
    .from("users")
    .select("id, privy_id")
    .eq("privy_id", auth.privyId)
    .maybeSingle()

  if (!existing) {
    return NextResponse.json({ error: "User not found" }, { status: 404 })
  }

  // Sentinel preserves the UNIQUE NOT NULL privy_id constraint
  // while making the row invisible to future eq("privy_id", X)
  // lookups. The deleted: prefix + UUID also makes it trivially
  // greppable in admin queries: WHERE privy_id LIKE 'deleted:%'.
  const sentinel = `deleted:${randomUUID()}`

  const { error: updateErr } = await db
    .from("users")
    .update({
      deleted_at: new Date().toISOString(),
      deleted_privy_id: existing.privy_id,
      privy_id: sentinel,
      display_name: "[deleted]",
      wallet_address: null,
      avatar_url: null,
    })
    .eq("id", existing.id)

  if (updateErr) {
    logger.error("account-delete failed", { userId: existing.id, error: updateErr.message })
    return NextResponse.json({ error: "Failed to delete account" }, { status: 500 })
  }

  logger.info("Account soft-deleted", { userId: existing.id })
  return NextResponse.json({ success: true })
}
