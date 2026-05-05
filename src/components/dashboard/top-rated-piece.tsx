"use client"

// Top Rated rail tile — stat-led, no card face.
//
// Compact tile sized for the horizontal home-page rail. Drops the
// FIFA-card visual entirely — rank communicates via a TCG-style frame
// + top strip (tier letter chip + rank label, mirroring the player
// card's chrome). Corner registration marks + halftone overlay echo
// the printed-card design language.
//
// Stat Points cell is filtered OUT here (kept only on the marketplace
// browse rows where the 4th cell carries the comp's sort score). The
// home rail leads with the underlying stats — users want to see HOW
// the player performed, not just the derived score.

import type { Player, PlayerRank } from "@/types"
import { RANK_LABELS } from "@/types"
import { type PlayerBrowseStats, EMPTY_BROWSE_STATS } from "@/lib/player-browse-stats"
import { getRelevantStats, type StatCell } from "@/components/marketplace/relevant-stats"
import type { SortKey } from "@/components/marketplace/sort-menu"

function tierLetter(rank: PlayerRank): string {
  return ({ "world-class": "T1", "elite": "T2", "first-team": "T3", "squad-player": "T4" } as const)[rank]
}

interface TopRatedPieceProps {
  player: Player
  sortBy: SortKey
  stats: PlayerBrowseStats | undefined
  onClick: () => void
  disabled?: boolean
}

export function TopRatedPiece({ player, sortBy, stats, onClick, disabled }: TopRatedPieceProps) {
  // Home tile renames the comp-derived cell from "Stat Points" /
  // "Match Points" to plain "Points" — at home we don't need the
  // disambiguation language the marketplace uses; users know they're
  // looking at the player's points for whatever axis is selected.
  const cells: StatCell[] = getRelevantStats(sortBy, player.position, player.subPosition, stats ?? EMPTY_BROWSE_STATS)
    .map((c) => (c.label === "Stat Points" || c.label === "Match Points") ? { ...c, label: "Points" } : c)
  const rankVar = `var(--rank-${player.rank.replace(/-/g, "")})`
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="relative flex-shrink-0 w-[150px] text-left disabled:opacity-50 hover:opacity-95 transition-opacity overflow-hidden"
      style={{
        background: `linear-gradient(180deg, color-mix(in srgb, ${rankVar} 14%, var(--card)) 0%, var(--card) 65%)`,
        border: `4px solid color-mix(in srgb, ${rankVar} 90%, transparent)`,
        boxShadow: `inset 0 0 0 2px color-mix(in srgb, ${rankVar} 32%, transparent), 4px 4px 0 var(--ink)`,
      }}
    >
      {/* Halftone overlay — borrowed from .tex-halftone, fine dot
          grid that reads as printed paper rather than flat web fill. */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none tex-halftone"
        style={{ opacity: 0.4 }}
      />

      {/* Top strip — tier letter chip + rank label. Same chrome
          language as the player card's top strip so the home rail
          reads as a sibling of the marketplace cards. */}
      <div
        className="relative flex items-center justify-between px-2.5 py-1.5"
        style={{
          background: "rgba(11,11,12,0.85)",
          borderBottom: `1px solid color-mix(in srgb, ${rankVar} 35%, transparent)`,
        }}
      >
        <div className="flex items-center gap-1.5">
          <span
            className="mono font-bold"
            style={{
              fontSize: 9,
              letterSpacing: "0.06em",
              padding: "1.5px 4px",
              background: rankVar,
              color: "var(--ink)",
            }}
          >
            {tierLetter(player.rank)}
          </span>
          <span
            className="mono"
            style={{
              fontSize: 8,
              fontWeight: 700,
              color: rankVar,
              letterSpacing: "0.16em",
              textTransform: "uppercase",
            }}
          >
            {RANK_LABELS[player.rank]}
          </span>
        </div>
      </div>

      {/* Corner registration marks — printed-card signature. */}
      {([
        { top: 6, left: 6 },
        { top: 6, right: 6 },
        { bottom: 6, left: 6 },
        { bottom: 6, right: 6 },
      ] as const).map((pos, i) => (
        <svg
          key={i}
          aria-hidden
          className="absolute pointer-events-none"
          style={{ ...pos, width: 7, height: 7, opacity: 0.45 }}
          viewBox="0 0 14 14"
        >
          <path d="M0 7 H14 M7 0 V14" stroke={rankVar} strokeWidth="0.7" />
          <circle cx="7" cy="7" r="2.5" fill="none" stroke={rankVar} strokeWidth="0.7" />
        </svg>
      ))}

      <div className="relative px-3 pt-2.5 pb-3">
        <div className="font-display uppercase text-[15px] leading-none truncate tracking-tight text-text-primary">
          {player.shortName || player.name}
        </div>
        <div
          className="mono uppercase text-[8.5px] tracking-[0.1em] truncate mt-1"
          style={{ color: `color-mix(in srgb, ${rankVar} 65%, var(--text-secondary))` }}
        >
          {player.nationalityCode} · {player.subPosition ?? player.position}
        </div>
        <div className="mt-3 space-y-1">
          {cells.map((cell, i) => (
            <TopRatedRow key={`${cell.label}-${i}`} cell={cell} />
          ))}
        </div>
      </div>
    </button>
  )
}

function TopRatedRow({ cell }: { cell: StatCell }) {
  const value = cell.value ?? 0
  const display = cell.decimals != null
    ? value.toFixed(cell.decimals)
    : value.toLocaleString()
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="mono uppercase text-[9px] text-muted tracking-[0.06em] truncate">
        {cell.label}
      </span>
      <span className="serif tab text-xs text-text-primary shrink-0">
        {display}
        {cell.suffix && <span className="text-[9px] text-muted ml-0.5">{cell.suffix}</span>}
      </span>
    </div>
  )
}
