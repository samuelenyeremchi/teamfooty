"use client"

// Marketplace browse — player row with mini card + 3 sort/position-
// relevant stat cells (per design sketch). Replaces the previous
// avatar + last-round-points layout.
//
// Collapsed row (current sketch):
//   [mini card] | name + nationality · position | floor + #listed
//                                                | [stat] [stat] [stat]
//
// The 3 stat cells are computed by getRelevantStats(sortBy,
// position, stats) — defaults vary per position when sorting by
// floor/rating; sort-driven views (goals / assists / defense /
// cards / etc.) re-pick the cells to surface what the user is
// actively sorting on.
//
// Expanded row: horizontally-scrolling stack of listing cards
// (price + mint number under each). Tap → CardDetailModal.
//
// 0-listings row: lower opacity, "No active listings" copy. Tap →
// synthesised CardDetailModal preview.

import { ChevronDown, ChevronUp } from "lucide-react"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { type Player, RANK_COLORS, RANK_LABELS } from "@/types"
import type { ListingData } from "@/lib/marketplace"
import type { PlayerBrowseStats } from "@/lib/player-browse-stats"
import { EMPTY_BROWSE_STATS } from "@/lib/player-browse-stats"
import { getRelevantStats, type StatCell as StatCellShape } from "./relevant-stats"
import type { SortKey } from "./sort-menu"
import { cn } from "@/lib/utils"

interface PlayerRowProps {
  player: Player
  /** All listings for this player. Empty array = no listings — render
   *  the no-listings state. */
  listings: ListingData[]
  /** Per-player browse stats. Absent = renders all cells as "—". */
  stats?: PlayerBrowseStats
  /** Current marketplace sort axis — drives which 3 stats render. */
  sortBy: SortKey
  expanded: boolean
  onToggle: () => void
  onListingClick: (listing: ListingData) => void
  /** When 0 listings: tap-row delegates to a synthesised modal preview
   *  (per design spec). Caller wires it via dashboard.tsx:openPlayerFloor
   *  pattern. */
  onPreviewClick: (player: Player) => void
}

export function MarketPlayerRow({
  player, listings, stats, sortBy, expanded, onToggle, onListingClick, onPreviewClick,
}: PlayerRowProps) {
  const hasListings = listings.length > 0
  const sortedListings = hasListings
    ? [...listings].sort((a, b) => a.price - b.price)
    : []
  const floor = hasListings ? sortedListings[0] : null
  const cells = getRelevantStats(sortBy, player.position, stats ?? EMPTY_BROWSE_STATS)

  if (!hasListings) {
    return (
      <button
        type="button"
        onClick={() => onPreviewClick(player)}
        className={cn(
          "w-full text-left flex items-center gap-3 px-4 py-3 transition-colors",
          "border-b border-border-subtle/50",
          "opacity-60 hover:opacity-80 hover:bg-foreground/5",
        )}
      >
        <MiniCard player={player} />
        <NameBlock player={player} />
        <div className="text-right shrink-0 w-16 sm:w-20">
          <div className="text-muted text-sm">—</div>
          <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted/70">
            No listings
          </div>
        </div>
        <StatGrid cells={cells} dim />
      </button>
    )
  }

  return (
    <div className="border-b border-border-subtle/50">
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          "w-full text-left flex items-center gap-3 px-4 py-3 transition-colors",
          "hover:bg-foreground/5",
          expanded && "bg-foreground/5",
        )}
        aria-expanded={expanded}
      >
        <MiniCard player={player} />
        <NameBlock player={player} />
        <div className="text-right shrink-0 w-16 sm:w-20">
          <div className="serif tab text-base text-text-primary">${floor!.price.toFixed(0)}</div>
          <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted">
            {listings.length} listed
          </div>
        </div>
        <StatGrid cells={cells} />
        <span className="shrink-0 text-muted">
          {expanded
            ? <ChevronUp className="w-4 h-4" strokeWidth={2} />
            : <ChevronDown className="w-4 h-4" strokeWidth={2} />}
        </span>
      </button>

      {expanded && (
        <div className="px-4 pb-3">
          <div className="flex gap-3 overflow-x-auto pb-1 -mx-4 px-4">
            {sortedListings.map((listing) => (
              <button
                key={listing.cardId}
                type="button"
                onClick={(e) => { e.stopPropagation(); onListingClick(listing) }}
                className="shrink-0 flex flex-col items-center gap-1 hover:scale-105 transition-transform"
              >
                <PlayerCardComponent
                  player={listing.card.player}
                  card={listing.card}
                  size="sm"
                  showPrice
                  price={listing.price}
                />
                <div className="text-center">
                  <div className="mono text-[9px] text-muted tracking-[0.06em]">
                    Mint #{listing.card.mintNumber}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// Mini card — natural sm-size player card scaled into the row.
// The card's natural aspect (63:88) at sm gives a 96-px-wide thumb;
// we scale it 0.665× so it lands at 64×89 and the row hugs that
// height (~95px row height total once py-3 padding is added). The
// outer wrapper is a transform container — `transform: scale()` on
// the inner div doesn't shrink the layout box, so the wrapper has
// an explicit width + height matching the post-scale dimensions.
function MiniCard({ player }: { player: Player }) {
  return (
    <div className="shrink-0" style={{ width: 64, height: 89 }}>
      <div style={{ transformOrigin: "top left", transform: "scale(0.665)" }}>
        <PlayerCardComponent player={player} size="sm" />
      </div>
    </div>
  )
}

function NameBlock({ player }: { player: Player }) {
  const rank = RANK_COLORS[player.rank]
  return (
    <div className="flex-1 min-w-0">
      <div className="text-foreground text-sm font-semibold truncate">
        {player.shortName || player.name}
      </div>
      <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted truncate">
        {player.nationalityCode} · {player.position} · <span className={rank.text}>{RANK_LABELS[player.rank]}</span>
      </div>
    </div>
  )
}

// 3-stat grid sitting to the right of the floor cell. Hidden on the
// narrowest mobile widths so the row doesn't break — at sm+ it fits
// alongside the floor + chevron.
function StatGrid({ cells, dim = false }: { cells: StatCellShape[]; dim?: boolean }) {
  return (
    <div className={cn("hidden sm:grid grid-cols-3 gap-2 shrink-0", dim && "opacity-60")}>
      {cells.map((cell, i) => (
        <StatCell key={`${cell.label}-${i}`} cell={cell} />
      ))}
    </div>
  )
}

function StatCell({ cell }: { cell: StatCellShape }) {
  const display = cell.value == null
    ? "—"
    : cell.decimals != null
      ? cell.value.toFixed(cell.decimals)
      : cell.value.toLocaleString()
  return (
    <div className="text-right w-14 md:w-16">
      <div className="serif tab text-sm text-text-primary leading-none">
        {display}
        {cell.suffix && cell.value != null && (
          <span className="text-[10px] text-muted ml-0.5">{cell.suffix}</span>
        )}
      </div>
      <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted/80 mt-1 truncate">
        {cell.label}
      </div>
    </div>
  )
}
