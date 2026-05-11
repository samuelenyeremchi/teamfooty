"use client"

import { useState } from "react"
import { cn } from "@/lib/utils"

// Position-tabbed scoring table — used inside Vicente's Patience CompCard
// on /rules to show GK / DEF / MID / FWD bonuses without flattening every
// position-specific rule into one wall of rows.
//
// Universal rules (60+ min, assist, MOTM, cards, own goal) stay in the
// CompCard's main table. Goals + per-position bonuses live here, gated
// by the active tab.

const POSITIONS = ["GK", "DEF", "MID", "FWD"] as const
type Position = (typeof POSITIONS)[number]

const POSITION_LABEL: Record<Position, string> = {
  GK: "Goalkeeper",
  DEF: "Defender",
  MID: "Midfielder",
  FWD: "Forward",
}

const POSITION_TONE: Record<Position, string> = {
  GK: "text-position-gk",
  DEF: "text-position-def",
  MID: "text-position-mid",
  FWD: "text-position-fwd",
}

// Third tuple element marks a row as a provider gap — same semantics
// as the parent rules-page ScoringRow. Greys + strikes, with a small
// NO DATA pip and a tooltip explaining why.
export type PositionScoringRow = [string, string] | [string, string, "gap"]

interface PositionScoringProps {
  positions: Record<Position, PositionScoringRow[]>
}

export function PositionScoring({ positions }: PositionScoringProps) {
  const [active, setActive] = useState<Position>("GK")
  const rows = positions[active]
  const hasGaps = rows.some((r) => r[2] === "gap")

  return (
    <div className="px-4 py-3">
      <p className="eyebrow text-[8px] mb-2">Scoring · by position</p>

      <div role="tablist" aria-label="Position" className="flex gap-1.5 mb-3">
        {POSITIONS.map((p) => {
          const isActive = active === p
          return (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActive(p)}
              className={cn(
                "mono uppercase text-[10px] tracking-[0.06em] font-semibold px-2.5 py-1 rounded-md border transition-colors",
                isActive
                  ? cn("bg-surface-elevated-2 border-border-soft", POSITION_TONE[p])
                  : "border-border-subtle text-muted hover:text-text-primary",
              )}
            >
              {p}
            </button>
          )
        })}
      </div>

      <p className="text-text-secondary text-[11px] mb-2">
        {POSITION_LABEL[active]} bonuses · stack on top of the universal rules above.
      </p>

      <table className="w-full text-sm">
        <tbody>
          {rows.map(([action, pts, flag], i) => {
            const isGap = flag === "gap"
            return (
              <tr key={i} className={i > 0 ? "border-t border-border-subtle/40" : ""}>
                <td className={cn(
                  "py-1.5",
                  isGap ? "text-text-quaternary line-through decoration-text-quaternary/60" : "text-text-secondary",
                )}>
                  <span className="inline-flex items-center gap-1.5">
                    {action}
                    {isGap && (
                      <span
                        title="Provider gap: not in API-Football paid tier. Will be 0 until a secondary data source is integrated."
                        className="mono uppercase text-[8px] tracking-[0.1em] px-1 py-[1px] rounded-sm border border-state-warning/30 text-state-warning/80 no-underline"
                      >
                        NO DATA
                      </span>
                    )}
                  </span>
                </td>
                <td className={cn(
                  "py-1.5 text-right mono tab",
                  isGap ? "text-text-quaternary line-through" : "text-text-primary",
                )}>{pts}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {hasGaps && (
        <p className="mt-3 text-[11px] text-muted leading-snug">
          Struck rows score zero pending a secondary data provider.
        </p>
      )}
    </div>
  )
}
