"use client"

// Team page details band.
//
// Two variants per design spec:
//   - Vicente's: 6 fields (Last Round / Round X / Projected /
//     Captain / Formation / Squad Strength). Desktop: 6 cols × 1 row.
//     Mobile: 3 rows × 2 cols.
//   - Stat comps: 2 fields (Last Round / Round X). 2 cols at all
//     breakpoints.
//
// Values are passed in from the parent — page owns the data fetch
// and projection math; this component is presentation-only.

import { cn } from "@/lib/utils"

export interface DetailsBandFields {
  lastRoundPoints: number | null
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

function fmtPts(n: number | null): string {
  if (n == null) return "—"
  const r = Math.round(n * 10) / 10
  return Number.isInteger(r) ? String(r) : r.toFixed(1)
}

export function DetailsBand({ variant, fields, className }: DetailsBandProps) {
  const lastRound = fmtPts(fields.lastRoundPoints)
  const currentRound = fmtPts(fields.currentRoundPoints)
  const projected = fmtPts(fields.projectedPoints)
  const currentLabel = fields.currentRoundLabel ?? "Round —"

  if (variant === "stat") {
    return (
      <div className={cn(
        "grid grid-cols-2 gap-px bg-border-subtle border border-border-subtle rounded-lg overflow-hidden",
        className,
      )}>
        <Cell label="Last round" value={lastRound} />
        <Cell label={currentLabel} value={currentRound} tone="brand" />
      </div>
    )
  }

  return (
    <div className={cn(
      // Mobile: 2 cols × 3 rows. Desktop: 6 cols × 1 row.
      "grid grid-cols-2 md:grid-cols-6 gap-px bg-border-subtle border border-border-subtle rounded-lg overflow-hidden",
      className,
    )}>
      <Cell label="Last round" value={lastRound} />
      <Cell label={currentLabel} value={currentRound} tone="brand" />
      <Cell label="Projected" value={projected} />
      <Cell label="Captain" value={fields.captainName ?? "—"} text />
      <Cell label="Formation" value={fields.formationId ?? "1-3-3-1"} text />
      <Cell label="Squad str" value={fields.squadStrength != null ? String(fields.squadStrength) : "—"} />
    </div>
  )
}

function Cell({
  label, value, tone, text,
}: {
  label: string
  value: string
  tone?: "brand"
  /** When true, render value as text (not tabular numerals) — used
   *  for non-numeric fields like Captain / Formation. */
  text?: boolean
}) {
  return (
    <div className="bg-surface-raised px-3 py-2.5 md:px-4 md:py-3">
      <div className="eyebrow text-[9px]">{label}</div>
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
