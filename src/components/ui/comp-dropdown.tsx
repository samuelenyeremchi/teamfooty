"use client"

// Shared comp-switcher dropdown. Two render modes:
//   - "page"  Display typography. Used as the page title on /team
//             and /leaderboard. Tap title (font-display) to toggle.
//   - "pill"  Compact mono-uppercase pill. Used inline next to
//             section headers on Homepage rails (Wunderkinds,
//             Top-Rated) and Profile section toggles.
//
// Generic in option shape — caller passes an array of {key, label}.
// Selected option marked with a brand-color dot; menu closes on
// outside click (handled via mousedown listener).

import { useEffect, useRef, useState } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

export interface CompDropdownOption {
  key: string
  label: string
}

interface CompDropdownProps {
  mode: "page" | "pill"
  selectedKey: string
  options: CompDropdownOption[]
  onChange: (key: string) => void
  /** Page-mode only — subtitle displayed beneath the title. */
  subtitle?: React.ReactNode
  /** Page-mode only — additional content rendered to the right of the
   *  title (e.g. lock-countdown chip). */
  trailing?: React.ReactNode
  className?: string
}

export function CompDropdown({
  mode,
  selectedKey,
  options,
  onChange,
  subtitle,
  trailing,
  className,
}: CompDropdownProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  // Close on outside click. Capture mousedown so the menu closes
  // before the click reaches another interactive element underneath.
  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    window.addEventListener("mousedown", handler)
    return () => window.removeEventListener("mousedown", handler)
  }, [open])

  const selected = options.find((o) => o.key === selectedKey)
  const label = selected?.label ?? selectedKey

  return (
    <div ref={containerRef} className={cn("relative inline-block", className)}>
      {mode === "page" ? (
        <div className="flex items-start justify-between gap-3">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="group flex items-center gap-2 text-left"
            aria-haspopup="listbox"
            aria-expanded={open}
          >
            <span className="font-display text-[22px] md:text-[28px] leading-none text-text-primary">
              {label}
            </span>
            <ChevronDown
              className={cn(
                "w-5 h-5 md:w-6 md:h-6 text-muted transition-transform",
                open && "rotate-180",
              )}
              strokeWidth={2}
            />
          </button>
          {trailing && <div className="shrink-0">{trailing}</div>}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5",
            "border border-border-subtle bg-surface-elevated",
            "mono uppercase text-[11px] tracking-[0.06em] font-semibold",
            "text-text-primary hover:bg-surface-raised transition-colors",
          )}
          aria-haspopup="listbox"
          aria-expanded={open}
        >
          <span>{label}</span>
          <ChevronDown
            className={cn("w-3.5 h-3.5 text-muted transition-transform", open && "rotate-180")}
            strokeWidth={2.4}
          />
        </button>
      )}

      {mode === "page" && subtitle && (
        <div className="text-muted text-sm mt-1.5">{subtitle}</div>
      )}

      {open && (
        <div
          role="listbox"
          aria-label="Choose competition"
          className={cn(
            "absolute z-30 mt-2 min-w-[200px] rounded-md border border-border-subtle",
            "bg-surface-raised shadow-lg overflow-hidden",
            mode === "pill" ? "right-0" : "left-0",
          )}
        >
          {options.map((option) => {
            const isSelected = option.key === selectedKey
            return (
              <button
                key={option.key}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(option.key)
                  setOpen(false)
                }}
                className={cn(
                  "flex items-center gap-2.5 w-full px-3 py-2 text-left text-sm",
                  "hover:bg-foreground/5 transition-colors",
                  isSelected ? "text-primary font-semibold" : "text-text-primary",
                )}
              >
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full shrink-0",
                    isSelected ? "bg-primary" : "bg-transparent",
                  )}
                  aria-hidden
                />
                <span>{option.label}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
