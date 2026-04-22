import { NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"

// GET /api/health — schema-drift detection
//
// Motivation: migration 030 shipped to git but was never applied in the
// Supabase SQL Editor in prod, so /api/user's SELECT referenced a missing
// column and masked the root cause behind a generic "[object Object]"
// error for hours. This endpoint makes "did I forget a migration?" a
// single GET instead of a multi-hour debugging session.
//
// Strategy: probe each table by selecting the expected column set with
// `head: true`. If any column is missing, Supabase returns Postgres
// error 42703 — we surface the exact message so ops knows which migration
// to apply. A probe failure for a non-42703 reason (RLS, auth, network)
// is reported as `check_failed`, not `missing`, so we don't cry wolf.
//
// Public read, no auth. Returns only schema presence booleans, no user
// data. Safe to expose to uptime monitors.

const EXPECTED_COLUMNS: Record<string, string[]> = {
  users: [
    "id", "privy_id", "display_name", "wallet_address", "has_claimed_pack",
    "balance", "total_points", "group_stage_points", "knockout_points",
    "weighted_score", "onboarding_completed_at", "ref_code",
    // Day 10 (migration 034) — age gate + terms of service
    "age_confirmed_at", "tos_accepted_at",
  ],
  player_cards: ["id", "player_id", "owner_id", "mint_number", "token_id", "list_expires_at", "listable_after", "season_id"],
  squads: ["id", "user_id", "competition_id"],
  user_referrals: ["referrer_id", "referee_id", "ref_code"],
  user_push_subscriptions: ["endpoint", "user_id", "active"],
  tournament_state: ["phase"],
  prize_distributions: ["tier"],
  balance_transactions: ["user_id", "type", "amount"],
  trades: ["id", "on_chain_status"],
  open_barter_offers: ["id", "on_chain_status"],
  admin_audit_log: ["id"],
  // Day 8 (migration 032): private-league primitives.
  leagues: ["id", "name", "slug", "mode", "invite_code", "max_members", "is_public", "season_id"],
  league_members: ["league_id", "user_id", "role"],
  league_invites: ["id", "league_id", "code", "used_at"],
  league_cards: ["id", "league_id", "owner_id", "player_id", "source"],
  league_trades: ["id", "league_id", "card_id", "type", "amount_usdc", "onchain_tx_hash"],
}

type TableStatus =
  | { ok: true }
  | { ok: false; reason: "missing_column" | "check_failed"; code?: string; message: string }

export async function GET() {
  const db = getServiceClient()
  if (!db) {
    return NextResponse.json(
      { ok: false, reason: "no_db_client", hint: "Check SUPABASE_SERVICE_ROLE_KEY env var" },
      { status: 503 },
    )
  }

  const results: Record<string, TableStatus> = {}
  const missing: string[] = []

  await Promise.all(
    Object.entries(EXPECTED_COLUMNS).map(async ([table, cols]) => {
      try {
        const { error } = await db.from(table).select(cols.join(", "), { head: true, count: "exact" }).limit(1)
        if (!error) {
          results[table] = { ok: true }
          return
        }
        // 42703 = undefined_column. Message typically contains the column name.
        if (error.code === "42703") {
          results[table] = { ok: false, reason: "missing_column", code: error.code, message: error.message }
          missing.push(`${table}: ${error.message}`)
          return
        }
        // Anything else (table missing, RLS, network) — flag but don't confuse
        // with schema drift.
        results[table] = { ok: false, reason: "check_failed", code: error.code, message: error.message }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        results[table] = { ok: false, reason: "check_failed", message }
      }
    }),
  )

  const ok = missing.length === 0 && Object.values(results).every((r) => r.ok)

  if (!ok) {
    logger.warn("Health check reported drift", { missing, results })
  }

  return NextResponse.json(
    {
      ok,
      missing,
      tables: results,
      expectedColumns: EXPECTED_COLUMNS,
      timestamp: new Date().toISOString(),
    },
    { status: ok ? 200 : 503 },
  )
}
