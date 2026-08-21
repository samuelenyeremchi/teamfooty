"use client"

// Marketplace browse — player row with mini card + sort/position-
// relevant stat block (per design sketch).
//
// Layout:
//   ┌───────────┐  KOLO MUANI                    $24
//   │ mini card │  France · FWD                1 listed
//   │ (LISTED   │  ───────────────────────────────────
//   │  band on  │  Goals                              5
//   │  listed)  │  Assists                            6
//   └───────────┘  Points                            40
//
// Tap → opens the card detail modal directly. Listed rows pass the
// floor listing; no-listings rows pass a synthesised preview. The
// previous inline-expand affordance was retired — the LISTED band
// on the mini card carries the for-sale signal, and the modal is
// the single surface for buy / offer / barter actions.

import { PlayerCardComponent } from "@/components/ui/player-card"
import { type Player, RANK_COLORS, RANK_LABELS } from "@/types"
import type { ListingData } from "@/lib/marketplace"
import type { PlayerBrowseStats } from "@/lib/player-browse-stats"
import { EMPTY_BROWSE_STATS } from "@/lib/player-browse-stats"
import { getRelevantStats, type StatCell as StatCellShape } from "./relevant-stats"
import type { SortKey } from "./sort-menu"
import { cn, formatUsdg } from "@/lib/utils"

interface PlayerRowProps {
  player: Player
  /** All listings for this player. Empty array = no listings. */
  listings: ListingData[]
  /** Per-player browse stats. Absent = renders all values as 0
   *  placeholders. */
  stats?: PlayerBrowseStats
  /** Current marketplace sort axis — drives which 3 stats render. */
  sortBy: SortKey
  /** Tap handler for listed rows — receives the floor listing. */
  onListingClick: (listing: ListingData) => void
  /** Tap handler for 0-listings rows — opens a synthesised modal
   *  preview of the player. */
  onPreviewClick: (player: Player) => void
}

export function MarketPlayerRow({
  player, listings, stats, sortBy, onListingClick, onPreviewClick,
}: PlayerRowProps) {
  const hasListings = listings.length > 0
  const sortedListings = hasListings
    ? [...listings].sort((a, b) => a.price - b.price)
    : []
  const floor = hasListings ? sortedListings[0] : null
  const cells = getRelevantStats(sortBy, player.position, player.subPosition, stats ?? EMPTY_BROWSE_STATS)

  const handleClick = () => {
    if (hasListings && floor) onListingClick(floor)
    else onPreviewClick(player)
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className={cn(
        "w-full text-left flex items-start gap-3 px-4 py-3 transition-colors",
        "border-b border-border-subtle/50",
        hasListings ? "hover:bg-foreground/5" : "opacity-60 hover:opacity-80 hover:bg-foreground/5",
      )}
    >
      <MiniCard player={player} floorPrice={floor?.price} />
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2 mb-2">
          <NameBlock player={player} />
          <FloorCell floor={floor?.price} count={listings.length} />
        </div>
        <StatList cells={cells} />
      </div>
    </button>
  )
}

// Mini card — natural sm-size player card scaled into the row. The
// sm card's natural width is 96px; we scale 0.85× → 82-px wide so
// the card's height (~115px) matches the 4 stat rows + name block
// stacked beside it. Override `sm:w-24` to neutralise the size="sm"
// preset's `sm:w-28` desktop growth — without it the card would
// jump to 112×156 at ≥640px, overflow the 82×115 slot, and clip
// the leading character of the stats column to its right.
// When the player has a live listing we forward the floor price
// into the card so its built-in LISTED diagonal banner renders
// directly on the thumbnail.
function MiniCard({ player, floorPrice }: { player: Player; floorPrice: number | undefined }) {
  return (
    <div className="shrink-0" style={{ width: 82, height: 115 }}>
      <div style={{ transformOrigin: "top left", transform: "scale(0.85)" }}>
        <PlayerCardComponent
          player={player}
          size="sm"
          className="sm:w-24"
          showPrice={floorPrice !== undefined}
          price={floorPrice}
        />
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
        {player.club ?? player.nationalityCode} · {player.subPosition ?? player.position} · <span className={rank.text}>{RANK_LABELS[player.rank]}</span>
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
      <div className="serif tab text-base text-text-primary leading-none">{formatUsdg(floor, { compact: true })}</div>
      <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted mt-1">
        {count} listed
      </div>
    </div>
  )
}

// Stat list — null values render as `0` (pre-tournament default per
// spec) so the row always feels populated; once real match data
// lands the 0s become real numbers.
//
// Layout flips by viewport:
//   Mobile (default): vertical stack with label-left / value-right.
//     Compact, fits the narrow row and reads top-down.
//   Desktop (lg+):    horizontal flex of label·value chips with a
//     dot separator. Avoids the giant label↔value gap a wide row
//     would otherwise create with justify-between, and reads as a
//     single stat strip beneath the name.
function StatList({ cells }: { cells: StatCellShape[] }) {
  return (
    <>
      <div className="space-y-0.5 lg:hidden">
        {cells.map((cell, i) => (
          <StatRowVertical key={`${cell.label}-${i}`} cell={cell} />
        ))}
      </div>
      <div className="hidden lg:flex flex-wrap items-baseline gap-x-3 gap-y-1">
        {cells.map((cell, i) => (
          <StatChipHorizontal key={`${cell.label}-${i}`} cell={cell} last={i === cells.length - 1} />
        ))}
      </div>
    </>
  )
}

function StatRowVertical({ cell }: { cell: StatCellShape }) {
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

function StatChipHorizontal({ cell, last }: { cell: StatCellShape; last: boolean }) {
  const value = cell.value ?? 0
  const display = cell.decimals != null
    ? value.toFixed(cell.decimals)
    : value.toLocaleString()
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="mono uppercase text-[10px] tracking-[0.06em] text-muted">
        {cell.label}
      </span>
      <span className="serif tab text-xs text-text-primary">
        {display}
        {cell.suffix && <span className="text-[10px] text-muted ml-0.5">{cell.suffix}</span>}
      </span>
      {!last && <span className="text-muted/40 text-[10px] ml-1.5" aria-hidden>·</span>}
    </span>
  )
}


