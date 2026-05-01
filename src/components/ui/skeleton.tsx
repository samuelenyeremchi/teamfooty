"use client"

// Skeleton primitives. Base <Skeleton/> + four shaped variants so
// loading states across pages don't have to roll their own dimensions.
//
// Per design spec round 7. Applied progressively — existing pages
// with their own skeletons keep working; new code reaches for these
// instead of inlining bg-foreground/5 divs.

import { cn } from "@/lib/utils"

// ---- Base primitive ----------------------------------------------------

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-foreground/5", className)} />
}

// ---- SkeletonCard — player-card silhouette (63×88 ratio) ---------------
//
// Used for in-form rails, pack-open card-grid placeholder, profile
// collection grid loading.

export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-md bg-foreground/5",
        // 63:88 ratio matches the PlayerCardComponent at sm (~120×167)
        "aspect-[63/88] w-[120px]",
        className,
      )}
    />
  )
}

// ---- SkeletonRow — list row (rank + avatar + text + value) ------------
//
// Used for leaderboard rankings, marketplace browse, notifications
// inbox, profile collection list view.

export function SkeletonRow({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-3 px-3 py-2.5", className)}>
      <Skeleton className="h-4 w-6" />
      <Skeleton className="w-8 h-8 rounded-full" />
      <Skeleton className="h-4 flex-1" />
      <Skeleton className="h-4 w-14" />
    </div>
  )
}

// ---- SkeletonHeader — title + subtitle pair ---------------------------
//
// Used at the top of /team, /leaderboard, /profile while comp metadata
// loads.

export function SkeletonHeader({ className }: { className?: string }) {
  return (
    <div className={cn("space-y-2", className)}>
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-3 w-32" />
    </div>
  )
}

// ---- SkeletonStat — single stat cell (label + value) ------------------
//
// Used in mosaic blocks (homepage carousel slide, profile stats,
// /leaderboard pool widget) before per-comp data lands.

export function SkeletonStat({ className }: { className?: string }) {
  return (
    <div className={cn("space-y-1.5 px-4 py-3", className)}>
      <Skeleton className="h-2 w-12" />
      <Skeleton className="h-6 w-20" />
      <Skeleton className="h-2 w-16" />
    </div>
  )
}
