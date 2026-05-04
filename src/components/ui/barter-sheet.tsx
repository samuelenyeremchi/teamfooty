"use client"

// BarterSheet — bottom-sheet wrapper around BarterBuilder.
//
// Same chrome family as the card-detail sheet: slides up from the
// bottom edge, edge-to-edge horizontally, 70% viewport height.
// Header lays out the target player card on the left + a 6-cell
// stat grid on the right. The actual barter-build UI (weight meter,
// own-cards picker, suggestions) sits below.
//
// Builder reuses the existing BarterBuilder with hideTarget=true
// so the wrapped header replaces the inline target preview.

import { useEffect, useState } from "react"
import { type Player, type PlayerCard, RANK_LABELS } from "@/types"
import { BottomSheet } from "./bottom-sheet"
import { PlayerCardComponent } from "./player-card"
import { BarterBuilder } from "./barter-builder"
import { type PlayerBrowseStats, EMPTY_BROWSE_STATS } from "@/lib/player-browse-stats"
import { getRelevantStats, type StatCell } from "@/components/marketplace/relevant-stats"
import { cn } from "@/lib/utils"

interface BarterSheetProps {
  open: boolean
  targetPlayer: Player | null
  userCards: PlayerCard[]
  processing?: boolean
  submitLabel?: string
  onSubmit: (offeredCardIds: string[]) => void | Promise<void>
  onClose: () => void
}

export function BarterSheet({
  open, targetPlayer, userCards, processing, submitLabel, onSubmit, onClose,
}: BarterSheetProps) {
  const [stats, setStats] = useState<PlayerBrowseStats>(EMPTY_BROWSE_STATS)

  // Fetch the target's tournament stats on mount / change. Same
  // pattern as the card-detail sheet; falls back to "—" placeholders
  // while loading or on failure.
  useEffect(() => {
    if (!open || !targetPlayer) return
    let cancelled = false
    fetch(`/api/player-stats?ids=${targetPlayer.id}&period=all`)
      .then((r) => r.json())
      .then((d: { stats?: Record<string, PlayerBrowseStats> }) => {
        if (cancelled) return
        const s = d?.stats?.[targetPlayer.id]
        if (s) setStats(s)
      })
      .catch(() => { /* keep empty */ })
    return () => { cancelled = true }
  }, [open, targetPlayer])

  if (!targetPlayer) return null
  const cells: StatCell[] = getRelevantStats("rating-high", targetPlayer.position, targetPlayer.subPosition, stats)

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      ariaLabel={`Barter for ${targetPlayer.shortName}`}
    >
      {/* Name section — centered at the top, above everything. */}
      <div className="px-4 md:px-6 pt-1 pb-4 text-center border-b border-border-subtle">
        <h3 className="text-xl md:text-2xl font-bold text-foreground">{targetPlayer.name}</h3>
        <p className="text-muted text-xs md:text-sm mt-1">
          {targetPlayer.subPosition ?? targetPlayer.position} · {targetPlayer.nationality} · <span className={cn(
            targetPlayer.rank === "world-class" ? "text-yellow-400"
              : targetPlayer.rank === "elite" ? "text-purple-400"
              : targetPlayer.rank === "first-team" ? "text-blue-400"
              : "text-slate-400",
          )}>{RANK_LABELS[targetPlayer.rank]}</span>
        </p>
      </div>

      {/* Card + stat stack — card on the left, 3 position-relevant
          stats stacked vertically on the right. Same 3 stats the
          browse row defaults to. */}
      <div className="px-4 md:px-6 py-4 flex gap-4 md:gap-6 items-start border-b border-border-subtle">
        <div className="shrink-0">
          <PlayerCardComponent player={targetPlayer} size="md" />
        </div>
        <div className="flex-1 min-w-0 space-y-3 md:space-y-4">
          {cells.map((cell, i) => (
            <SheetStatRow key={`${cell.label}-${i}`} cell={cell} />
          ))}
        </div>
      </div>

      {/* Builder body */}
      <div className="px-4 md:px-6 py-4">
        <BarterBuilder
          targetPlayer={targetPlayer}
          userCards={userCards}
          processing={processing}
          submitLabel={submitLabel}
          onSubmit={onSubmit}
          onCancel={onClose}
          hideTarget
        />
      </div>
    </BottomSheet>
  )
}

function SheetStatRow({ cell }: { cell: StatCell }) {
  const value = cell.value ?? 0
  const display = cell.decimals != null
    ? value.toFixed(cell.decimals)
    : value.toLocaleString()
  return (
    <div className="min-w-0">
      <div className="mono uppercase text-[10px] tracking-[0.1em] text-muted">
        {cell.label}
      </div>
      <div className="serif tab text-2xl md:text-3xl text-text-primary leading-none mt-1">
        {display}
        {cell.suffix && <span className="text-[12px] text-muted ml-1">{cell.suffix}</span>}
      </div>
    </div>
  )
}
