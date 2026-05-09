"use client"

// Shared comp-switcher dropdown. Two render modes:
//   - "page"  Display typography. Used as the page title on /team
//             and /leaderboard. Tap title to toggle. With fullWidth,
//             the trigger spans the parent and the menu drops to the
//             same width.
//   - "pill"  Compact mono-uppercase pill. Used inline next to
//             section headers on Homepage rails (Wunderkinds,
//             Top-Rated) and Profile section toggles.

import { useEffect, useRef, useState } from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

interface CompDropdownOption {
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
  /** Optional label prefix for the page-mode trigger only (not the
   *  menu items). The leaderboard passes "RANK" so the title reads as
   *  "RANK: <COMP NAME>" — but the dropdown options stay clean comp
   *  names. The colon + space separator is added automatically. */
  titlePrefix?: string
  /** Render the trigger + menu at parent width rather than hugging
   *  content. Supported on both page and pill modes — pill mode uses
   *  this on the homepage rails so the Wunderkinds + Top Rated
   *  dropdowns share a fixed shell width regardless of label length. */
  fullWidth?: boolean
  className?: string
}

export function CompDropdown({
  mode,
  selectedKey,
  options,
  onChange,
  subtitle,
  titlePrefix,
  fullWidth,
  className,
}: CompDropdownProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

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
  // Page mode capitalizes the comp name to read as a wordmark.
  const label = mode === "page"
    ? (selected?.label ?? selectedKey).toUpperCase()
    : (selected?.label ?? selectedKey)

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative",
        fullWidth ? "block w-full" : "inline-block",
        className,
      )}
    >
      {mode === "page" ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={cn(
            "flex items-center gap-2 text-left",
            fullWidth && "w-full justify-between",
          )}
          aria-haspopup="listbox"
          aria-expanded={open}
        >
          <span className="font-display text-[22px] md:text-[28px] leading-none text-text-primary tracking-tight whitespace-nowrap">
            {titlePrefix ? `${titlePrefix.toUpperCase()}: ${label}` : label}
          </span>
          <ChevronDown
            className={cn(
              "w-5 h-5 md:w-6 md:h-6 text-muted transition-transform shrink-0",
              open && "rotate-180",
            )}
            strokeWidth={2}
          />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={cn(
            "rounded-md px-3 py-1.5",
            "border border-border-subtle bg-surface-elevated",
            "mono uppercase text-[11px] tracking-[0.06em] font-semibold",
            "text-text-primary hover:bg-surface-raised transition-colors",
            fullWidth
              ? "flex w-full items-center justify-between gap-1.5"
              : "inline-flex items-center gap-1.5",
          )}
          aria-haspopup="listbox"
          aria-expanded={open}
        >
          <span className="truncate">{label}</span>
          <ChevronDown
            className={cn("w-3.5 h-3.5 text-muted transition-transform shrink-0", open && "rotate-180")}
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
            "absolute z-30 mt-2 rounded-md border border-border-subtle",
            "bg-surface-raised shadow-lg overflow-hidden",
            fullWidth
              ? "left-0 right-0"
              : mode === "pill"
                ? "right-0 min-w-[200px]"
                : "left-0 min-w-[260px]",
          )}
        >
          {options.map((option) => {
            const isSelected = option.key === selectedKey
            // Always render comp-name menu items in caps so the
            // dropdown reads as a wordmark list.
            const displayLabel = mode === "page"
              ? option.label.toUpperCase()
              : option.label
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
                  "flex items-center gap-2.5 w-full px-3 py-2.5 text-left",
                  mode === "page" ? "mono text-[13px] tracking-[0.04em] font-semibold whitespace-nowrap" : "text-sm",
                  "hover:bg-foreground/5 transition-colors",
                  isSelected ? "text-primary" : "text-text-primary",
                )}
              >
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full shrink-0",
                    isSelected ? "bg-primary" : "bg-transparent",
                  )}
                  aria-hidden
                />
                <span>{displayLabel}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
