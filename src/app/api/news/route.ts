import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { logger } from "@/lib/logger"

// GET /api/news?userId=<id?>
//
// Hot-news feed for the dashboard's HotNewsCarousel. Pulls a small set
// of headline-worthy events from match_scores over the recent window:
//
//   - Hat-trick:  goals >= 3 in a single fixture
//   - MOTM:       man_of_the_match = true
//   - Personal:   if userId is provided + the player matches a card
//                 the user owns, headline becomes a personal nudge
//                 ("YOUR Mbappé scored a hat-trick vs ESP")
//
// Pre-tournament (no match_scores yet) we return seasonal placeholder
// copy so the carousel is never silent — daily-pull users hate the
// "no content" state more than they enjoy any specific story.
//
// Public read-only — no sensitive data; same scope as /api/match-log.
//
// All actions deep-link to /marketplace?q=PlayerName so the read →
// act → buy / follow loop closes inside the app.

interface NewsItem {
  id: string
  type: "hat-trick" | "motm" | "personal-best" | "seasonal"
  /** Headline first; UI may truncate. */
  headline: string
  /** One-line context (opponent, matchday, point gain, etc). */
  context: string
  /** Player chip — name + position + nation if a player drives the
   *  story. Null for purely seasonal items. */
  player: {
    id: string
    shortName: string
    nationality: string
    nationalityCode: string
    position: string
    rank: string
  } | null
  action: {
    label: string
    href: string
  }
  /** Sort order (lower = earlier in carousel rotation). */
  weight: number
}

const RECENT_WINDOW_HOURS = 72

export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ items: [] })

  const userId = req.nextUrl.searchParams.get("userId")

  try {
    // Recent match_scores — last 72h. Pre-tournament this is empty
    // and we fall through to seasonal placeholders.
    const since = new Date(Date.now() - RECENT_WINDOW_HOURS * 60 * 60 * 1000).toISOString()
    const { data: scores } = await db
      .from("match_scores")
      .select("player_id, match_id, matchday, goals, assists, total_points, man_of_the_match, opponent_tla, opponent_name, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(60)

    const rows = scores ?? []
    const items: NewsItem[] = []
    const seenPlayers = new Set<string>()

    // Personal headlines — best-round on owned cards, if userId given.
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
          headline: `Your ${player.shortName} hit a season-best`,
          context: c.best_round_opponent
            ? `+${Number(c.best_round_points).toFixed(1)} pts vs ${c.best_round_opponent}`
            : `+${Number(c.best_round_points).toFixed(1)} pts in their best round so far`,
          player: shapePlayer(player),
          action: { label: "Open team", href: "/team" },
          weight: 0,
        })
      }
    }

    // Hat-tricks — newest first, dedup per player so two fixtures by
    // the same scorer don't dominate the carousel.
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
        headline: `${player.shortName} scored a hat-trick`,
        context: r.opponent_tla
          ? `${goals} goals vs ${r.opponent_tla} · matchday ${r.matchday}`
          : `${goals} goals · matchday ${r.matchday}`,
        player: shapePlayer(player),
        action: { label: "Buy on market", href: `/marketplace?q=${encodeURIComponent(player.shortName)}` },
        weight: 10,
      })
    }

    // MOTM — newest first, capped so MOTMs don't crowd hat-tricks.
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
        headline: `${player.shortName} won Man of the Match`,
        context: r.opponent_tla
          ? `vs ${r.opponent_tla} · matchday ${r.matchday}`
          : `matchday ${r.matchday}`,
        player: shapePlayer(player),
        action: { label: "Buy on market", href: `/marketplace?q=${encodeURIComponent(player.shortName)}` },
        weight: 20,
      })
    }

    // Pre-tournament fallback — seasonal copy keeps the carousel
    // populated when no real news has landed yet. Three slides on
    // rotation so the bar feels alive on day one.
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

function shapePlayer(p: {
  id: string; shortName: string; nationality: string;
  nationalityCode: string; position: string; rank: string
}) {
  return {
    id: p.id,
    shortName: p.shortName,
    nationality: p.nationality,
    nationalityCode: p.nationalityCode,
    position: p.position,
    rank: p.rank,
  }
}

// Seasonal placeholders — fed when no match data exists yet (pre-WC
// or fresh DB). Editorial copy pinned to dates / mechanics so the
// carousel feels intentional rather than empty. Each links somewhere
// useful (rules / leaderboard / marketplace) so the click is never
// dead.
function seasonalPlaceholders(): NewsItem[] {
  return [
    {
      id: "seasonal-kickoff",
      type: "seasonal",
      headline: "World Cup 2026 kicks off June 11",
      context: "Squad lock comes earlier — pick your 8 starters and a captain before opening fixtures.",
      player: null,
      action: { label: "Build your squad", href: "/team" },
      weight: 30,
    },
    {
      id: "seasonal-rewards",
      type: "seasonal",
      headline: "Top 10% earn an Elite Bundle",
      context: "Season Zero rewards are exclusive packs + guaranteed Elite cards — no cash this season.",
      player: null,
      action: { label: "Read the rules", href: "/rules" },
      weight: 31,
    },
    {
      id: "seasonal-marketplace",
      type: "seasonal",
      headline: "Spot players nobody else has",
      context: "Barter is free — trade card-for-card to fill positions or chase a hidden-gem call-up.",
      player: null,
      action: { label: "Open marketplace", href: "/marketplace" },
      weight: 32,
    },
  ]
}
