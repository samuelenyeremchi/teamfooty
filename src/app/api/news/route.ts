import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { WORLD_CUP_START } from "@/lib/utils"
import { logger } from "@/lib/logger"

// GET /api/news?userId=<id?>&all=<1?>
//
// Hot-news feed for the dashboard's HotNewsCarousel + the fuller
// News tab on /fixtures.
//
// Mode switches on WORLD_CUP_START:
//
//   * PRE-WC (today through 2026-06-11 kickoff): informational
//     tiles only — countdown to kickoff, scoring/competition rules
//     explainers, tips & tricks. Synthetic practice-tournament match
//     events (hat-tricks, MOTM, synthetic injuries) DO NOT surface
//     here. Their place in the UX is the leaderboard / top-stats /
//     in-form rails, where users want to see practice scores; the
//     news strip is reserved for real-tournament news + meta.
//
//   * POST-WC (June 11 onward): real fixture events drive the
//     headlines — hat-tricks, personal-bests, injuries from the
//     live API-Football provider. Informational tiles fall back in
//     when there aren't enough live events to fill the strip.
//
// Categories:
//   - hat-trick:     goals >= 3 in a real-WC fixture
//   - personal-best: top best_round_points on cards the user OWNS
//   - injury:        player_status row from non-practice source
//   - suspension:    player_status row from non-practice source
//   - seasonal:      informational tiles — WC countdown, rules, tips
//                    (carousel + news-tab key off this type literal;
//                    the variable name is historical, contents are
//                    curated game-meta + countdown)
//
// `all=1` — return the full feed (used by /fixtures News tab); the
// default cap of 8 items keeps the home strip light.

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
  /** Player driving the story. Null for seasonal/info tiles. */
  player: NewsPlayer | null
  /** Verb phrase appended after the player name. Empty for seasonal. */
  verb: string
  /** One-line context (vs OPP · MD3, +12 pts, etc). Empty allowed. */
  context: string
  /** Seasonal tiles only — full headline + canned destination. */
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
  source: string
  updated_at: string
}

export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ items: [] })

  const userId = req.nextUrl.searchParams.get("userId")
  const wantAll = req.nextUrl.searchParams.get("all") === "1"
  const cap = wantAll ? 50 : 8

  const wcStarted = Date.now() >= WORLD_CUP_START.getTime()

  // Pre-WC: informational only. We deliberately skip the match_scores
  // + player_status reads — practice-tournament data lives in those
  // tables but doesn't belong on the news strip per design.
  if (!wcStarted) {
    return NextResponse.json({ items: informationalTiles().slice(0, cap) })
  }

  try {
    const since = new Date(Date.now() - RECENT_WINDOW_HOURS * 60 * 60 * 1000).toISOString()
    const [scoresRes, statusRes] = await Promise.all([
      db
        .from("match_scores")
        .select("player_id, match_id, matchday, goals, total_points, opponent_tla, opponent_name, created_at")
        .gte("created_at", since)
        // Exclude practice matches by id prefix — defense in depth in
        // case the date-gate above is bypassed by an admin re-run.
        .not("match_id", "like", "practice-%")
        .order("created_at", { ascending: false })
        .limit(60),
      db
        .from("player_status")
        .select("player_id, status, reason, returns_at, matches_out, source, updated_at")
        .neq("status", "available")
        // Exclude synthetic practice-cron injuries from real-WC news.
        .neq("source", "practice-cron")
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
    // consumption.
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

    // Backfill with info tiles so the strip is never empty + always
    // surfaces the rules/comp meta even during a live tournament.
    items.push(...informationalTiles())

    items.sort((a, b) => a.weight - b.weight)
    return NextResponse.json({ items: items.slice(0, cap) })
  } catch (err) {
    logger.error("news GET error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ items: informationalTiles().slice(0, cap) })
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
    case 8: return "3rd"
    case 9: return "Final"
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

// ============================================================
// Informational tiles
// ============================================================
//
// Curated set of "what TeamFooty is + how to play + when the WC
// kicks off" tiles. Pre-WC these ARE the news strip — they don't
// share the rail with practice-tournament event tiles. Post-WC
// they backfill behind live hat-tricks / injuries / personal-bests
// so the strip never goes silent in a quiet news window.
//
// Weights 20-30: each tile sorted by editorial priority (countdown
// first, then how-to-play essentials, then long-tail tips).

function informationalTiles(): NewsItem[] {
  return [
    { ...wcCountdownTile(), weight: 20 },
    {
      id: "info-one-squad",
      type: "seasonal",
      player: null, verb: "", context: "",
      seasonalHeadline: "One 8-card squad earns points across all 6 competitions — Vicente's, Cristiano's, Lionel's, Sergio's, Ngolo's, Thibaut's",
      seasonalHref: "/team",
      weight: 21,
    },
    {
      id: "info-rewards",
      type: "seasonal",
      player: null, verb: "", context: "",
      seasonalHeadline: "Top 10% in each comp earns an Elite card pack — Season Zero pays in cards, not cash",
      seasonalHref: "/rules",
      weight: 22,
    },
    {
      id: "info-captain",
      type: "seasonal",
      player: null, verb: "", context: "",
      seasonalHeadline: "Captain earns 1.5× points — pick the player you trust most each round",
      seasonalHref: "/team",
      weight: 23,
    },
    {
      id: "info-knockouts-weight",
      type: "seasonal",
      player: null, verb: "", context: "",
      seasonalHeadline: "Knockout rounds count 65% of your total — group stage 35%. Plan picks accordingly",
      seasonalHref: "/rules",
      weight: 24,
    },
    {
      id: "info-burn",
      type: "seasonal",
      player: null, verb: "", context: "",
      seasonalHeadline: "Group stage over? Burn cards from eliminated teams + craft survivor-team cards in the Forge",
      seasonalHref: "/profile?tab=forge",
      weight: 25,
    },
    {
      id: "info-barter",
      type: "seasonal",
      player: null, verb: "", context: "",
      seasonalHeadline: "Barter is free — trade card-for-card with no marketplace fee",
      seasonalHref: "/marketplace",
      weight: 26,
    },
    {
      id: "info-stat-comps",
      type: "seasonal",
      player: null, verb: "", context: "",
      seasonalHeadline: "Stat comps pick 3 starters + 2 bench — your Vicente's squad cards are the eligible pool",
      seasonalHref: "/rules",
      weight: 27,
    },
    {
      id: "info-lock-window",
      type: "seasonal",
      player: null, verb: "", context: "",
      seasonalHeadline: "Squad + picks lock 1 hour before each matchday's first kickoff — set them early",
      seasonalHref: "/team",
      weight: 28,
    },
  ]
}

/** Countdown tile to real WC '26 kickoff. Drops the countdown
 *  string once the tournament starts and flips to a "live" headline. */
function wcCountdownTile(): NewsItem {
  const ms = WORLD_CUP_START.getTime() - Date.now()
  if (ms <= 0) {
    return {
      id: "info-wc-live",
      type: "seasonal",
      player: null, verb: "", context: "",
      seasonalHeadline: "FIFA World Cup '26 is live — track fixtures + standings on the Fixtures tab",
      seasonalHref: "/fixtures",
      weight: 20,
    }
  }
  const days = Math.floor(ms / 86_400_000)
  const hours = Math.floor((ms % 86_400_000) / 3_600_000)
  const detail = days > 0 ? `${days}d ${hours}h` : `${hours}h`
  return {
    id: "info-wc-countdown",
    type: "seasonal",
    player: null, verb: "", context: "",
    seasonalHeadline: `FIFA World Cup '26 kicks off in ${detail} — claim your pack, build your squad`,
    seasonalHref: "/fixtures",
    weight: 20,
  }
}
