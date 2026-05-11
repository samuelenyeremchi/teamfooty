"use client"

// Sectioned sort menu for the marketplace browse view.
//
// Each row is "label + toggle pair" so users can pick both the axis
// and the period (or direction, for Floor / Rating) in one tap. The
// toggle buttons sit flush right; the active combo is highlighted.
//
// Sections:
//   Market         Floor / Rating          ↓ high-low | ↑ low-high
//   Performance    Points                  All        | Last Rnd
//   Stats          Goals … Cards           All        | Last Rnd

import { useEffect, useRef, useState } from "react"
import { ArrowUp, ArrowDown } from "lucide-react"
import { cn } from "@/lib/utils"

// New canonical sort keys. Legacy aliases (floor-low, floor-high,
// rating, last-round, total-points, goals, etc.) remain valid in
// URL params for back-compat — see normalizeSort() below.
export type SortKey =
  // Market — direction toggle
  | "floor-low" | "floor-high"
  | "rating-low" | "rating-high"
  // Performance — period toggle
  | "points-all" | "points-last-round"
  // Stats — period toggle. Passing + setpieces dropped (former Lukas
  // and Juninho's axes; both comps deferred to S26/27).
  | "goals-all" | "goals-last-round"
  | "assists-all" | "assists-last-round"
  | "saves-all" | "saves-last-round"
  | "cards-all" | "cards-last-round"
  | "defense-all" | "defense-last-round"

// One axis per row.
type Mode = "direction" | "period"

interface AxisRow {
  axis: string         // base axis name shown on the left
  label: string        // human label
  mode: Mode           // toggle pair shape
}

const SECTIONS: { label: string; rows: AxisRow[] }[] = [
  {
    label: "Market",
    rows: [
      { axis: "floor",  label: "Floor",  mode: "direction" },
      { axis: "rating", label: "Rating", mode: "direction" },
    ],
  },
  {
    label: "Performance",
    rows: [
      { axis: "points", label: "Match Points", mode: "period" },
    ],
  },
  {
    label: "Stats",
    rows: [
      { axis: "goals",     label: "Goals",     mode: "period" },
      { axis: "assists",   label: "Assists",   mode: "period" },
      { axis: "saves",     label: "Saves",     mode: "period" },
      { axis: "cards",     label: "Cards",     mode: "period" },
      { axis: "defense",   label: "Defense",   mode: "period" },
    ],
  },
]

// Normalize a URL-supplied sort string to the new canonical key.
// Keeps deep links from old emails / shared URLs alive while the menu
// itself only emits the new format.
export function normalizeSort(raw: string | null | undefined): SortKey | null {
  if (!raw) return null
  // Already-canonical keys pass through.
  const all = SECTIONS.flatMap((s) => s.rows).flatMap((r) =>
    r.mode === "direction" ? [`${r.axis}-low`, `${r.axis}-high`] : [`${r.axis}-all`, `${r.axis}-last-round`]
  )
  if ((all as string[]).includes(raw)) return raw as SortKey
  // Legacy aliases.
  switch (raw) {
    case "rating":         return "rating-high"
    case "total-points":   return "points-all"
    case "last-round":     return "points-last-round"
    case "goals":          return "goals-all"
    case "assists":        return "assists-all"
    case "saves":          return "saves-all"
    case "defense":        return "defense-all"
    case "cards":          return "cards-all"
    // Old "passing" + "setpieces" axes pointed at Lukas and Juninho's;
    // both comps deferred to S26/27. Old deep links land on the
    // closest live alternative — passing → assists (also rewards
    // creators), setpieces → goals (closest scoring proxy).
    case "passing":           return "assists-all"
    case "passing-all":       return "assists-all"
    case "passing-last-round": return "assists-last-round"
    case "setpieces":           return "goals-all"
    case "setpieces-all":       return "goals-all"
    case "setpieces-last-round": return "goals-last-round"
    case "chances-created":           return "assists-all"
    case "chances-created-all":       return "assists-all"
    case "chances-created-last-round": return "assists-last-round"
    case "price-high":     return "floor-high"
    case "price-low":      return "floor-low"
    default:               return null
  }
}

export function getSortLabel(key: SortKey): string {
  // "goals-last-round" → "Goals · Last Rnd"
  for (const section of SECTIONS) {
    for (const row of section.rows) {
      if (row.mode === "direction") {
        if (key === `${row.axis}-high` as SortKey) return `${row.label} · High to low`
        if (key === `${row.axis}-low` as SortKey)  return `${row.label} · Low to high`
      } else {
        if (key === `${row.axis}-all` as SortKey)         return `${row.label} · All`
        if (key === `${row.axis}-last-round` as SortKey)  return `${row.label} · Last Rnd`
      }
    }
  }
  return String(key)
}

interface SortMenuProps {
  value: SortKey
  onChange: (next: SortKey) => void
  /** Default sort key. Funnel shows a small dot indicator when the
   *  current value differs from this. */
  defaultKey?: SortKey
}

export function SortMenu({ value, onChange, defaultKey = "rating-high" }: SortMenuProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    window.addEventListener("mousedown", handler)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("mousedown", handler)
      window.removeEventListener("keydown", onKey)
    }
  }, [open])

  const isDefault = value === defaultKey

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Sort listings"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "relative w-10 h-10 flex items-center justify-center rounded-md",
          "bg-primary text-brand-foreground hover:bg-brand-emphasis transition-colors",
        )}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
          <line x1="2" y1="3" x2="12" y2="3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <line x1="3" y1="7" x2="11" y2="7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <line x1="5" y1="11" x2="9" y2="11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        {!isDefault && (
          <span
            className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-text-primary"
            aria-hidden
          />
        )}
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Sort listings"
          className={cn(
            "absolute right-0 top-full mt-2 z-30 w-[320px]",
            "rounded-md border border-border-subtle bg-surface-raised shadow-lg",
            "overflow-hidden",
          )}
        >
          <div className="px-3 py-2 border-b border-border-subtle">
            <div className="eyebrow text-[9px]">Sort by</div>
          </div>
          {SECTIONS.map((section, sectionIdx) => (
            <div key={section.label}>
              {sectionIdx > 0 && <div className="border-t border-border-subtle" />}
              <div className="px-3 pt-2 pb-1.5">
                <div className="mono uppercase text-[8px] tracking-[0.16em] text-muted">
                  {section.label}
                </div>
              </div>
              <ul className="pb-1">
                {section.rows.map((row) => (
                  <SortRow
                    key={row.axis}
                    row={row}
                    value={value}
                    onPick={(next) => { onChange(next); setOpen(false) }}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function SortRow({
  row, value, onPick,
}: {
  row: AxisRow
  value: SortKey
  onPick: (next: SortKey) => void
}) {
  const left =
    row.mode === "direction"
      ? { key: `${row.axis}-high` as SortKey, label: "High → Low", icon: <ArrowDown className="w-3 h-3" strokeWidth={2.4} /> }
      : { key: `${row.axis}-all` as SortKey,  label: "All",        icon: null }
  const right =
    row.mode === "direction"
      ? { key: `${row.axis}-low` as SortKey,         label: "Low → High", icon: <ArrowUp className="w-3 h-3" strokeWidth={2.4} /> }
      : { key: `${row.axis}-last-round` as SortKey,  label: "Last Rnd",   icon: null }

  return (
    <li className="flex items-center gap-2 px-3 py-1.5">
      <span className="flex-1 text-sm text-text-primary">{row.label}</span>
      <Toggle active={value === left.key}  label={left.label}  icon={left.icon}  onClick={() => onPick(left.key)} />
      <Toggle active={value === right.key} label={right.label} icon={right.icon} onClick={() => onPick(right.key)} />
    </li>
  )
}

function Toggle({
  active, label, icon, onClick,
}: {
  active: boolean
  label: string
  icon?: React.ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 mono uppercase text-[10px] tracking-[0.06em] font-semibold",
        "px-2 py-1 rounded-md border transition-colors",
        active
          ? "bg-primary text-primary-foreground border-primary"
          : "bg-surface-base text-muted border-border-subtle hover:text-text-primary hover:border-border-soft",
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}
