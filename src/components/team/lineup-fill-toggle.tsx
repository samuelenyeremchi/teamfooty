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

import { useState } from "react"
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
  // Hydrate from localStorage on first paint via a lazy initializer, then
  // re-read whenever compId changes via a deps-keyed reset. Using
  // useState lazy + a key effect avoids the React 19 "setState in
  // effect" lint trip (no synchronous setState in an effect body) while
  // still tracking compId switches.
  const [hydrated, setHydrated] = useState(() => ({
    compId,
    enabled: loadState()[compId] ?? false,
  }))
  if (hydrated.compId !== compId) {
    // compId prop changed — re-read storage. Setting state during
    // render is allowed by React when guarded against an infinite loop
    // (the next render sees compId === hydrated.compId and skips).
    setHydrated({ compId, enabled: loadState()[compId] ?? false })
  }
  const enabled = hydrated.enabled

  const toggle = () => {
    const next = !enabled
    setHydrated({ compId, enabled: next })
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
        "inline-flex items-center gap-1.5 rounded-md px-2 py-1 border",
        "mono uppercase text-[10px] tracking-[0.06em] font-semibold transition-colors",
        enabled
          ? "border-primary/40 bg-primary/10 text-primary"
          : "border-border-subtle bg-surface-elevated text-muted hover:text-text-primary",
        className,
      )}
      title={enabled
        ? "Auto-fill empty slots from your inventory before lock"
        : "Manual picks only — empty slots stay empty at lock"}
    >
      <span>Lineup Fill</span>
      <span
        className={cn(
          "w-1.5 h-1.5 rounded-full transition-colors",
          enabled ? "bg-primary" : "bg-muted/40",
        )}
      />
    </button>
  )
}
