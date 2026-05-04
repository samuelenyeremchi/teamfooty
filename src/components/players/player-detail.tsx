"use client"

// Dedicated per-player page. Routed from the composite-card-modal's
// "See more" CTA. Pulls the curated content the modal couldn't fit:
//   - full card visual + sub-position pitch
//   - bio + nationality / club
//   - every comp's key stats (per-comp scoring sums)
//   - per-fixture match log rendered as a bar graph (the content
//     the dropped log slide used to show)
//
// Layout: full-screen, no app navbar (lives outside the (app) group).
// Back chevron at the top-left dismisses to the previous page.

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { ChevronLeft } from "lucide-react"
import type { Player } from "@/types"
import { RANK_COLORS, RANK_LABELS } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { type PlayerBrowseStats, EMPTY_BROWSE_STATS } from "@/lib/player-browse-stats"
import { getKeyStats, type StatCell } from "@/components/marketplace/relevant-stats"
import { ACTIVE_COMPETITIONS, compAccent } from "@/lib/competitions-meta"
import { cn } from "@/lib/utils"

interface MatchLogRow {
  matchId: string
  matchday: number
  opponentTla: string | null
  opponentName: string | null
  goals: number
  assists: number
  minutesPlayed: number
  cleanSheet: boolean
  yellowCards: number
  redCards: number
  totalPoints: number
}

function matchdayLabel(md: number): string {
  switch (md) {
    case 4: return "R32"
    case 5: return "R16"
    case 6: return "QF"
    case 7: return "SF"
    case 8: return "F"
    default: return `MD${md}`
  }
}

export function PlayerDetail({ player }: { player: Player }) {
  const router = useRouter()
  const rank = RANK_COLORS[player.rank]

  const [stats, setStats] = useState<PlayerBrowseStats>(EMPTY_BROWSE_STATS)
  const [matchLog, setMatchLog] = useState<MatchLogRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([
      fetch(`/api/player-stats?ids=${player.id}&period=all`).then((r) => r.json()).catch(() => null),
      fetch(`/api/match-log?playerId=${player.id}`).then((r) => r.json()).catch(() => null),
    ]).then(([statsData, logData]) => {
      if (cancelled) return
      const s = statsData?.stats?.[player.id] as PlayerBrowseStats | undefined
      if (s) setStats(s)
      const events = (logData?.events ?? []) as MatchLogRow[]
      setMatchLog(events)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [player.id])

  // Per-comp stats — for now every comp shows the same `stats` object
  // (we don't yet break out per-competition aggregations). Once the
  // user-comp-scores API is wired into this view we'll show per-comp
  // points + rank under each comp's section.
  const keyStats = useMemo<StatCell[]>(() =>
    getKeyStats(player.position, player.subPosition, stats),
    [player.position, player.subPosition, stats],
  )

  return (
    <div className="min-h-screen bg-background">
      {/* Top bar — back chevron + minimal label. */}
      <header className="sticky top-0 z-20 bg-background/90 backdrop-blur border-b border-border-subtle">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="Back"
            className="-ml-2 p-2 rounded-md text-muted hover:text-foreground hover:bg-foreground/5 transition-colors"
          >
            <ChevronLeft className="w-5 h-5" strokeWidth={2} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="mono uppercase text-[10px] text-muted tracking-[0.18em]">Player</p>
            <p className="text-foreground font-semibold text-sm truncate">{player.name}</p>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-8">
        {/* Card + identity */}
        <section className="flex flex-col items-center text-center">
          <PlayerCardComponent player={player} size="lg" />
          <div className="mt-5">
            <h1 className="text-2xl md:text-3xl font-bold text-foreground">{player.name}</h1>
            <p className="text-muted text-sm md:text-base mt-1">
              {player.subPosition ?? player.position} · {player.nationality}
              {player.club && <> · {player.club}</>}
            </p>
            <p className={cn("mono uppercase text-[10px] tracking-[0.18em] mt-2", rank.text)}>
              {RANK_LABELS[player.rank]} · Rating {player.rating}
            </p>
          </div>
        </section>

        {/* Key stats — 3 position-relevant + tournament totals */}
        <section>
          <p className="mono uppercase text-[10px] text-muted tracking-[0.18em] mb-3">
            Key stats · season
          </p>
          <div className="grid grid-cols-3 gap-3 bg-card border border-card-border rounded-md p-4">
            {keyStats.map((cell, i) => (
              <DetailStatCell key={`${cell.label}-${i}`} cell={cell} />
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <div className="bg-card border border-card-border rounded-md p-4">
              <p className="mono uppercase text-[9px] text-muted tracking-[0.14em]">Total Points</p>
              <p className={cn("serif tab text-3xl leading-none mt-1.5", rank.text)}>
                {stats.points != null ? stats.points.toFixed(1) : "0"}
              </p>
            </div>
            <div className="bg-card border border-card-border rounded-md p-4">
              <p className="mono uppercase text-[9px] text-muted tracking-[0.14em]">Last Round</p>
              <p className={cn("serif tab text-3xl leading-none mt-1.5", rank.text)}>
                {matchLog[0]?.totalPoints != null ? matchLog[0].totalPoints.toFixed(1) : "—"}
              </p>
            </div>
          </div>
        </section>

        {/* Per-comp section — placeholder per-comp panels lit in each
            comp's accent. Each panel currently shows the same season-
            wide stats; future iteration breaks them out per comp. */}
        <section>
          <p className="mono uppercase text-[10px] text-muted tracking-[0.18em] mb-3">
            Across competitions
          </p>
          <div className="space-y-3">
            {ACTIVE_COMPETITIONS.map((comp) => {
              const accent = compAccent(comp.id)
              return (
                <Link
                  key={comp.id}
                  href={`/leaderboard?compId=${comp.id}`}
                  className="block relative bg-card border border-card-border rounded-md p-4 hover:bg-foreground/5 transition-colors overflow-hidden"
                >
                  <div
                    aria-hidden
                    className="absolute left-0 top-0 bottom-0"
                    style={{ width: 3, background: accent }}
                  />
                  <div className="pl-3">
                    <p className="mono uppercase text-[10px] tracking-[0.14em]" style={{ color: accent }}>
                      {comp.name}
                    </p>
                    <p className="text-muted text-xs mt-0.5">{comp.subtitle}</p>
                  </div>
                </Link>
              )
            })}
          </div>
        </section>

        {/* Match log — bar graph per fixture. Tallest bar = highest
            scoring round; bar height ranks intra-player. Each bar is
            colour-keyed by rank so the player's identity carries
            through the visualisation. */}
        <section>
          <p className="mono uppercase text-[10px] text-muted tracking-[0.18em] mb-3">
            Match log
          </p>
          {loading ? (
            <p className="text-muted text-sm py-8 text-center">Loading…</p>
          ) : matchLog.length === 0 ? (
            <p className="text-muted text-sm py-8 text-center bg-card border border-card-border rounded-md">
              No matches played yet — log lights up after Matchday 1.
            </p>
          ) : (
            <MatchLogBars events={matchLog} rank={player.rank} />
          )}
        </section>
      </main>
    </div>
  )
}

function DetailStatCell({ cell }: { cell: StatCell }) {
  const value = cell.value ?? 0
  const display = cell.decimals != null
    ? value.toFixed(cell.decimals)
    : value.toLocaleString()
  return (
    <div className="min-w-0 text-center">
      <p className="serif tab text-2xl md:text-3xl text-foreground leading-none">
        {display}
        {cell.suffix && <span className="text-[12px] text-muted ml-0.5">{cell.suffix}</span>}
      </p>
      <p className="mono uppercase text-[9px] text-muted tracking-[0.1em] mt-1.5 truncate">
        {cell.label}
      </p>
    </div>
  )
}

function MatchLogBars({ events, rank }: { events: MatchLogRow[]; rank: Player["rank"] }) {
  const rankColor = RANK_COLORS[rank]
  // Display newest-first (matchday descending) so the rightmost bar
  // is the most recent fixture and the eye reads chronologically
  // left → right.
  const sorted = [...events].sort((a, b) => a.matchday - b.matchday)
  const maxAbsPoints = Math.max(1, ...sorted.map((e) => Math.abs(e.totalPoints)))

  return (
    <div className="bg-card border border-card-border rounded-md p-4">
      <div className="flex items-end gap-2 h-40">
        {sorted.map((e) => {
          const pct = (Math.abs(e.totalPoints) / maxAbsPoints) * 100
          const isNegative = e.totalPoints < 0
          return (
            <div key={e.matchId} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
              <p className={cn("serif tab text-xs leading-none", isNegative ? "text-state-danger" : rankColor.text)}>
                {e.totalPoints > 0 ? "+" : ""}{e.totalPoints.toFixed(1)}
              </p>
              <div className="relative w-full flex-1 flex items-end">
                <div
                  className={cn("w-full rounded-sm")}
                  style={{
                    height: `${pct}%`,
                    background: isNegative
                      ? "color-mix(in srgb, var(--state-danger) 70%, transparent)"
                      : `color-mix(in srgb, var(--rank-${rank.replace(/-/g, "")}) 65%, transparent)`,
                    minHeight: 2,
                  }}
                />
              </div>
              <p className="mono uppercase text-[9px] text-muted tracking-[0.06em] truncate w-full text-center">
                {matchdayLabel(e.matchday)}
              </p>
              {e.opponentTla && (
                <p className="mono uppercase text-[8px] text-muted/60 tracking-[0.06em] truncate w-full text-center">
                  vs {e.opponentTla}
                </p>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
