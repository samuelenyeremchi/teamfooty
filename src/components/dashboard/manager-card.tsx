"use client"

import Link from "next/link"
import { cn } from "@/lib/utils"
import { RANK_COLORS, type PlayerRank } from "@/types"

// Compact manager card for the Wunderkinds horizontal-swipe rail.
// One card per top-N manager; click → /u/[userId] (existing public
// profile route).
//
// Hierarchy (top → bottom):
//   * Rank chip (#1 / #2 / podium-tinted)
//   * Display name (primary)
//   * Weighted score (large tabular number — the headline stat)
//   * Squad strength + captain pick chip (secondary metadata)

export interface ManagerCardData {
  userId: string
  displayName: string
  rank: number
  weightedScore: number
  squadStrength: number
  captain: {
    playerId: string
    shortName: string
    rank: string
    nationalityCode: string
  } | null
}

export function ManagerCard({ manager }: { manager: ManagerCardData }) {
  // Podium tint: 1st = world class gold, 2nd = silver-ish, 3rd = bronze.
  // Below 3 the rank reads neutral. Keeps the top of the rail visually
  // hot without making every card scream.
  const podium =
    manager.rank === 1 ? "text-rank-worldclass" :
    manager.rank === 2 ? "text-rank-squad" :
    manager.rank === 3 ? "text-[#c68456]" :
    "text-muted"

  const captainRank = manager.captain?.rank as PlayerRank | undefined
  const captainTone = captainRank ? RANK_COLORS[captainRank].text : "text-muted"

  return (
    <Link
      href={`/u/${manager.userId}`}
      className={cn(
        "shrink-0 w-44 bg-card border border-card-border rounded-lg p-3",
        "hover:border-primary/40 transition-colors flex flex-col",
      )}
    >
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <span className={cn("serif tab text-lg leading-none", podium)}>
          #{manager.rank}
        </span>
        <span className="mono text-[9px] text-muted/70 tracking-widest uppercase">
          Squad {manager.squadStrength}
        </span>
      </div>
      <p className="text-foreground text-sm font-semibold truncate mb-2">
        {manager.displayName}
      </p>
      <div className="flex items-baseline gap-1.5">
        <span className="font-display tab text-2xl leading-none text-primary">
          {manager.weightedScore.toLocaleString()}
        </span>
        <span className="mono text-[9px] text-muted/70 tracking-widest uppercase">pts</span>
      </div>
      {manager.captain && (
        <div className="mt-2 pt-2 border-t border-card-border/60 flex items-center gap-1.5 min-w-0">
          <span className="mono text-[8px] text-muted/70 tracking-widest uppercase shrink-0">CAPT</span>
          <span className={cn("text-xs font-semibold truncate", captainTone)}>
            {manager.captain.shortName}
          </span>
        </div>
      )}
    </Link>
  )
}
