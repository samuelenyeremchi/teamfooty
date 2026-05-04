"use client"

// Marketplace browse — player row with mini card + sort/position-
// relevant stat block (per design sketch). Mini card on the left,
// info column on the right (name → country/pos, floor, then 3
// stat rows with label-left / value-right).
//
// Collapsed row layout (matches sketch):
//   ┌───────────┐  KOLO MUANI                    $24
//   │ mini card │  France · FWD                3 listed
//   │           │  ───────────────────────────────────
//   │           │  Goals                              5
//   │           │  Assists                            6
//   └───────────┘  Points                            40
//
// The 3 stat rows are computed by getRelevantStats(sortBy, position,
// stats) — defaults vary per position when sorting by floor/rating;
// sort-driven views (goals / assists / defense / cards / etc.) re-
// pick what the user is actively sorting on.
//
// Expanded row: horizontally-scrolling stack of listing cards
// below the main row. Tap → CardDetailModal.
//
// 0-listings row: same layout, lower opacity, "No listings" copy.
// Tap → synthesised CardDetailModal preview.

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
  /** Per-player browse stats. Absent = renders all values as 0
   *  placeholders (pre-tournament + scaffold-field default). */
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

  const Body = (
    <>
      <MiniCard player={player} />
      <div className="flex-1 min-w-0">
        {/* Top row — name/position on the left, floor + listings count
            on the right. Floor cell shows "—" / "No listings" when
            the player has no active listings. */}
        <div className="flex items-start justify-between gap-2 mb-2">
          <NameBlock player={player} />
          <FloorCell floor={floor?.price} count={listings.length} />
        </div>
        {/* Stat rows — label left, value right. Always renders 3 rows
            so row heights stay consistent across sorts. */}
        <StatList cells={cells} />
      </div>
      <span className="shrink-0 text-muted self-center">
        {hasListings
          ? expanded
            ? <ChevronUp className="w-4 h-4" strokeWidth={2} />
            : <ChevronDown className="w-4 h-4" strokeWidth={2} />
          : null}
      </span>
    </>
  )

  if (!hasListings) {
    return (
      <button
        type="button"
        onClick={() => onPreviewClick(player)}
        className={cn(
          "w-full text-left flex items-start gap-3 px-4 py-3 transition-colors",
          "border-b border-border-subtle/50",
          "opacity-60 hover:opacity-80 hover:bg-foreground/5",
        )}
      >
        {Body}
      </button>
    )
  }

  return (
    <div className="border-b border-border-subtle/50">
      <button
        type="button"
        onClick={onToggle}
        className={cn(
          "w-full text-left flex items-start gap-3 px-4 py-3 transition-colors",
          "hover:bg-foreground/5",
          expanded && "bg-foreground/5",
        )}
        aria-expanded={expanded}
      >
        {Body}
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
// height. The outer wrapper is a transform container — `transform:
// scale()` on the inner div doesn't shrink the layout box, so the
// wrapper has an explicit width + height matching the post-scale
// dimensions.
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
    <div className="min-w-0 flex-1">
      <div className="text-foreground text-sm font-semibold truncate">
        {player.shortName || player.name}
      </div>
      <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted truncate mt-0.5">
        {player.nationalityCode} · {player.position} · <span className={rank.text}>{RANK_LABELS[player.rank]}</span>
      </div>
    </div>
  )
}

function FloorCell({ floor, count }: { floor: number | undefined; count: number }) {
  if (floor === undefined) {
    return (
      <div className="text-right shrink-0">
        <div className="text-muted text-sm leading-none">—</div>
        <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted/70 mt-1">
          No listings
        </div>
      </div>
    )
  }
  return (
    <div className="text-right shrink-0">
      <div className="serif tab text-base text-text-primary leading-none">${floor.toFixed(0)}</div>
      <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted mt-1">
        {count} listed
      </div>
    </div>
  )
}

// Stat rows — label left, value right. Null values render as `0`
// (pre-tournament default per spec) so the row always feels
// populated; once real match data lands the 0s become real numbers.
function StatList({ cells }: { cells: StatCellShape[] }) {
  return (
    <div className="space-y-0.5">
      {cells.map((cell, i) => (
        <StatRow key={`${cell.label}-${i}`} cell={cell} />
      ))}
    </div>
  )
}

function StatRow({ cell }: { cell: StatCellShape }) {
  const value = cell.value ?? 0
  const display = cell.decimals != null
    ? value.toFixed(cell.decimals)
    : value.toLocaleString()
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="mono uppercase text-[10px] tracking-[0.06em] text-muted truncate">
        {cell.label}
      </span>
      <span className="serif tab text-xs text-text-primary shrink-0">
        {display}
        {cell.suffix && <span className="text-[10px] text-muted ml-0.5">{cell.suffix}</span>}
      </span>
    </div>
  )
}

