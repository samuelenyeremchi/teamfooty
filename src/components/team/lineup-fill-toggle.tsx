"use client"

// Lineup Fill toggle — opt-in auto-fill before round-lock.
//
// Per design spec: "if you do not fill, we slot the most suitable
// player from your inventory before the round locks." The cron path
// runs post-WC; for v0 the toggle reflects the user's preference and
// the heuristic-pre-fill on pack-open uses the same logic.
//
// State persists in user_preferences (TBD column on users) — for v0
// we keep it in localStorage scoped per-comp so the toggle reflects
// the user's intent across sessions.

import { useEffect, useState } from "react"
import { Sparkles } from "lucide-react"
import { cn } from "@/lib/utils"

interface LineupFillToggleProps {
  compId: string
  className?: string
}

const STORAGE_KEY = "tf-lineup-fill"

function loadState(): Record<string, boolean> {
  if (typeof window === "undefined") return {}
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function saveState(state: Record<string, boolean>) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Quota / private mode — silently drop. State falls back to default.
  }
}

export function LineupFillToggle({ compId, className }: LineupFillToggleProps) {
  const [enabled, setEnabled] = useState<boolean>(false)

  useEffect(() => {
    const state = loadState()
    setEnabled(Boolean(state[compId]))
  }, [compId])

  const toggle = () => {
    const next = !enabled
    setEnabled(next)
    const state = loadState()
    state[compId] = next
    saveState(state)
  }

  return (
    <button
      type="button"
      onClick={toggle}
      role="switch"
      aria-checked={enabled}
      className={cn(
        "inline-flex items-center gap-2 rounded-md px-3 py-2 border text-xs font-semibold transition-colors",
        enabled
          ? "border-primary/40 bg-primary/10 text-primary"
          : "border-border-subtle bg-surface-elevated text-muted hover:text-text-primary",
        className,
      )}
      title={enabled
        ? "Auto-fill empty slots from your inventory before lock"
        : "Manual picks only — empty slots stay empty at lock"}
    >
      <Sparkles className="w-3.5 h-3.5" strokeWidth={2} />
      <span>Lineup Fill</span>
      <span
        className={cn(
          "w-2 h-2 rounded-full transition-colors",
          enabled ? "bg-primary" : "bg-muted/40",
        )}
      />
    </button>
  )
}
