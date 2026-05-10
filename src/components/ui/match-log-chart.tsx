"use client"

// MatchLogChart — vertical-bar match log.
//
// Used by:
//   - Team page Logs section (per-round points)
//   - Team page Analyze drilldown (per-fixture player breakdown)
//   - Composite-card-modal Match Log slide
//   - Settlement detail modal (post-WC)
//
// One bar per row, scrolling horizontally when there are too many to
// fit the container width. Layout per bar (top → bottom):
//   1. Total-points label (e.g. "+15.5") in serif, capped above the
//      tallest bar so the text never sits on top of the fill.
//   2. The bar itself — height proportional to |totalPoints| /
//      max(|totalPoints|). Negatives flip below an implicit zero
//      baseline and tint state-danger.
//   3. Matchday label ("MD1", "QF") and opponent ("vs ENG") below.
//
// Bars accept an onTap callback so callers can open per-row popups
// (per-match peek for AnalyzeSection, per-round player breakdown for
// LogsSection). Callers reverse-look-up the originating row by
// matchId — the chart event itself only carries display fields.

import { type PlayerRank } from "@/types"
import { cn } from "@/lib/utils"

export interface MatchLogChartEvent {
  matchId: string
  /** Display label for the row's bottom line (e.g. "MD1", "R32"). */
  label: string
  /** Opponent TLA shown as "vs ARG" — null if unknown. */
  opponentTla: string | null
  /** Total points earned in this fixture. Negative values flip below
   *  the zero baseline and tint state-danger. */
  totalPoints: number
  /** Opta-style 0-10 rating. When >= 8 the points label tints with
   *  the rank color so standout fixtures pop in a long log. */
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
  /** When provided, each bar becomes a button. Caller is expected to
   *  render its own popup in response. */
  onTap?: (event: MatchLogChartEvent) => void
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
  events, rank, emptyTitle, emptySubtitle, loading, onTap,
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

  // Bar-height anchor — top performer fills the column. Floor at 1 so
  // a single 0-pt row doesn't divide-by-zero. Uses absolute value so
  // negative-pt rows still get a proportional bar (just flipped).
  const maxAbs = Math.max(1, ...events.map((e) => Math.abs(e.totalPoints)))
  const hasNeg = events.some((e) => e.totalPoints < 0)

  return (
    <div className="bg-background border border-card-border rounded-md p-3">
      {/* Horizontal scroll container — bars keep a fixed width so a
          long tournament (8 rounds + extra) overflows gracefully on
          small screens. The negative branch reserves height beneath
          the zero line so red bars don't crash into the labels. */}
      <div className="overflow-x-auto -mx-3 px-3 pb-1">
        <div className={cn("flex gap-2 items-stretch min-w-max", hasNeg ? "h-56" : "h-48")}>
          {events.map((e) => {
            const pct = (Math.abs(e.totalPoints) / maxAbs) * 100
            const isNeg = e.totalPoints < 0
            const isHighlight = (e.rating ?? 0) >= 8
            const fill = isNeg
              ? "color-mix(in srgb, var(--state-danger) 75%, transparent)"
              : `color-mix(in srgb, var(${rankVar}) 65%, transparent)`
            const RowEl = onTap ? "button" : "div"
            // Screen-reader label for tappable bars — opponent goes
            // first because that's the primary identifier the user
            // is looking for in the log; matchday is secondary
            // context. Visual rendering is unchanged.
            const barAriaLabel = onTap
              ? `${e.label}${e.opponentTla ? ` vs ${e.opponentTla}` : ""}, ${formatPoints(e.totalPoints)} points`
              : undefined

            return (
              <RowEl
                key={e.matchId}
                {...(onTap
                  ? { type: "button" as const, onClick: () => onTap(e), "aria-label": barAriaLabel }
                  : {})}
                className={cn(
                  "flex flex-col items-center gap-1 w-14 shrink-0",
                  onTap && "group cursor-pointer",
                )}
              >
                {/* Points label — sits above the bar so the number is
                    never overlapped by the fill. */}
                <p className={cn(
                  "serif tab text-xs leading-none transition-colors",
                  isNeg
                    ? "text-state-danger"
                    : isHighlight
                      ? cn(textClass, "group-hover:opacity-80")
                      : "text-foreground/85 group-hover:text-foreground",
                )}>
                  {e.totalPoints > 0 ? "+" : ""}{formatPoints(e.totalPoints)}
                </p>

                {/* Bar column — flex-1 so all rows share the same
                    available height; the inner fill expands from the
                    bottom (or top, when negative) to `pct%`. */}
                <div className="relative w-full flex-1 flex items-end">
                  {hasNeg && (
                    <div
                      aria-hidden
                      className="absolute left-0 right-0 top-1/2 border-t border-border-subtle/60"
                    />
                  )}
                  <div
                    className={cn(
                      "w-full rounded-sm transition-opacity",
                      onTap && "group-hover:opacity-80",
                      isNeg && "self-start",
                    )}
                    style={{
                      height: hasNeg ? `${pct / 2}%` : `${pct}%`,
                      background: fill,
                      minHeight: 2,
                    }}
                  />
                </div>

                {/* Matchday label */}
                <p className="mono uppercase text-[9px] text-muted tracking-[0.06em] truncate w-full text-center">
                  {e.label}
                </p>
                {e.opponentTla && (
                  <p className="mono uppercase text-[8px] text-muted/60 tracking-[0.06em] truncate w-full text-center">
                    vs {e.opponentTla}
                  </p>
                )}
              </RowEl>
            )
          })}
        </div>
      </div>
    </div>
  )
}
