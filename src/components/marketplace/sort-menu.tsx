"use client"

// Sectioned sort menu for the marketplace browse view.
//
// Per design spec round 5: 12+ sort axes can't sit in a flat menu.
// This component opens to three labelled sections — Market /
// Performance / Comp Stats — so users mentally group the financial,
// composite, and per-comp stat axes separately.
//
// Used inline next to the search input in marketplace.tsx. Funnel
// glyph trigger; menu anchors to its right edge. Outside-click
// dismiss + ESC close.

import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"

export type SortKey =
  | "floor-low"
  | "floor-high"
  | "total-points"
  | "last-round"
  | "rating"
  | "goals"
  | "assists"
  | "chances-created"
  | "saves"
  | "defense"
  | "setpieces"
  | "cards"

interface SortOption {
  key: SortKey
  label: string
  // Optional comp tag rendered right-aligned in the menu (Comp Stats
  // section). Helps users disambiguate "Goals (Cristiano's)" etc.
  compTag?: string
}

interface Section {
  label: string
  options: SortOption[]
}

const SECTIONS: Section[] = [
  {
    label: "Market",
    options: [
      { key: "floor-low",  label: "Floor — low to high" },
      { key: "floor-high", label: "Floor — high to low" },
    ],
  },
  {
    label: "Performance",
    options: [
      { key: "total-points", label: "Total points · this season" },
      { key: "last-round",   label: "Last-round points" },
      { key: "rating",       label: "Rating" },
    ],
  },
  {
    label: "Comp Stats",
    options: [
      { key: "goals",            label: "Goals",             compTag: "Cristiano's" },
      { key: "assists",          label: "Assists",           compTag: "Lionel's" },
      { key: "chances-created",  label: "Chances created",   compTag: "Luka's" },
      { key: "saves",            label: "Saves",             compTag: "Thibaut's" },
      { key: "defense",          label: "Defense",           compTag: "Ngolo's" },
      { key: "setpieces",        label: "Setpieces",         compTag: "Juninho's" },
      { key: "cards",            label: "Cards",             compTag: "Sergio's" },
    ],
  },
]

const ALL_OPTIONS: SortOption[] = SECTIONS.flatMap((s) => s.options)

export function getSortLabel(key: SortKey): string {
  const opt = ALL_OPTIONS.find((o) => o.key === key)
  if (!opt) return key
  return opt.compTag ? `${opt.label} · ${opt.compTag}` : opt.label
}

interface SortMenuProps {
  value: SortKey
  onChange: (next: SortKey) => void
  /** Default sort key. Funnel shows a small dot indicator when the
   *  current value differs from this. */
  defaultKey?: SortKey
}

export function SortMenu({ value, onChange, defaultKey = "total-points" }: SortMenuProps) {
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
        {/* Funnel glyph — three decreasing horizontal lines. Matches
            the prior native-select trigger so the visual anchor is
            unchanged. */}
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
            "absolute right-0 top-full mt-2 z-30 w-72",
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
              <div className="px-3 pt-2 pb-1">
                <div className="mono uppercase text-[8px] tracking-[0.16em] text-muted">
                  {section.label}
                </div>
              </div>
              {section.options.map((opt) => {
                const selected = opt.key === value
                return (
                  <button
                    key={opt.key}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => {
                      onChange(opt.key)
                      setOpen(false)
                    }}
                    className={cn(
                      "flex items-center gap-2 w-full px-3 py-2 text-left text-sm",
                      "hover:bg-foreground/5 transition-colors",
                      selected ? "text-primary font-semibold" : "text-text-primary",
                    )}
                  >
                    <span
                      className={cn(
                        "w-1.5 h-1.5 rounded-full shrink-0",
                        selected ? "bg-primary" : "bg-transparent",
                      )}
                      aria-hidden
                    />
                    <span className="flex-1">{opt.label}</span>
                    {opt.compTag && (
                      <span className="mono uppercase text-[9px] tracking-[0.06em] text-muted shrink-0">
                        {opt.compTag}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
