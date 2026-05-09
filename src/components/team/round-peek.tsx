"use client"

// RoundPeek — popup that surfaces every player's contribution for one
// round of a competition. Opened from the team Logs section when the
// user taps a round bar (mirror of PlayerDetail's MatchPeek, but row
// per player instead of row per stat type).
//
// Header: round label · opponent for that round · total points.
// Body:   one row per player who scored points that round. Each row
//         shows position chip · player name · captain marker · short
//         event summary (G · A · MOTM) · points value.

import { X as XIcon, Star } from "lucide-react"
import { GiSoccerBall, GiRunningShoe } from "react-icons/gi"
import type { Position } from "@/types"
import { cn } from "@/lib/utils"

export interface RoundPlayerContribution {
  playerId: string
  playerName: string
  position: Position
  isCaptain: boolean
  points: number
  goals: number
  assists: number
  manOfTheMatch: boolean
  yellowCards: number
  redCards: number
  /** Did the player feature in this round's fixture. Bench players
   *  who didn't come on render with a "DNP" pill instead of stats. */
  played: boolean
}

interface RoundPeekProps {
  roundLabel: string
  totalPoints: number
  contributions: RoundPlayerContribution[]
  onClose: () => void
}

const POSITION_TINT: Record<Position, string> = {
  GK:  "bg-amber-500/15 text-amber-400 border-amber-500/30",
  DEF: "bg-sky-500/15 text-sky-400 border-sky-500/30",
  MID: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  FWD: "bg-rose-500/15 text-rose-400 border-rose-500/30",
}

function formatPoints(n: number): string {
  const rounded = Math.round(n * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

export function RoundPeek({
  roundLabel, totalPoints, contributions, onClose,
}: RoundPeekProps) {
  // Highest contributors first — captain bonus often pushes a single
  // player to the top of the round, which is what the user looks for.
  const sorted = [...contributions].sort((a, b) => b.points - a.points)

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
              {roundLabel}
            </p>
            <p className="font-display text-lg text-foreground mt-0.5">
              {totalPoints > 0 ? "+" : ""}{formatPoints(totalPoints)} pts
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
        <div className="px-4 py-3 max-h-[60vh] overflow-y-auto">
          {sorted.length === 0 ? (
            <p className="text-muted text-sm py-2 text-center">
              No squad activity this round.
            </p>
          ) : (
            <ul className="space-y-2">
              {sorted.map((c) => (
                <li key={c.playerId} className="flex items-center gap-3 py-1">
                  <span
                    className={cn(
                      "mono uppercase text-[9px] tracking-[0.08em] px-1 py-px rounded-sm border shrink-0",
                      POSITION_TINT[c.position],
                    )}
                  >
                    {c.position}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-foreground truncate flex items-center gap-1.5">
                      <span className="truncate">{c.playerName}</span>
                      {c.isCaptain && (
                        <span
                          title="Captain (1.5x)"
                          aria-label="Captain"
                          className="mono text-[9px] font-bold text-amber-300 border border-amber-300/50 rounded-sm w-4 h-4 inline-flex items-center justify-center leading-none shrink-0"
                        >
                          C
                        </span>
                      )}
                    </p>
                    {c.played ? (
                      <div className="flex items-center gap-1.5 mt-0.5 leading-none text-muted">
                        {c.manOfTheMatch && (
                          <Star className="w-3 h-3 text-amber-300" fill="currentColor" strokeWidth={1.5} aria-label="Man of the Match" />
                        )}
                        {c.goals > 0 && (
                          <span className="inline-flex items-center gap-[1px]" title={`${c.goals} goal${c.goals === 1 ? "" : "s"}`}>
                            <GiSoccerBall className="w-3 h-3" />
                            {c.goals > 1 && <span className="mono text-[9px] font-bold">×{c.goals}</span>}
                          </span>
                        )}
                        {c.assists > 0 && (
                          <span className="inline-flex items-center gap-[1px]" title={`${c.assists} assist${c.assists === 1 ? "" : "s"}`}>
                            <GiRunningShoe className="w-3 h-3" />
                            {c.assists > 1 && <span className="mono text-[9px] font-bold">×{c.assists}</span>}
                          </span>
                        )}
                        {c.yellowCards > 0 && (
                          <span
                            className="inline-block w-[6px] h-[9px] rounded-[1.5px] bg-yellow-400"
                            title="Yellow card"
                            aria-label="Yellow card"
                          />
                        )}
                        {c.redCards > 0 && (
                          <span
                            className="inline-block w-[6px] h-[9px] rounded-[1.5px] bg-red-500"
                            title="Red card"
                            aria-label="Red card"
                          />
                        )}
                        {!c.manOfTheMatch && c.goals === 0 && c.assists === 0 && c.yellowCards === 0 && c.redCards === 0 && (
                          <span className="mono text-[9px] uppercase tracking-[0.06em] text-muted/70">
                            played
                          </span>
                        )}
                      </div>
                    ) : (
                      <p className="mono text-[9px] uppercase tracking-[0.06em] text-muted/70 mt-0.5">
                        DNP
                      </p>
                    )}
                  </div>
                  <span
                    className={cn(
                      "serif tab text-base shrink-0",
                      c.points < 0 ? "text-state-danger" : "text-foreground",
                    )}
                  >
                    {c.points > 0 ? "+" : ""}{formatPoints(c.points)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
