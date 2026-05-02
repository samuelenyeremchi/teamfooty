"use client"

// Team page details band.
//
// Two variants per design spec:
//   - Vicente's: 6 cells in a 3 rows × 2 cols grid:
//       Last Round Points  |  Captain
//       Total Points       |  Formation
//       Projected Points   |  Squad Strength
//   - Stat comps: 2 cells (Last Round / Total Points or current
//     Round X label).
//
// Values are passed in from the parent — page owns the data fetch
// and projection math; this component is presentation-only.

import { cn } from "@/lib/utils"

export interface DetailsBandFields {
  lastRoundPoints: number | null
  /** Tournament-long total points the user has earned in this comp. */
  totalPoints?: number | null
  currentRoundLabel: string | null
  currentRoundPoints: number | null
  projectedPoints: number | null
  // Vicente's only
  captainName?: string | null
  formationId?: string | null
  squadStrength?: number | null
}

interface DetailsBandProps {
  variant: "vicentes" | "stat"
  fields: DetailsBandFields
  className?: string
}

function fmtPts(n: number | null | undefined): string {
  if (n == null) return "—"
  const r = Math.round(n * 10) / 10
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

export function DetailsBand({ variant, fields, className }: DetailsBandProps) {
  const lastRound = fmtPts(fields.lastRoundPoints)
  const totalPts = fmtPts(fields.totalPoints)
  const projected = fmtPts(fields.projectedPoints)

  if (variant === "stat") {
    return (
      <div className={cn(
        "grid grid-cols-2 gap-px bg-border-subtle border border-border-subtle rounded-lg overflow-hidden",
        className,
      )}>
        <Cell label="Last round points" value={lastRound} />
        <Cell label="Total points" value={totalPts} tone="brand" />
      </div>
    )
  }

  // Vicente's: 3 rows × 2 cols. Same layout across breakpoints — the
  // grid stays 2-wide on desktop and mobile so the pairings (last
  // round/captain, total/formation, projected/squad-str) read as
  // statline:metadata pairs.
  return (
    <div className={cn(
      "grid grid-cols-2 gap-px bg-border-subtle border border-border-subtle rounded-lg overflow-hidden",
      className,
    )}>
      <Cell label="Last round points" value={lastRound} />
      <Cell label="Captain" value={fields.captainName ?? "—"} text />
      <Cell label="Total points" value={totalPts} tone="brand" />
      <Cell label="Formation" value={fields.formationId ?? "1-3-3-1"} text />
      <Cell label="Projected points" value={projected} />
      <Cell label="Squad strength" value={fields.squadStrength != null ? String(fields.squadStrength) : "—"} />
    </div>
  )
}

function Cell({
  label, value, tone, text,
}: {
  label: string
  value: string
  tone?: "brand"
  text?: boolean
}) {
  // Reserve a 2-line slot for every label so cells with single-word
  // labels (Captain, Formation, Total Points) render their values on
  // the same baseline as cells with wrapping labels (Last Round
  // Points, Projected Points, Squad Strength). Without this the value
  // rows in adjacent cells skew vertically.
  return (
    <div className="bg-surface-raised px-3 py-2.5 md:px-4 md:py-3 flex flex-col">
      <div className="eyebrow text-[9px] min-h-[2.4em] leading-tight">{label}</div>
      <div
        className={cn(
          "leading-none mt-1.5 truncate",
          text ? "text-sm font-semibold" : "serif tab text-[18px] md:text-xl",
          tone === "brand" ? "text-primary" : "text-text-primary",
        )}
        title={value}
      >
        {value}
      </div>
    </div>
  )
}
