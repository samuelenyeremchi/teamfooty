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

  // Slice [0] — the OneThingCard hero (above the carousel) renders
  // the highest-priority pending action. TodoBar covers the
  // remainder so the same chip doesn't appear in both surfaces.
  const visible = todos.filter((t) => t.show).slice(1)

  // Hide entirely for guests + fully-onboarded users — nothing actionable.
  if (!isAuthenticated || visible.length === 0) return null

  return (
    <div className="px-4 md:px-6 py-3 border-b border-border-subtle bg-surface-elevated/40">
      <div className="flex items-center gap-2 md:overflow-x-auto md:pb-1 md:scrollbar-thin">
        <span className="mono uppercase text-[10px] text-muted tracking-[0.18em] mr-1 shrink-0">
          Next up
        </span>
        {visible.map((todo) => (
          <div
            key={todo.key}
            className={cn(
              // On mobile the chip stretches edge-to-edge so the
              // single outstanding action reads as the page's primary
              // CTA. Desktop keeps the original hug-content shape so
              // multiple chips can sit side-by-side.
              "flex items-center gap-2",
              "flex-1 min-w-0 md:flex-initial md:shrink-0",
              "bg-card border border-card-border rounded-full pl-3 pr-1 py-1",
              "text-xs",
            )}
          >
            <span className="flex-1 min-w-0 text-foreground/85 truncate">{todo.label}</span>
            <Link
              href={todo.href}
              className="shrink-0 px-2.5 py-0.5 rounded-full bg-primary text-primary-foreground text-[11px] font-semibold hover:bg-brand-emphasis transition-colors"
            >
              {todo.cta}
            </Link>
          </div>
        ))}
      </div>
    </div>
  )
}
