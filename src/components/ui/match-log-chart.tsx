"use client"

// MatchLogChart — Sorare-style horizontal-bar match log.
//
// Extracted from composite-card-modal.tsx slide 4 (per design spec
// round 1 implementation note 3). Used by:
//   - Composite card modal (Match Log slide)
//   - Team page Logs section (per-comp / per-card points-per-round)
//   - Analyze drilldown (per-player breakdown)
//   - Settlement detail modal (post-WC)
//
// Each row renders one fixture (or one round): label · opponent ·
// horizontal bar with width ∝ points · MOTM/goals/assists/cards
// inline along the bar's leading edge · points overlay at the right
// end. Bar tint is rank-aware so high-scoring rows read more
// saturated; below-zero rows tint state-danger.

import { Star } from "lucide-react"
import { GiSoccerBall, GiRunningShoe } from "react-icons/gi"
import { type PlayerRank } from "@/types"
import { cn } from "@/lib/utils"

export interface MatchLogChartEvent {
  matchId: string
  /** Display label for the row's left side (e.g. "MD1", "R32"). */
  label: string
  /** Opponent TLA shown as "vs ARG" — null if unknown. */
  opponentTla: string | null
  /** Total points earned in this fixture. Negative values render
   *  as state-danger tinted bars. */
  totalPoints: number
  /** Optional inline events surfaced on the bar's leading edge. */
  goals: number
  assists: number
  manOfTheMatch: boolean
  yellowCards: number
  redCards: number
  /** Opta-style 0-10 rating used to highlight standout fixtures. */
  rating?: number
}

interface MatchLogChartProps {
  events: MatchLogChartEvent[]
  /** Rank used to tint the bar fill. Defaults to brand color. */
  rank?: PlayerRank
  /** Optional empty-state copy when events.length === 0. */
  emptyTitle?: string
  emptySubtitle?: string
  /** Loading state — shows the empty container with a "Loading…" hint. */
  loading?: boolean
}

function rankVarName(rank: PlayerRank | undefined): string {
  if (!rank) return "--brand"
  return ({
    "world-class": "--rank-worldclass",
    "elite": "--rank-elite",
    "first-team": "--rank-firstteam",
    "squad-player": "--rank-squad",
  } as const)[rank]
}

function rankTextClass(rank: PlayerRank | undefined): string {
  if (!rank) return "text-primary"
  return ({
    "world-class": "text-rank-worldclass",
    "elite": "text-rank-elite",
    "first-team": "text-rank-firstteam",
    "squad-player": "text-rank-squad",
  } as const)[rank]
}

function formatPoints(n: number): string {
  const rounded = Math.round(n * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

export function MatchLogChart({
  events, rank, emptyTitle, emptySubtitle, loading,
}: MatchLogChartProps) {
  const rankVar = rankVarName(rank)
  const textClass = rankTextClass(rank)

  if (events.length === 0) {
    return (
      <div className="bg-background border border-card-border px-4 py-8 text-center rounded-md">
        <p className="text-muted text-sm">
          {loading ? "Loading match log…" : emptyTitle ?? "No matches played yet."}
        </p>
        {emptySubtitle && (
          <p className="mono text-[9px] text-muted/70 tracking-widest uppercase mt-2">
            {emptySubtitle}
          </p>
        )}
      </div>
    )
  }

  // Bar-width anchor — top performer fills the bar. Floor at 1 so a
  // single 0-pt row doesn't divide-by-zero.
  const maxPts = Math.max(1, ...events.map((e) => Math.abs(e.totalPoints)))

  return (
    <div className="bg-background border border-card-border p-2 space-y-1 rounded-md">
      {events.map((e) => {
        const ratio = Math.abs(e.totalPoints) / maxPts
        const widthPct = Math.max(4, ratio * 100)
        const fill = e.totalPoints < 0 ? "#f43f5e" : `var(${rankVar})`
        const opacity = e.totalPoints < 0
          ? 0.85
          : Math.max(0.35, 0.4 + ratio * 0.6)
        const isHighlight = (e.rating ?? 0) >= 8
        return (
          <div
            key={e.matchId}
            className="flex items-center gap-2 px-1.5 py-1 rounded-sm"
            style={{
              background: "color-mix(in srgb, var(--surface-elevated) 60%, transparent)",
            }}
          >
            <div className="flex flex-col w-14 shrink-0">
              <span className="mono text-[10px] text-foreground/85 font-bold tracking-[0.06em]">
                {e.label}
              </span>
              <span className="mono uppercase text-[9px] text-muted/80 tracking-[0.08em] truncate">
                {e.opponentTla ? `vs ${e.opponentTla}` : "—"}
              </span>
            </div>
            <div className="flex-1 relative h-7 rounded-sm overflow-hidden bg-card/40">
              <div
                className="absolute inset-y-0 left-0 rounded-sm transition-all"
                style={{
                  width: `${widthPct}%`,
                  background: fill,
                  opacity,
                }}
              />
              <div className="absolute left-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1.5 leading-none">
                {e.manOfTheMatch && (
                  <span className="inline-flex text-amber-300" title="Man of the Match" aria-label="Man of the Match">
                    <Star className="w-3 h-3" fill="currentColor" strokeWidth={1.5} />
                  </span>
                )}
                {e.goals > 0 && (
                  <span className="relative inline-flex text-foreground" title={`${e.goals} goal${e.goals === 1 ? "" : "s"}`}>
                    <GiSoccerBall className="w-3.5 h-3.5" />
                    {e.goals > 1 && (
                      <span className="absolute -top-1.5 -right-1.5 mono text-[9px] font-bold leading-none text-foreground">
                        {e.goals}
                      </span>
                    )}
                  </span>
                )}
                {e.assists > 0 && (
                  <span className="relative inline-flex text-foreground" title={`${e.assists} assist${e.assists === 1 ? "" : "s"}`}>
                    <GiRunningShoe className="w-3.5 h-3.5" />
                    {e.assists > 1 && (
                      <span className="absolute -top-1.5 -right-1.5 mono text-[9px] font-bold leading-none text-foreground">
                        {e.assists}
                      </span>
                    )}
                  </span>
                )}
                {e.yellowCards > 0 && (
                  <span className="block w-[3px] h-3 bg-yellow-400 rounded-[1px]" title="Yellow card" aria-label="Yellow card" />
                )}
                {e.redCards > 0 && (
                  <span className="block w-[3px] h-3 bg-red-500 rounded-[1px]" title="Red card" aria-label="Red card" />
                )}
              </div>
              <span
                className={cn(
                  "absolute right-2 top-1/2 -translate-y-1/2 serif tab text-[13px] font-bold",
                  isHighlight ? textClass : "text-foreground",
                )}
                title={`${e.goals}G · ${e.assists}A${e.rating ? ` · rating ${e.rating.toFixed(1)}` : ""}`}
              >
                {formatPoints(e.totalPoints)}
              </span>
            </div>
          </div>
        )
      })}
    </div>
  )
}
