import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getCompMeta } from "@/lib/competitions-meta"
import { notifyRoundLockApproaching } from "@/lib/notifications"

// /api/cron/round-lock-reminders
//
// Fires push notifications for rounds whose lock_at is within 2h or 1h.
// Idempotent via lock_2h_notified_at / lock_1h_notified_at flags on
// competition_rounds (migration 050).
//
// Auth: Vercel cron sends Authorization: Bearer <CRON_SECRET>. Also
// accepts ?secret= for manual runs. Tight rate limit on top of that.
//
// Recommended cadence: every 15 min. The two threshold windows are
// each ~1h wide, so 15-min granularity fires reliably without missing.
//
// User scoping: notifies every user with picks for that round. Users
// without picks (haven't engaged with the comp) don't receive a push
// — Vicente's reads from squads, stat comps from competition_picks.
// Honors the same Web Push subscription state as other notifications;
// users with push disabled get the in-app notification only.

export const maxDuration = 60

function authorize(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return false
  const authHeader = req.headers.get("authorization")
  if (authHeader === `Bearer ${cronSecret}`) return true
  const qs = req.nextUrl.searchParams.get("secret")
  if (qs && qs === cronSecret) return true
  return false
}

interface RoundRow {
  id: string
  competition_id: string
  round_label: string
  lock_at: string
  lock_2h_notified_at: string | null
  lock_1h_notified_at: string | null
}

export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  if (!authorize(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const now = Date.now()
  const in2h = new Date(now + 2 * 60 * 60_000).toISOString()
  const in1h = new Date(now + 1 * 60 * 60_000).toISOString()
  const nowIso = new Date(now).toISOString()

  // Pull every round whose lock is in the next 2h, hasn't fired the
  // 2h flag yet, AND lock_at is still in the future. Same query for
  // both thresholds — we filter in JS to choose which threshold each
  // round qualifies for.
  const { data: roundRows, error } = await db
    .from("competition_rounds")
    .select("id, competition_id, round_label, lock_at, lock_2h_notified_at, lock_1h_notified_at")
    .lte("lock_at", in2h)
    .gt("lock_at", nowIso)

  if (error) {
    logger.error("round-lock-reminders: rounds fetch failed", { error: error.message })
    return NextResponse.json({ error: "Failed to load rounds" }, { status: 500 })
  }

  const rounds = (roundRows ?? []) as RoundRow[]
  let sent = 0
  let skipped = 0
  const errors: string[] = []

  for (const round of rounds) {
    const lockMs = new Date(round.lock_at).getTime()
    const remaining = lockMs - now
    if (remaining <= 0) {
      skipped++
      continue
    }
    // Determine threshold tier:
    //   <1h  → fire 1h push (only if 1h flag absent AND lock_at - now < 1h)
    //   <2h  → fire 2h push (only if 2h flag absent)
    let threshold: 1 | 2 | null = null
    if (remaining < 60 * 60_000 && !round.lock_1h_notified_at) {
      threshold = 1
    } else if (!round.lock_2h_notified_at) {
      threshold = 2
    }
    if (!threshold) {
      skipped++
      continue
    }

    const meta = getCompMeta(round.competition_id)
    if (!meta) {
      skipped++
      continue
    }

    // Resolve users to notify — anyone with picks in this comp+round
    // (stat comps) OR anyone with a saved squad for Vicente's. Vicente's
    // is the umbrella: notifications matter for every signed-up user
    // with a squad, not just users who explicitly engaged with that
    // comp in this round.
    const userIds = new Set<string>()

    if (meta.kind === "lineup") {
      // Vicente's — notify every user with a saved squad row.
      const { data: squadRows } = await db
        .from("squads")
        .select("user_id")
        .eq("competition_id", "wc2026")
      for (const row of (squadRows ?? []) as { user_id: string }[]) {
        userIds.add(row.user_id)
      }
    } else {
      // Stat comp — notify users with picks for this specific round.
      const { data: pickRows } = await db
        .from("competition_picks")
        .select("user_id")
        .eq("competition_id", round.competition_id)
        .eq("round_id", round.id)
      for (const row of (pickRows ?? []) as { user_id: string }[]) {
        userIds.add(row.user_id)
      }
    }

    for (const userId of userIds) {
      try {
        await notifyRoundLockApproaching({
          userId,
          compId: round.competition_id,
          compName: meta.name,
          roundLabel: round.round_label,
          hoursRemaining: threshold,
        })
        sent++
      } catch (err) {
        errors.push(
          `${round.id} → ${userId}: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }

    // Set the flag for this threshold so we don't re-fire next tick.
    const updateField = threshold === 1
      ? { lock_1h_notified_at: new Date().toISOString() }
      : { lock_2h_notified_at: new Date().toISOString() }
    const { error: updateErr } = await db
      .from("competition_rounds")
      .update(updateField)
      .eq("id", round.id)
    if (updateErr) {
      errors.push(`${round.id}: flag update failed: ${updateErr.message}`)
    }
  }

  logger.info("round-lock-reminders: pass complete", {
    consideredRounds: rounds.length,
    sent,
    skipped,
    errors: errors.length,
  })

  return NextResponse.json({
    consideredRounds: rounds.length,
    sent,
    skipped,
    errors,
  })
}
