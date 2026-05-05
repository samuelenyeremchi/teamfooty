"use client"

// Skeleton primitive — animated placeholder block. Used during async
// loads in marketplace browse, profile, dashboard, leaderboard.
//
// Earlier shape variants (SkeletonCard / Row / Header / Stat) were
// drafted alongside this but never wired up; consumers reach for the
// base primitive directly with the dimensions they need.

import { cn } from "@/lib/utils"

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-foreground/5", className)} />
}
