import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"

// /api/user/export
//
// GDPR / right-to-data-portability surface. Returns a JSON dump of
// every off-chain record we hold for the authenticated caller.
// Response is rendered as a downloadable .json attachment so the
// browser saves it directly rather than rendering inline.
//
// What's included:
//   - profile        public-facing user record (display name, ref code,
//                    balances, joined date)
//   - cards          every player_cards row owned today
//   - squads         saved squad rows (lineup snapshots)
//   - picks          stat-comp picks per round
//   - notifications  last 200 inbox rows (full history would balloon
//                    the file for old accounts; 200 covers ~6 months
//                    of reasonable use)
//   - settlements    every prize_distributions row
//   - transactions   last 500 balance_transactions rows (ditto)
//
// What's deliberately excluded (PII / privacy / not-mine-to-export):
//   - privy_id, device_fingerprint, signup_ip — third-party / device
//     identifiers, not user-meaningful and risky to surface
//   - other users' rows (counter-parties on trades / barters surface
//     by display name only, never by privy_id or wallet)
//   - on-chain mint history — already permanent on-chain, queryable by
//     anyone via the contract address
//
// Rate-limit: 'mutation' (60/min) — generous since clicking 'export'
// is rare but the endpoint pulls multiple tables and is not free.

interface ExportPayload {
  exportedAt: string
  profile: Record<string, unknown> | null
  cards: Record<string, unknown>[]
  squads: Record<string, unknown>[]
  picks: Record<string, unknown>[]
  notifications: Record<string, unknown>[]
  settlements: Record<string, unknown>[]
  transactions: Record<string, unknown>[]
}

export async function GET(req: NextRequest) {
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

  // Resolve the canonical users.id from the Privy id.
  const { data: profileRow } = await db
    .from("users")
    .select(
      "id, display_name, ref_code, balance, has_claimed_pack, terms_accepted_at, onboarding_completed_at, last_seen_at, created_at, notification_prefs",
    )
    .eq("privy_id", auth.privyId)
    .maybeSingle()

  if (!profileRow) {
    return NextResponse.json({ error: "User not found" }, { status: 404 })
  }
  const userId = profileRow.id as string

  // Pull each user-scoped table in parallel — they're independent so
  // serializing would just add latency.
  const [cards, squads, picks, notifs, settles, txns] = await Promise.all([
    db.from("player_cards").select("*").eq("owner_id", userId),
    db.from("squads").select("*").eq("user_id", userId),
    db.from("competition_picks").select("*").eq("user_id", userId),
    db.from("notifications").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(200),
    db.from("prize_distributions").select("*").eq("user_id", userId),
    db.from("balance_transactions").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(500),
  ])

  // Log per-table errors but don't fail the export — partial data is
  // more useful than nothing, and most failures here are 'table
  // doesn't exist yet' for newly-added migrations.
  for (const [label, res] of [
    ["cards", cards], ["squads", squads], ["picks", picks],
    ["notifications", notifs], ["settlements", settles], ["transactions", txns],
  ] as const) {
    if (res.error) logger.warn(`user-export: ${label} fetch failed`, { userId, error: res.error.message })
  }

  const payload: ExportPayload = {
    exportedAt: new Date().toISOString(),
    profile: profileRow as Record<string, unknown>,
    cards: (cards.data ?? []) as Record<string, unknown>[],
    squads: (squads.data ?? []) as Record<string, unknown>[],
    picks: (picks.data ?? []) as Record<string, unknown>[],
    notifications: (notifs.data ?? []) as Record<string, unknown>[],
    settlements: (settles.data ?? []) as Record<string, unknown>[],
    transactions: (txns.data ?? []) as Record<string, unknown>[],
  }

  // attachment + .json filename so the browser saves it instead of
  // rendering inline. Date stamp keeps multiple exports identifiable.
  const filename = `teamfooty-export-${new Date().toISOString().slice(0, 10)}.json`
  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="${filename}"`,
      // Prevent any caching layer from holding onto a personal export.
      "Cache-Control": "private, no-store, max-age=0",
    },
  })
}
