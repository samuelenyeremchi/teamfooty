"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { X } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { getStarterSlotKeys } from "@/lib/formations"
import { cn } from "@/lib/utils"

// Dismissable to-do chips for the dashboard.
//
// Reads onboarding-shaped state from the Zustand store and renders one
// chip per outstanding action: claim pack, finish squad, pick captain.
// Chips auto-hide once the underlying state resolves (claim pack
// disappears the moment the user claims, etc.) so the bar shrinks to
// nothing for fully-onboarded users.
//
// Dismissals persist to localStorage rather than the DB. Dismissing a
// chip is "stop nagging me" — it's a UI preference per browser, not a
// piece of account state worth syncing across devices. A users.todos_
// dismissed JSONB column would be the natural upgrade path; deferred
// until there's a proven cross-device need.
//
// Offers-expiring and unread-notifications chips are deliberately NOT
// in this v0 cut: both need API queries the dashboard doesn't currently
// own, and the friction-to-value ratio is worse than the three
// onboarding nudges that ARE here.

type TodoKey = "claim" | "squad" | "captain"

interface Todo {
  key: TodoKey
  label: string
  href: string
  cta: string
  /** When true, this chip should appear (the underlying action is
   *  still outstanding). When false, hide regardless of dismissal. */
  show: boolean
}

const STORAGE_KEY = "teamfooty-todos-dismissed"

function readDismissed(): Set<TodoKey> {
  if (typeof window === "undefined") return new Set()
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as TodoKey[]
    return new Set(Array.isArray(parsed) ? parsed : [])
  } catch {
    return new Set()
  }
}

function writeDismissed(set: Set<TodoKey>) {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(set)))
  } catch {
    // localStorage full / disabled — not fatal, just lose the
    // dismissal state for this session.
  }
}

export function TodoBar() {
  const { hasClaimed, squad, isAuthenticated } = useAppStore()
  const [dismissed, setDismissed] = useState<Set<TodoKey>>(() => new Set())

  // Read once on mount. State writes go through dismiss() which keeps
  // the localStorage in sync.
  useEffect(() => { setDismissed(readDismissed()) }, [])

  const todos = useMemo<Todo[]>(() => {
    const starterSlots = getStarterSlotKeys(squad.formationId || "1-3-3-1")
    const startersAssigned = starterSlots.filter(
      (s) => (squad as unknown as Record<string, string | null>)[s] != null,
    ).length
    return [
      {
        key: "claim",
        label: "Claim your free pack",
        href: "/profile",
        cta: "Claim",
        show: !hasClaimed,
      },
      {
        key: "squad",
        label: `Build your squad (${startersAssigned}/${starterSlots.length})`,
        href: "/team",
        cta: "Open team",
        show: hasClaimed && startersAssigned < starterSlots.length,
      },
      {
        key: "captain",
        label: "Pick a captain (×1.5 points)",
        href: "/team",
        cta: "Set captain",
        show: hasClaimed
          && squad.captainCardId == null
          && starterSlots.filter((s) => (squad as unknown as Record<string, string | null>)[s] != null).length >= 1,
      },
    ]
  }, [hasClaimed, squad])

  const visible = todos.filter((t) => t.show && !dismissed.has(t.key))

  // Hide entirely for guests — nothing actionable to surface.
  if (!isAuthenticated || visible.length === 0) return null

  function dismiss(key: TodoKey) {
    setDismissed((prev) => {
      const next = new Set(prev)
      next.add(key)
      writeDismissed(next)
      return next
    })
  }

  return (
    <div className="px-4 md:px-6 py-3 border-b border-border-subtle bg-surface-elevated/40">
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
        <span className="mono uppercase text-[10px] text-muted tracking-[0.18em] mr-1 shrink-0">
          Next up
        </span>
        {visible.map((todo) => (
          <div
            key={todo.key}
            className={cn(
              "flex items-center gap-1 shrink-0",
              "bg-card border border-card-border rounded-full pl-3 pr-1 py-1",
              "text-xs",
            )}
          >
            <span className="text-foreground/85">{todo.label}</span>
            <Link
              href={todo.href}
              className="ml-1 px-2 py-0.5 rounded-full bg-primary text-primary-foreground text-[11px] font-semibold hover:bg-brand-emphasis transition-colors"
            >
              {todo.cta}
            </Link>
            <button
              type="button"
              onClick={() => dismiss(todo.key)}
              aria-label={`Dismiss "${todo.label}"`}
              className="w-5 h-5 flex items-center justify-center rounded-full text-muted hover:text-foreground hover:bg-card-border/40 transition-colors"
            >
              <X className="w-3 h-3" strokeWidth={2.4} />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
