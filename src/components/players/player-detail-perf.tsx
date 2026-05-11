"use client"

// Performance Log section for the player profile.
//
//   PerformanceLogBars — horizontally-scrolling bar chart of total
//                        points per fixture (rank-tinted; negatives
//                        in danger red below the zero line). Each bar
//                        is tappable.
//   MatchPeek          — popup that surfaces the position-relevant
//                        events for one fixture. The template is
//                        FIXED per position (a MID always sees Goals
//                        / Assists / Chances / Key Passes / Tackles
//                        rows, never Clean Sheet) and the counts
//                        render even when zero, so a quiet match
//                        reads "Goal · 0" rather than "no standout
//                        events". MOTM + card events overlay when
//                        present.

import { X as XIcon } from "lucide-react"
import type { PlayerRank, Position } from "@/types"
import { rankColor } from "@/components/ui/player-card"
import { cn } from "@/lib/utils"
import type { MatchLogEvent } from "@/types"

export function matchdayLabel(md: number): string {
  switch (md) {
    case 4: return "R32"
    case 5: return "R16"
    case 6: return "QF"
    case 7: return "SF"
    case 8: return "F"
    default: return `MD${md}`
  }
}

export function PerformanceLogBars({
  events, rank, onTap,
}: {
  events: MatchLogEvent[]
  rank: PlayerRank
  onTap: (e: MatchLogEvent) => void
}) {
  const sorted = [...events].sort((a, b) => a.matchday - b.matchday)
  // Bars scale to the absolute max — gives negative bars (own goal,
  // red, errors-leading-to-goal) visible space below the zero line.
  const maxAbs = Math.max(1, ...sorted.map((e) => Math.abs(e.totalPoints)))
  const colorVar = rankColor(rank)

  return (
    <div className="bg-card border border-card-border rounded-md p-4">
      <div className="overflow-x-auto -mx-4 px-4 pb-1">
        <div className="flex gap-2 items-stretch min-w-max h-44">
          {sorted.map((e) => {
            const pct = (Math.abs(e.totalPoints) / maxAbs) * 100
            const isNeg = e.totalPoints < 0
            return (
              <button
                key={e.matchId}
                type="button"
                onClick={() => onTap(e)}
                className="flex flex-col items-center gap-1.5 w-12 shrink-0 group"
              >
                <p className={cn(
                  "serif tab text-xs leading-none transition-colors",
                  isNeg ? "text-state-danger" : "text-foreground/85 group-hover:text-foreground",
                )}>
                  {e.totalPoints > 0 ? "+" : ""}{e.totalPoints.toFixed(1)}
                </p>
                <div className="relative w-full flex-1 flex items-end">
                  <div
                    className="w-full rounded-sm transition-opacity group-hover:opacity-80"
                    style={{
                      height: `${pct}%`,
                      background: isNeg
                        ? "color-mix(in srgb, var(--state-danger) 70%, transparent)"
                        : `color-mix(in srgb, ${colorVar} 65%, transparent)`,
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
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

interface PeekRow {
  label: string
  count?: number
  tone?: "good" | "bad"
}

// Position-relevant key-stat template. Each position has a FIXED set of
// rows that always render (counts included, even when zero) so a quiet
// match still reads as "Goal · 0 / Assist · 0 / Tackle · 1" rather
// than the previous "No standout events" placeholder.
//
// A MID never sees Clean Sheet; a FWD never sees Tackle. Cards (yellow/
// red), own goals, MOTM, and goals-conceded overlay on top when
// present — same across all positions.
function buildPeekRows(event: MatchLogEvent, position: Position): PeekRow[] {
  if (event.minutesPlayed === 0) {
    return [{ label: "Did not play", tone: "bad" }]
  }

  const rows: PeekRow[] = []
  switch (position) {
    case "GK":
      rows.push({ label: "Save",          count: event.saves,          tone: event.saves > 0 ? "good" : undefined })
      rows.push({ label: "Clean sheet",   count: event.cleanSheet ? 1 : 0, tone: event.cleanSheet ? "good" : undefined })
      rows.push({ label: "Goal conceded", count: event.goalsConceded,  tone: event.goalsConceded > 0 ? "bad" : undefined })
      rows.push({ label: "Goal",          count: event.goals,          tone: event.goals > 0 ? "good" : undefined })
      rows.push({ label: "Assist",        count: event.assists,        tone: event.assists > 0 ? "good" : undefined })
      break
    case "DEF":
      rows.push({ label: "Tackle",        count: event.tacklesWon,     tone: event.tacklesWon > 0 ? "good" : undefined })
      rows.push({ label: "Interception",  count: event.interceptions,  tone: event.interceptions > 0 ? "good" : undefined })
      rows.push({ label: "Clearance",     count: event.clearances,     tone: event.clearances > 0 ? "good" : undefined })
      rows.push({ label: "Clean sheet",   count: event.cleanSheet ? 1 : 0, tone: event.cleanSheet ? "good" : undefined })
      rows.push({ label: "Goal",          count: event.goals,          tone: event.goals > 0 ? "good" : undefined })
      rows.push({ label: "Assist",        count: event.assists,        tone: event.assists > 0 ? "good" : undefined })
      break
    case "MID":
      rows.push({ label: "Goal",          count: event.goals,          tone: event.goals > 0 ? "good" : undefined })
      rows.push({ label: "Assist",        count: event.assists,        tone: event.assists > 0 ? "good" : undefined })
      rows.push({ label: "Chance created", count: event.chancesCreated, tone: event.chancesCreated > 0 ? "good" : undefined })
      rows.push({ label: "Key pass",      count: event.keyPasses,      tone: event.keyPasses > 0 ? "good" : undefined })
      rows.push({ label: "Tackle",        count: event.tacklesWon,     tone: event.tacklesWon > 0 ? "good" : undefined })
      break
    case "FWD":
      rows.push({ label: "Goal",          count: event.goals,          tone: event.goals > 0 ? "good" : undefined })
      rows.push({ label: "Assist",        count: event.assists,        tone: event.assists > 0 ? "good" : undefined })
      rows.push({ label: "Chance created", count: event.chancesCreated, tone: event.chancesCreated > 0 ? "good" : undefined })
      rows.push({ label: "Key pass",      count: event.keyPasses,      tone: event.keyPasses > 0 ? "good" : undefined })
      break
  }

  // Overlays — always render when present, on top of the position
  // template. Tone shifts so the disciplinary / negative events read
  // visually distinct from the key stats. (Own goals + shots-on-
  // target aren't on MatchLogEvent today; light them up once the
  // upstream feed adds them.)
  if (event.manOfTheMatch)             rows.push({ label: "Man of the Match", tone: "good" })
  if (event.yellowCards > 0)           rows.push({ label: "Yellow card",   count: event.yellowCards, tone: "bad" })
  if (event.redCards > 0)              rows.push({ label: "Red card",      count: event.redCards,    tone: "bad" })
  return rows
}

export function MatchPeek({
  event, position, onClose,
}: {
  event: MatchLogEvent
  position: Position
  onClose: () => void
}) {
  const rows = buildPeekRows(event, position)

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-card border border-card-border rounded-md max-w-sm w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-card-border flex items-center justify-between">
          <div>
            <p className="mono uppercase text-[10px] text-muted tracking-[0.14em]">
              {matchdayLabel(event.matchday)}
              {event.opponentTla && ` · vs ${event.opponentTla}`}
            </p>
            <p className="font-display text-lg text-foreground mt-0.5">
              {event.totalPoints > 0 ? "+" : ""}{event.totalPoints.toFixed(1)} pts
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-muted hover:text-foreground transition-colors p-1 -mr-1"
          >
            <XIcon className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>
        <div className="px-4 py-3">
          <ul className="space-y-2">
            {rows.map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-3">
                <span className={cn(
                  "text-sm",
                  r.tone === "good" ? "text-foreground" : r.tone === "bad" ? "text-state-danger" : "text-foreground/85",
                )}>
                  {r.label}
                </span>
                {r.count != null && (
                  <span className={cn(
                    "serif tab text-base",
                    r.tone === "good" ? "text-primary" : r.tone === "bad" ? "text-state-danger" : "text-foreground/60",
                  )}>
                    × {r.count}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
