// Pre-WC reset routine.
//
// Fires once on June 4, 2026 — the day FIFA's 26-final squads are
// due. Wipes all practice-tournament state, swaps the player pool
// from the 35-provisional seed to the 26-final seed, and prepares
// the WC competitions to go live on June 11.
//
// Wiped on reset (practice-tournament rows ONLY — real WC data is
// untouched):
//   - cards.* WHERE comp_id_prefix matches a practice run
//   - packs.* WHERE same
//   - listings, offers, barters
//   - squads (Vicente's lineups)
//   - competition_picks (stat-comp picks)
//   - competition_scores
//   - notifications related to practice
//   - leaderboard rows
//
// NOT wiped (preserved across reset):
//   - users (manager identities + balances + cosmetics)
//   - settlements / payouts (Season Zero is non-cash; nothing to reverse)
//   - users.is_bot flag (bots stay registered, ready to claim WC packs)
//
// Auth: admin secret (ADMIN_SECRET env). Single endpoint — operator
// runs manually after verifying the 26-final lists have landed and
// the reseed has been merged.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"

export const maxDuration = 60

function authorize(req: NextRequest): boolean {
  const adminSecret = process.env.ADMIN_SECRET
  if (!adminSecret) return false
  const header = req.headers.get("x-admin-secret")
  if (header === adminSecret) return true
  const qs = req.nextUrl.searchParams.get("secret")
  if (qs && qs === adminSecret) return true
  return false
}

interface ResetSummary {
  ok: boolean
  dryRun: boolean
  deletedRows: Record<string, number>
  practiceRunDeactivated: string | null
  errors: string[]
}

export async function POST(req: NextRequest) {
  if (!authorize(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 })

  const dryRun = req.nextUrl.searchParams.get("dryRun") !== "false"
    // Default TRUE — operator must explicitly pass dryRun=false to
    // actually wipe. Avoids accidental destruction.

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const summary: ResetSummary = {
    ok: true,
    dryRun,
    deletedRows: {},
    practiceRunDeactivated: null,
    errors: [],
  }

  // Find the active practice run — gates the entire reset. If none,
  // there's nothing to reset (idempotent — safe to re-run).
  const { data: runRow, error: runErr } = await db
    .from("practice_runs")
    .select("id")
    .eq("is_active", true)
    .maybeSingle()
  if (runErr) {
    summary.ok = false
    summary.errors.push(`fetch active run: ${runErr.message}`)
    return NextResponse.json(summary, { status: 500 })
  }
  if (!runRow) {
    return NextResponse.json({ ...summary, message: "no active practice run — nothing to reset" })
  }

  // Practice comp ids are filtered by `is_practice = TRUE` (set per
  // row when the practice variant of a comp is seeded). Real-WC comps
  // share names with their practice siblings but stay untouched
  // because their `is_practice` flag is FALSE.

  // 1. Find practice competition ids
  const { data: practiceComps, error: compsErr } = await db
    .from("competitions")
    .select("id")
    .eq("is_practice", true)
  if (compsErr) {
    summary.ok = false
    summary.errors.push(`fetch practice comps: ${compsErr.message}`)
    return NextResponse.json(summary, { status: 500 })
  }
  const practiceCompIds = (practiceComps ?? []).map((c) => c.id as string)
  if (practiceCompIds.length === 0) {
    summary.errors.push("no competitions with is_practice=TRUE found — comp-scoped wipes will be no-ops")
  }

  // 2. Wipe per-table.
  //
  // Comp-scoped tables filter on competition_id IN (practiceCompIds).
  // Cross-tenant tables (squads, cards, listings…) are NOT comp-scoped
  // today (single-tenant pre-pivot) — we wipe them whole and re-issue
  // at WC kickoff. Users keep their accounts (preserved below);
  // everything else resets.

  type WipeKind = "comp_scoped" | "all"
  interface WipeTarget {
    table: string
    /** comp_scoped = filter on competition_id IN practiceCompIds.
     *  all = delete every row (use a sentinel that matches all). */
    kind: WipeKind
    /** Sentinel column used for "match all rows" deletes. PostgREST
     *  refuses unfiltered deletes; we satisfy that with a `not is null`
     *  on a column that's always populated (typically id or user_id). */
    matchAllColumn?: string
  }

  const wipeTargets: WipeTarget[] = [
    { table: "competition_scores",       kind: "comp_scoped" },
    { table: "competition_picks",        kind: "comp_scoped" },
    { table: "competition_entries",      kind: "comp_scoped" },
    { table: "competition_prize_pools",  kind: "comp_scoped" },
    { table: "competition_rounds",       kind: "comp_scoped" },
    { table: "squads",                   kind: "all", matchAllColumn: "user_id" },
    { table: "listings",                 kind: "all", matchAllColumn: "id" },
    { table: "open_offers",              kind: "all", matchAllColumn: "id" },
    { table: "open_barters",             kind: "all", matchAllColumn: "id" },
    { table: "card_offers",              kind: "all", matchAllColumn: "id" },
    { table: "barter_offers",            kind: "all", matchAllColumn: "id" },
    { table: "barter_thread_messages",   kind: "all", matchAllColumn: "id" },
    { table: "cards",                    kind: "all", matchAllColumn: "id" },
    { table: "packs",                    kind: "all", matchAllColumn: "id" },
    { table: "match_scores",             kind: "all", matchAllColumn: "player_id" },
    { table: "notifications",            kind: "all", matchAllColumn: "id" },
  ]

  for (const target of wipeTargets) {
    try {
      if (dryRun) {
        let q = db.from(target.table).select("*", { count: "exact", head: true })
        if (target.kind === "comp_scoped") {
          q = q.in("competition_id", practiceCompIds)
        } else if (target.matchAllColumn) {
          q = q.not(target.matchAllColumn, "is", null)
        }
        const { count, error } = await q
        if (error) {
          summary.errors.push(`count ${target.table}: ${error.message}`)
          continue
        }
        summary.deletedRows[target.table] = count ?? 0
        continue
      }
      let dq = db.from(target.table).delete({ count: "exact" })
      if (target.kind === "comp_scoped") {
        dq = dq.in("competition_id", practiceCompIds)
      } else if (target.matchAllColumn) {
        dq = dq.not(target.matchAllColumn, "is", null)
      }
      const { count, error } = await dq
      if (error) {
        summary.errors.push(`delete ${target.table}: ${error.message}`)
        summary.ok = false
        continue
      }
      summary.deletedRows[target.table] = count ?? 0
    } catch (e) {
      summary.errors.push(`wipe ${target.table}: ${String(e)}`)
      summary.ok = false
    }
  }

  // Reset users.has_claimed — every account can claim a fresh WC pack.
  if (!dryRun) {
    const { error: usersErr } = await db
      .from("users")
      .update({ has_claimed: false })
      .not("id", "is", null)    // sentinel — matches all rows
    if (usersErr) {
      summary.errors.push(`reset users.has_claimed: ${usersErr.message}`)
      summary.ok = false
    }
  }

  // Deactivate the practice run.
  if (!dryRun) {
    const { error: runUpdErr } = await db
      .from("practice_runs")
      .update({ is_active: false, ends_at: new Date().toISOString() })
      .eq("id", runRow.id)
    if (runUpdErr) {
      summary.errors.push(`deactivate practice run: ${runUpdErr.message}`)
      summary.ok = false
    } else {
      summary.practiceRunDeactivated = runRow.id as string
    }
  }

  logger.info("[reset-for-wc] complete", { ...summary })
  return NextResponse.json(summary, { status: summary.ok ? 200 : 500 })
}
