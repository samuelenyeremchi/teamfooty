import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { logger } from "@/lib/logger"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getCompMeta } from "@/lib/competitions-meta"
import { notifyRoundLockApproaching, type LockThresholdCode } from "@/lib/notifications"

// /api/cron/round-lock-reminders
//
// Fires push notifications for rounds whose lock_at is within 12h, 6h,
// 3h, 2h, 1h, or 30m. Idempotent via lock_<code>_notified_at flags on
// competition_rounds (migrations 050 + 058).
//
// Auth: Vercel cron sends Authorization: Bearer <CRON_SECRET>. Also
// accepts ?secret= for manual runs. Tight rate limit on top of that.
//
// Cadence: every 15 min. Smallest threshold (30m) is comfortably wider
// than the cron interval so we can't miss it; larger thresholds only
// fire once per round (idempotency flag), so the wider their windows
// the better.
//
// Threshold tiers — each describes:
//   max:        upper bound in ms; if remaining < max AND prior tier's
//               flag is set (or there is no prior tier), this tier may
//               fire. Walked top-down from largest threshold so we
//               always fire reminders in chronological order.
//   flagField:  column name to set after dispatch.
//   priorFlag:  column name of the next-larger threshold's flag; the
//               cron only fires THIS tier once the prior tier has
//               fired (prevents leapfrogging users into urgent copy
//               when they joined inside the inner window).
//
// User scoping: notifies every user with picks for that round. Users
// without picks (haven't engaged with the comp) don't receive a push
// — Vicente's reads from squads, stat comps from competition_picks.
// Honors the same Web Push subscription state as other notifications;
// users with push disabled get the in-app notification only.

export const maxDuration = 60

interface ThresholdTier {
  code: LockThresholdCode
  maxMs: number
  flagField: string
}

// Ordered largest → smallest. The cron walks this top-down looking
// for the FIRST tier whose flag is unset; that's the next threshold
// to fire for the round.
const THRESHOLDS: ThresholdTier[] = [
  { code: "12h", maxMs: 12 * 60 * 60_000, flagField: "lock_12h_notified_at" },
  { code: "6h",  maxMs:  6 * 60 * 60_000, flagField: "lock_6h_notified_at"  },
  { code: "3h",  maxMs:  3 * 60 * 60_000, flagField: "lock_3h_notified_at"  },
  { code: "2h",  maxMs:  2 * 60 * 60_000, flagField: "lock_2h_notified_at"  },
  { code: "1h",  maxMs:      60 * 60_000, flagField: "lock_1h_notified_at"  },
  { code: "30m", maxMs:      30 * 60_000, flagField: "lock_30m_notified_at" },
]
// Outer query window — pull every round whose lock is within the
// largest threshold so we never miss the 12h tier.
const OUTER_WINDOW_MS = THRESHOLDS[0].maxMs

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
  lock_12h_notified_at: string | null
  lock_6h_notified_at:  string | null
  lock_3h_notified_at:  string | null
  lock_2h_notified_at:  string | null
  lock_1h_notified_at:  string | null
  lock_30m_notified_at: string | null
}

/**
 * Pick the next threshold to fire for a given round + remaining time.
 * Walks largest → smallest; returns the first tier whose:
 *   1. window currently includes `remaining` (remaining <= maxMs), AND
 *   2. flag is still null (idempotency).
 *
 * Returns null when nothing should fire — either everything's already
 * been sent or the round is still outside even the 12h window.
 */
function pickThreshold(round: RoundRow, remaining: number): ThresholdTier | null {
  for (const tier of THRESHOLDS) {
    if (remaining > tier.maxMs) continue  // outside this tier's window
    const flagValue = (round as unknown as Record<string, string | null>)[tier.flagField]
    if (flagValue) continue  // already fired
    return tier
  }
  return null
}

export async function GET(req: NextRequest) {
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  if (!authorize(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const now = Date.now()
  const outerBound = new Date(now + OUTER_WINDOW_MS).toISOString()
  const nowIso = new Date(now).toISOString()

  // Pull every round whose lock is in the next 12h AND lock_at is
  // still in the future. Threshold detection happens per-round in JS
  // since the same row may need different tiers fired across calls.
  const { data: roundRows, error } = await db
    .from("competition_rounds")
    .select(
      "id, competition_id, round_label, lock_at, " +
      "lock_12h_notified_at, lock_6h_notified_at, lock_3h_notified_at, " +
      "lock_2h_notified_at, lock_1h_notified_at, lock_30m_notified_at",
    )
    .lte("lock_at", outerBound)
    .gt("lock_at", nowIso)

  if (error) {
    logger.error("round-lock-reminders: rounds fetch failed", { error: error.message })
    return NextResponse.json({ error: "Failed to load rounds" }, { status: 500 })
  }

  // The wide select returns rows whose type Supabase can't fully
  // infer (long column lists confuse the codegen). Cast through
  // unknown — the shape is verified by the SELECT list above.
  const rounds = ((roundRows ?? []) as unknown) as RoundRow[]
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

    const tier = pickThreshold(round, remaining)
    if (!tier) {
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
          threshold: tier.code,
        })
        sent++
      } catch (err) {
        errors.push(
          `${round.id} → ${userId}: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }

    // Set the flag for this threshold so we don't re-fire next tick.
    const { error: updateErr } = await db
      .from("competition_rounds")
      .update({ [tier.flagField]: new Date().toISOString() })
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
