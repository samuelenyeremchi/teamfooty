import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { logger } from "@/lib/logger"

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
//   - (MOTM dropped — FIFA-awarded MOTM not sourceable from
//     API-Football paid tier; scoring side also dropped the bonus.)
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
  type: "hat-trick" | "personal-best" | "injury" | "suspension" | "seasonal"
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

  try {
    const since = new Date(Date.now() - RECENT_WINDOW_HOURS * 60 * 60 * 1000).toISOString()
    const [scoresRes, statusRes] = await Promise.all([
      db
        .from("match_scores")
        .select("player_id, match_id, matchday, goals, total_points, opponent_tla, opponent_name, created_at")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(60),
      db
        .from("player_status")
        .select("player_id, status, reason, returns_at, matches_out, updated_at")
        .neq("status", "available")
        .order("updated_at", { ascending: false })
        .limit(40),
    ])

    const rows = scoresRes.data ?? []
    const statusRows = (statusRes.data ?? []) as PlayerStatusRow[]
    const items: NewsItem[] = []
    const seenPlayers = new Set<string>()

    // Injuries + suspensions land first. These outweigh
    // performance items for the news strip — fitness news drives
    // squad decisions before kickoff. Hat-tricks are post-match
    // consumption. (MOTM dropped — unsourceable from the feed.)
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
    if (userId) {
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

    // (MOTM news items dropped — FIFA-awarded MOTM isn't sourceable
    // from API-Football paid tier, and the dropped scoring side meant
    // these items had no game-design weight either.)

    // Pull the active practice run's start time so the seasonal
    // strip can render a "WC '26 PRACTICE starts in Xd Yh" tile
    // until kickoff. Once practice MD1 starts, this tile drops.
    const practiceStartsAt = await fetchPracticeStartsAt(db)

    if (items.length === 0) {
      items.push(...seasonalPlaceholders(practiceStartsAt))
    } else if (practiceStartsAt && practiceStartsAt.getTime() > Date.now()) {
      // Even with real news, surface the practice countdown — it's
      // the pre-tourney CTA. Push at the same weight as kickoff to
      // ride near the top of the rail.
      items.push(...practiceCountdownItems(practiceStartsAt))
    }

    items.sort((a, b) => a.weight - b.weight)
    return NextResponse.json({ items: items.slice(0, cap) })
  } catch (err) {
    logger.error("news GET error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ items: seasonalPlaceholders(null) })
  }
}

async function fetchPracticeStartsAt(
  db: NonNullable<ReturnType<typeof getServiceClient>>,
): Promise<Date | null> {
  const { data } = await db
    .from("practice_runs")
    .select("started_at")
    .eq("is_active", true)
    .maybeSingle()
  if (!data?.started_at) return null
  return new Date(data.started_at as string)
}

/** "WC '26 PRACTICE starts in Xd Yh" tile. Returns empty array when
 *  the start is in the past — once MD1 kicks off, the tile is
 *  redundant (real match news will dominate the strip). */
function practiceCountdownItems(practiceStartsAt: Date): NewsItem[] {
  const msUntil = practiceStartsAt.getTime() - Date.now()
  if (msUntil <= 0) return []
  const days = Math.floor(msUntil / 86_400_000)
  const hours = Math.floor((msUntil % 86_400_000) / 3_600_000)
  const detail = days > 0 ? `${days}d ${hours}h` : `${hours}h`
  return [{
    id: "seasonal-practice-countdown",
    type: "seasonal",
    player: null,
    verb: "",
    context: "",
    seasonalHeadline: `WC '26 PRACTICE starts in ${detail} — claim your pack + lock your squad`,
    seasonalHref: "/pack",
    weight: 28,
  }]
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

function seasonalPlaceholders(practiceStartsAt: Date | null): NewsItem[] {
  const items: NewsItem[] = []
  if (practiceStartsAt) items.push(...practiceCountdownItems(practiceStartsAt))
  const trailing: NewsItem[] = [
    {
      id: "seasonal-kickoff",
      type: "seasonal",
      player: null,
      verb: "",
      context: "",
      seasonalHeadline: "World Cup 2026 kicks off June 11 — squad lock comes earlier",
      seasonalHref: "/team",
      weight: 30,
    },
    {
      id: "seasonal-rewards",
      type: "seasonal",
      player: null,
      verb: "",
      context: "",
      seasonalHeadline: "Top 10% earn an Elite Bundle this Season Zero",
      seasonalHref: "/rules",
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
  ]
  items.push(...trailing)
  return items
}
