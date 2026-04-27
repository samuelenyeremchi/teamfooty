"use client"

import { cn } from "@/lib/utils"
import { OFFER_DURATION_OPTIONS } from "@/lib/marketplace"

/**
 * Compact pill group for picking an expiry duration (1d / 3d / 1w / 2w / 1m).
 * When `allowKeep` is true a "Keep" pill is prepended and selected by default
 * on updates, so price-only edits don't silently reset the expiry clock.
 * Shared between CardDetailModal (marketplace) and CompositeCardModal
 * (profile / dashboard).
 */
export function DurationPicker({
  value,
  onChange,
  allowKeep = false,
}: {
  value: number | null
  onChange: (d: number | null) => void
  allowKeep?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {allowKeep && (
        <button
          type="button"
          onClick={() => onChange(null)}
          className={cn(
            "px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors",
            value === null
              ? "bg-primary text-brand-foreground border-primary"
              : "bg-background text-muted border-card-border hover:text-foreground",
          )}
        >
          Keep
        </button>
      )}
      {OFFER_DURATION_OPTIONS.map((opt) => (
        <button
          key={opt.days}
          type="button"
          onClick={() => onChange(opt.days)}
          className={cn(
            "px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors",
            value === opt.days
              ? "bg-primary text-brand-foreground border-primary"
              : "bg-background text-muted border-card-border hover:text-foreground",
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}
