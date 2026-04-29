"use client"

import Link from "next/link"
import { cn } from "@/lib/utils"

// Manager card — the Wunderkinds horizontal-swipe rail's atomic unit.
// Premium / graded feel: a thin top header band ("MANAGER · WC26"),
// a brand-soft rank chrome down the spine, four labelled stat rows,
// and a subtle gradient surface. No #N rank — the rail's left-to-
// right order conveys ranking implicitly.
//
// Click anywhere on the card → /u/[userId]: the public profile route.

export interface ManagerCardData {
  userId: string
  displayName: string
  /** Total weighted-score for this user's leaderboard rank — kept on
   *  the type for callers that want it; the card itself surfaces
   *  lastRoundPoints as the primary number ("LW Points"). */
  weightedScore: number
  totalPoints: number
  /** Sum of starters' total_points on the most recent matchday they
   *  played. 0 pre-tournament. */
  lastRoundPoints: number
  squadStrength: number
  formation: string
}

export function ManagerCard({ manager }: { manager: ManagerCardData }) {
  return (
    <Link
      href={`/u/${manager.userId}`}
      className={cn(
        "shrink-0 w-52 rounded-lg overflow-hidden",
        "border border-card-border hover:border-primary/50 transition-colors",
        "flex flex-col bg-card",
      )}
      style={{
        // Graded surface: subtle rank-soft tint over bg-card so the
        // card reads as a premium object without needing per-card
        // colour treatment. Single shared treatment across the rail.
        background: "linear-gradient(180deg, color-mix(in srgb, var(--brand) 6%, transparent) 0%, transparent 30%, transparent 100%), var(--card)",
        boxShadow: "0 6px 18px -10px color-mix(in srgb, var(--brand) 40%, transparent)",
      }}
    >
      {/* Top header band — "MANAGER · WC26" brand mark, mirrors the
          composite card's slab cert label. Establishes the graded /
          slabbed feel without screaming. */}
      <div
        className="px-3 py-1.5 border-b border-card-border/70"
        style={{
          background: "color-mix(in srgb, var(--brand) 10%, transparent)",
        }}
      >
        <span className="mono text-[8.5px] tracking-[0.22em] uppercase font-bold text-primary">
          Manager · WC26
        </span>
      </div>

      {/* Body — 4 labelled rows, mono micro-labels + tabular figures. */}
      <div className="p-3 flex-1 flex flex-col gap-2">
        <ManagerRow label="Gaffer">
          <span className="text-foreground font-semibold text-sm truncate">
            {manager.displayName}
          </span>
        </ManagerRow>
        <ManagerRow label="LW Points">
          <span className="font-display tab text-base text-primary">
            {formatPoints(manager.lastRoundPoints)}
          </span>
        </ManagerRow>
        <ManagerRow label="Squad Str">
          <span className="font-display tab text-base text-foreground">
            {manager.squadStrength}
          </span>
        </ManagerRow>
        <ManagerRow label="Formation">
          <span className="mono tab text-xs text-foreground/85 tracking-wider">
            {manager.formation}
          </span>
        </ManagerRow>
      </div>
    </Link>
  )
}

function ManagerRow({
  label, children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex items-baseline justify-between gap-2 min-w-0">
      <span className="mono text-[9px] text-muted/80 tracking-[0.16em] uppercase shrink-0">
        {label}
      </span>
      <div className="min-w-0 truncate text-right">{children}</div>
    </div>
  )
}

function formatPoints(n: number): string {
  if (n === 0) return "0"
  const rounded = Math.round(n * 10) / 10
  return Number.isInteger(rounded) ? rounded.toLocaleString() : rounded.toFixed(1)
}
