import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"

// /api/player-status
//
// Bulk feed of active player_status rows for the
// PlayerOverlayProvider on the client. Drives the INJURED /
// SUSPENDED card overlays app-wide (team page, marketplace browse,
// collection grid, composite card modal — every card render that
// resolves through PlayerCardComponent).
//
// Shape: lean — only the fields the overlay needs to compute its
// label + sub-line. reason + returns_at + matches_out flow through
// so the future "14D OUT" / "2 MATCHES" sub-text can come from one
// source.
//
// Public read (no auth required). Rate-limited at 'read' (120/min)
// since the provider fetches once per session at mount.

interface ApiPlayerStatusRow {
  player_id: string
  status: "out" | "doubtful" | "suspended"
  reason: string | null
  returns_at: string | null
  matches_out: number | null
  updated_at: string
}

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "read")
  if (rl) return rl

  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ items: [] })

  const { data, error } = await db
    .from("player_status")
    .select("player_id, status, reason, returns_at, matches_out, updated_at")
    .neq("status", "available")
    .order("updated_at", { ascending: false })

  if (error) {
    logger.warn("player-status GET failed", { error: error.message })
    return NextResponse.json({ items: [] })
  }

  return NextResponse.json({ items: (data ?? []) as ApiPlayerStatusRow[] })
}
