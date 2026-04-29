"use client"

import { useMemo } from "react"
import Link from "next/link"
import { useAppStore } from "@/lib/store"
import { getStarterSlotKeys } from "@/lib/formations"
import { cn } from "@/lib/utils"

// Permanent "Next up" strip on the dashboard.
//
// Reads onboarding-shaped state from the Zustand store and renders one
// chip per outstanding action: claim pack, finish squad, pick captain.
// Chips auto-hide once the underlying state resolves (claim pack
// disappears the moment the user claims, etc.) so the bar shrinks to
// nothing for fully-onboarded users.
//
// No dismiss affordance: the bar is a permanent rotating "what's next"
// for the user, not a one-time onboarding nag. As actions complete the
// bar moves on; once everything's done it disappears entirely.
//
// Future chips (offers expiring, unread notifications, available
// rewards, etc.) plug in here using the same shape — outstanding
// state shown as a one-line CTA, no extra UI.

type TodoKey = "claim" | "squad" | "captain"

interface Todo {
  key: TodoKey
  label: string
  href: string
  cta: string
  /** When true, the underlying action is still outstanding and the
   *  chip should appear. */
  show: boolean
}

export function TodoBar() {
  const { hasClaimed, squad, isAuthenticated } = useAppStore()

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

  const visible = todos.filter((t) => t.show)

  // Hide entirely for guests + fully-onboarded users — nothing actionable.
  if (!isAuthenticated || visible.length === 0) return null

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
              "flex items-center gap-2 shrink-0",
              "bg-card border border-card-border rounded-full pl-3 pr-1 py-1",
              "text-xs",
            )}
          >
            <span className="text-foreground/85">{todo.label}</span>
            <Link
              href={todo.href}
              className="px-2.5 py-0.5 rounded-full bg-primary text-primary-foreground text-[11px] font-semibold hover:bg-brand-emphasis transition-colors"
            >
              {todo.cta}
            </Link>
          </div>
        ))}
      </div>
    </div>
  )
}
