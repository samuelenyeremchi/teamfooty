import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { logger } from "@/lib/logger"
import { WORLD_CUP_START, getCountdown } from "@/lib/utils"

// GET /api/news?userId=<id?>&all=<1?>
//
// Hot-news feed for the dashboard's HotNewsCarousel + the fuller
// News tab on /fixtures. Returns headline-worthy events from
// match_scores + player_status in the recent window. Player-driven
// items intentionally DO NOT pre-compose the full headline — the
// client knows whether the viewer owns the player's card and
// prepends "Your " accordingly. Same item shape drives both
// ownership branches.
//
// Categories:
//   - hat-trick:     goals >= 3 in a single fixture
//   - motm:          man_of_the_match = true
//   - personal-best: top best_round_points on cards the user OWNS
//   - injury:        player_status row with status = 'out' (or 'doubtful')
//   - suspension:    player_status row with status = 'suspended'
//   - seasonal:      pre-tournament fallback so the bar's never silent
//
// `all=1` — return the full feed (used by /fixtures News tab); the
// default cap of 8 items keeps the home strip light. Both branches
// use the same shape so callers don't have to special-case.
//
// The carousel resolves the action target at render time:
//   - owned card → open composite modal on the user's card
//   - unowned    → /marketplace?q=PlayerName
//   - seasonal   → href baked into the item

interface NewsPlayer {
  id: string
  shortName: string
  nationality: string
  nationalityCode: string
  position: string
  rank: string
}

interface NewsItem {
  id: string
  type: "hat-trick" | "motm" | "personal-best" | "injury" | "suspension" | "seasonal"
  /** Player driving the story. Null for seasonal placeholders. */
  player: NewsPlayer | null
  /** Verb phrase appended after the player name. Empty for seasonal. */
  verb: string
  /** One-line context (vs OPP · MD3, +12 pts, etc). Empty allowed. */
  context: string
  /** Seasonal items only — full headline + canned destination. */
  seasonalHeadline?: string
  seasonalHref?: string
  /** Carousel sort order (lower = earlier). */
  weight: number
  /** ISO timestamp — drives News-tab ordering on the full feed. */
  publishedAt?: string
}

const RECENT_WINDOW_HOURS = 72

interface PlayerStatusRow {
  player_id: string
  status: "available" | "doubtful" | "out" | "suspended"
  reason: string | null
  returns_at: string | null
  matches_out: number | null
  updated_at: string
}

export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ items: [] })

  const userId = req.nextUrl.searchParams.get("userId")
  // `all=1` returns the full feed for the /fixtures News tab.
  // Default to the 8-item home-strip cap.
  const wantAll = req.nextUrl.searchParams.get("all") === "1"
  const cap = wantAll ? 50 : 8

  // Pre-WC vs post-WC behaviour:
  //   * Injuries + suspensions: ALWAYS surfaced. These are sourced from
  //     API-Football's /injuries feed (league=1, season=2026) via the
  //     player-status cron — real WC-relevant news, not practice. A
  //     "Mbappe ruled out of the World Cup" headline should hit the
  //     strip the moment api-football emits it, regardless of date.
  //   * Match-derived items (MOTM, hat-trick, personal-best): only
  //     post-kickoff. These read from match_scores which carries
  //     practice slot stats pre-WC; surfacing them would leak sim
  //     results into a strip the user wants kept WC-focused.
  //   * Seasonal placeholders: always pushed pre-WC (mixed with real
  //     injuries by weight ordering); post-WC only as a fallback when
  //     no real items materialised.
  const wcLive = Date.now() >= WORLD_CUP_START.getTime()

  try {
    const since = new Date(Date.now() - RECENT_WINDOW_HOURS * 60 * 60 * 1000).toISOString()

    // Match-stats fetch only fires post-kickoff. Pre-WC we want the
    // injury/suspension feed but nothing match-derived.
    const scoresPromise = wcLive
      ? db
          .from("match_scores")
          .select("player_id, match_id, matchday, goals, total_points, man_of_the_match, opponent_tla, opponent_name, created_at")
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(60)
      : null

    const statusPromise = db
      .from("player_status")
      .select("player_id, status, reason, returns_at, matches_out, updated_at")
      .neq("status", "available")
      .order("updated_at", { ascending: false })
      .limit(40)

    const [scoresRes, statusRes] = await Promise.all([scoresPromise, statusPromise])

    const rows = scoresRes?.data ?? []
    const statusRows = (statusRes.data ?? []) as PlayerStatusRow[]
    const items: NewsItem[] = []
    const seenPlayers = new Set<string>()

    // Injuries + suspensions land first. These outweigh
    // performance items for the news strip — fitness news drives
    // squad decisions before kickoff. Hat-tricks / MOTM are
    // post-match consumption.
    for (const r of statusRows) {
      const player = getPlayerById(r.player_id)
      if (!player) continue
      if (seenPlayers.has(r.player_id)) continue
      seenPlayers.add(r.player_id)

      if (r.status === "suspended") {
        const matches = r.matches_out
        const ctx = matches ? `out ${matches} match${matches === 1 ? "" : "es"}` : (r.reason ?? "suspended")
        items.push({
          id: `suspension-${r.player_id}-${r.updated_at}`,
          type: "suspension",
          player: shapePlayer(player),
          verb: "suspended",
          context: ctx,
          weight: 5,
          publishedAt: r.updated_at,
        })
      } else {
        // 'out' or 'doubtful' both render under 'injury' news; the
        // overlay component distinguishes severity via card chrome.
        const days = r.returns_at ? daysBetween(new Date(), new Date(r.returns_at)) : null
        const ctx = days != null
          ? `out ${days}d${r.reason ? ` · ${r.reason}` : ""}`
          : r.reason ?? (r.status === "doubtful" ? "doubtful" : "out")
        items.push({
          id: `injury-${r.player_id}-${r.updated_at}`,
          type: "injury",
          player: shapePlayer(player),
          verb: r.status === "doubtful" ? "is doubtful" : "ruled out",
          context: ctx,
          weight: r.status === "doubtful" ? 7 : 4,
          publishedAt: r.updated_at,
        })
      }
    }

    // Personal best — top-3 best_round_points on cards the viewer owns.
    // Gated on wcLive: pre-WC the best_round_points column is populated
    // by practice scoring, which we don't want bleeding into the strip.
    if (userId && wcLive) {
      const { data: ownedCards } = await db
        .from("player_cards")
        .select("player_id, best_round_points, best_round_opponent")
        .eq("owner_id", userId)
        .not("best_round_points", "is", null)
        .order("best_round_points", { ascending: false })
        .limit(3)

      for (const c of ownedCards ?? []) {
        if (!c.player_id || c.best_round_points == null) continue
        const player = getPlayerById(c.player_id)
        if (!player) continue
        if (seenPlayers.has(c.player_id)) continue
        seenPlayers.add(c.player_id)
        items.push({
          id: `personal-${c.player_id}`,
          type: "personal-best",
          player: shapePlayer(player),
          verb: "hit a season-best",
          context: c.best_round_opponent
            ? `+${Number(c.best_round_points).toFixed(1)} pts vs ${c.best_round_opponent}`
            : `+${Number(c.best_round_points).toFixed(1)} pts`,
          weight: 0,
        })
      }
    }

    // Hat-tricks — newest first, dedup per player.
    for (const r of rows) {
      const goals = Number(r.goals ?? 0)
      if (goals < 3) continue
      if (seenPlayers.has(r.player_id)) continue
      const player = getPlayerById(r.player_id)
      if (!player) continue
      seenPlayers.add(r.player_id)
      items.push({
        id: `hattrick-${r.match_id}-${r.player_id}`,
        type: "hat-trick",
        player: shapePlayer(player),
        verb: goals === 3 ? "scored a hat-trick" : `scored ${goals}`,
        context: r.opponent_tla
          ? `vs ${r.opponent_tla} · ${matchdayLabel(Number(r.matchday))}`
          : matchdayLabel(Number(r.matchday)),
        weight: 10,
      })
    }

    // MOTM — capped at 3.
    let motmCount = 0
    for (const r of rows) {
      if (!r.man_of_the_match) continue
      if (seenPlayers.has(r.player_id)) continue
      if (motmCount >= 3) break
      const player = getPlayerById(r.player_id)
      if (!player) continue
      seenPlayers.add(r.player_id)
      motmCount++
      items.push({
        id: `motm-${r.match_id}-${r.player_id}`,
        type: "motm",
        player: shapePlayer(player),
        verb: "won MOTM",
        context: r.opponent_tla
          ? `vs ${r.opponent_tla} · ${matchdayLabel(Number(r.matchday))}`
          : matchdayLabel(Number(r.matchday)),
        weight: 20,
      })
    }

    // Seasonal placeholders:
    //   * Pre-WC — always append. They mix in below real injuries
    //     (weight 4–7) thanks to their higher weight values (28–33),
    //     so injuries surface first and seasonal copy fills the rest
    //     of the cap. Keeps the strip alive even when api-football
    //     hasn't reported any active injuries yet.
    //   * Post-WC — fallback only, used when nothing real materialised
    //     (e.g. between matchdays).
    if (!wcLive || items.length === 0) {
      items.push(...seasonalPlaceholders())
    }

    items.sort((a, b) => a.weight - b.weight)
    return NextResponse.json({ items: items.slice(0, cap) })
  } catch (err) {
    logger.error("news GET error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ items: seasonalPlaceholders() })
  }
}

function daysBetween(from: Date, to: Date): number {
  const ms = to.getTime() - from.getTime()
  return Math.max(0, Math.ceil(ms / (24 * 60 * 60_000)))
}

function matchdayLabel(md: number): string {
  switch (md) {
    case 4: return "R32"
    case 5: return "R16"
    case 6: return "QF"
    case 7: return "SF"
    case 8: return "Final"
    default: return `MD${md}`
  }
}

function shapePlayer(p: {
  id: string; shortName: string; nationality: string;
  nationalityCode: string; position: string; rank: string
}): NewsPlayer {
  return {
    id: p.id,
    shortName: p.shortName,
    nationality: p.nationality,
    nationalityCode: p.nationalityCode,
    position: p.position,
    rank: p.rank,
  }
}

function seasonalPlaceholders(): NewsItem[] {
  // Build a dynamic countdown headline so the strip feels alive as
  // June 11 approaches. Once the WC starts this branch isn't reached.
  const cd = getCountdown(WORLD_CUP_START)
  let countdownHeadline = "World Cup 2026 kicks off June 11 — claim your squad now"
  if (cd.days > 1) countdownHeadline = `${cd.days} days until World Cup 2026 kicks off — lock your squad`
  else if (cd.days === 1) countdownHeadline = "1 day until kickoff — last call to lock your squad"
  else if (cd.hours > 0) countdownHeadline = `${cd.hours} hours to kickoff — squad lock imminent`

  return [
    {
      id: "seasonal-countdown",
      type: "seasonal",
      player: null,
      verb: "",
      context: "",
      seasonalHeadline: countdownHeadline,
      seasonalHref: "/team",
      weight: 28,
    },
    {
      id: "seasonal-six-comps",
      type: "seasonal",
      player: null,
      verb: "",
      context: "",
      seasonalHeadline: "One squad. Six competitions. Pick once — score across all.",
      seasonalHref: "/rules",
      weight: 29,
    },
    {
      id: "seasonal-rewards-tier",
      type: "seasonal",
      player: null,
      verb: "",
      context: "",
      seasonalHeadline: "Top 10 in every comp win exclusive packs + guaranteed Elite cards",
      seasonalHref: "/rules",
      weight: 30,
    },
    {
      id: "seasonal-kickoff",
      type: "seasonal",
      player: null,
      verb: "",
      context: "",
      seasonalHeadline: "WC '26 — 48 nations · 104 matches · 39 days of football",
      seasonalHref: "/fixtures",
      weight: 31,
    },
    {
      id: "seasonal-marketplace",
      type: "seasonal",
      player: null,
      verb: "",
      context: "",
      seasonalHeadline: "Barter is free — trade card-for-card with no fee",
      seasonalHref: "/marketplace",
      weight: 32,
    },
    {
      id: "seasonal-season-zero",
      type: "seasonal",
      player: null,
      verb: "",
      context: "",
      seasonalHeadline: "Season Zero pays in packs + Elite cards. Cash pool starts S26/27.",
      seasonalHref: "/rules",
      weight: 33,
    },
  ]
}
