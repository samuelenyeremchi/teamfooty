import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { logger } from "@/lib/logger"

// GET /api/news?userId=<id?>
//
// Hot-news feed for the dashboard's HotNewsCarousel. Returns a small
// set of headline-worthy events from match_scores in the recent
// window. Player-driven items intentionally DO NOT pre-compose the
// full headline — the client knows whether the viewer owns the
// player's card and prepends "Your " accordingly. Same item shape
// drives both ownership branches.
//
// Categories:
//   - hat-trick:     goals >= 3 in a single fixture
//   - motm:          man_of_the_match = true
//   - personal-best: top best_round_points on cards the user OWNS
//   - seasonal:      pre-tournament fallback so the bar's never silent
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
  type: "hat-trick" | "motm" | "personal-best" | "seasonal"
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
}

const RECENT_WINDOW_HOURS = 72

export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ items: [] })

  const userId = req.nextUrl.searchParams.get("userId")

  try {
    const since = new Date(Date.now() - RECENT_WINDOW_HOURS * 60 * 60 * 1000).toISOString()
    const { data: scores } = await db
      .from("match_scores")
      .select("player_id, match_id, matchday, goals, total_points, man_of_the_match, opponent_tla, opponent_name, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(60)

    const rows = scores ?? []
    const items: NewsItem[] = []
    const seenPlayers = new Set<string>()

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

    if (items.length === 0) {
      items.push(...seasonalPlaceholders())
    }

    items.sort((a, b) => a.weight - b.weight)
    return NextResponse.json({ items: items.slice(0, 8) })
  } catch (err) {
    logger.error("news GET error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ items: seasonalPlaceholders() })
  }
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
  return [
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
}
