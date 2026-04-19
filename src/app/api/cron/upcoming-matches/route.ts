import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { getMatches } from "@/lib/football-data"
import { ALL_PLAYERS } from "@/data/players"
import { notifyUser } from "@/lib/notifications"
import { logger } from "@/lib/logger"
import { enforceRateLimit } from "@/lib/rate-limit"

// GET /api/cron/upcoming-matches
//
// Vercel cron target — runs hourly. Finds matches kicking off in the next
// ~60 minutes and notifies every user with a squad member on either team.
// Each notification carries an external_ref so we don't spam the user on
// subsequent cron ticks.
//
// Auth: Vercel cron sends Authorization: Bearer <CRON_SECRET>. Also accepts
// a ?secret= query param for manual runs.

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

// Every possible starter slot column across all 4 supported formations.
// Unused slots are always null so filtering Boolean yields the active
// starter cards regardless of which formation the user picked.
const STARTER_SLOT_COLUMNS = [
  "gk_card_id",
  "def1_card_id", "def2_card_id", "def3_card_id", "def4_card_id",
  "mid1_card_id", "mid2_card_id", "mid3_card_id", "mid4_card_id",
  "fwd1_card_id", "fwd2_card_id", "fwd3_card_id",
  "captain_card_id",
] as const

// How early to notify. Matches kicking off within this many minutes trigger
// a push. Adjusted to ~75 min to buffer against hourly cron timing — if the
// cron runs at :00 and a match kicks at :50, we want it caught now not after
// it's already started.
const NOTIFY_WINDOW_MINUTES = 75

export async function GET(req: NextRequest) {
  // Defense-in-depth: even with a valid CRON_SECRET, cap invocation rate.
  // Stops a leaked secret from turning into an expensive DoS.
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  if (!authorize(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  // football-data.org scheduled matches within the notify window.
  const scheduled = await getMatches("SCHEDULED")
  const now = Date.now()
  const cutoff = now + NOTIFY_WINDOW_MINUTES * 60 * 1000
  const imminent = scheduled.filter((m) => {
    const start = new Date(m.utcDate).getTime()
    return start >= now && start <= cutoff
  })

  let fixturesProcessed = 0
  let notificationsSent = 0
  let skippedAlreadySent = 0

  for (const match of imminent) {
    fixturesProcessed++
    const matchId = String(match.id)
    const homeTla = match.homeTeam.tla
    const awayTla = match.awayTeam.tla

    // Which of our players are on either team?
    const participantPlayerIds = ALL_PLAYERS
      .filter((p) => p.nationalityCode === homeTla || p.nationalityCode === awayTla)
      .map((p) => p.id)

    if (participantPlayerIds.length === 0) continue

    // Find player_cards for those players.
    const { data: cards } = await db
      .from("player_cards")
      .select("id, player_id, owner_id")
      .in("player_id", participantPlayerIds)

    if (!cards || cards.length === 0) continue

    const cardIds = cards.map((c) => c.id)

    // Which squads (starter slots) reference those cards?
    //
    // We build an OR filter across the 9 starter columns. Bench cards
    // don't trigger notifications — they don't earn points.
    // Dynamic column list; Supabase's inferred type can't resolve it, so
    // we cast to any for the raw shape we actually work with below.
    const orFilter = STARTER_SLOT_COLUMNS.map((col) => `${col}.in.(${cardIds.join(",")})`).join(",")
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: squadsRaw, error: squadErr } = await (db.from("squads") as any)
      .select(`user_id, ${STARTER_SLOT_COLUMNS.join(", ")}`)
      .or(orFilter)
    const squads = squadsRaw as Array<Record<string, string | null>> | null

    if (squadErr) {
      logger.warn("upcoming-matches: squad query failed", { error: squadErr.message, matchId })
      continue
    }
    if (!squads || squads.length === 0) continue

    // Map card_id → player for nicer notification copy.
    const cardToPlayer = new Map<string, { playerId: string; player: typeof ALL_PLAYERS[number] }>()
    for (const c of cards) {
      const p = ALL_PLAYERS.find((pp) => pp.id === c.player_id)
      if (p) cardToPlayer.set(c.id as string, { playerId: c.player_id as string, player: p })
    }

    // Fire per-user notifications with dedup via data->>external_ref.
    const matchLabel = `${match.homeTeam.name} vs ${match.awayTeam.name}`
    const kickoffMs = new Date(match.utcDate).getTime()

    for (const sq of squads) {
      const userId = sq.user_id as unknown as string
      const externalRef = `fixture_${matchId}_${userId}`

      // Dedupe: have we already sent this user a notification for this match?
      const { count: existing } = await db
        .from("notifications")
        .select("*", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("type", "match_starting")
        .eq("data->>external_ref", externalRef)

      if ((existing ?? 0) > 0) {
        skippedAlreadySent++
        continue
      }

      // Which starters does this user have on the pitch?
      const userCardIdsInMatch = STARTER_SLOT_COLUMNS
        .map((col) => sq[col] ?? null)
        .filter((id): id is string => Boolean(id && cardToPlayer.has(id)))
      const playerNames = userCardIdsInMatch
        .map((id) => cardToPlayer.get(id)?.player.shortName)
        .filter((n): n is string => Boolean(n))
      const uniqueNames = [...new Set(playerNames)]
      if (uniqueNames.length === 0) continue

      const minutesUntil = Math.max(1, Math.round((kickoffMs - now) / 60000))
      const preview = uniqueNames.slice(0, 3).join(", ")
      const more = uniqueNames.length > 3 ? ` +${uniqueNames.length - 3} more` : ""

      await notifyUser(
        userId,
        "match_starting",
        `${matchLabel} — ${minutesUntil} min`,
        `Your players on the pitch: ${preview}${more}`,
        {
          external_ref: externalRef,
          matchId,
          kickoffAt: match.utcDate,
          homeTeam: match.homeTeam.name,
          awayTeam: match.awayTeam.name,
          playerNames: uniqueNames,
        },
      )
      notificationsSent++
    }
  }

  return NextResponse.json({
    success: true,
    scheduledWithinWindow: imminent.length,
    fixturesProcessed,
    notificationsSent,
    skippedAlreadySent,
  })
}
