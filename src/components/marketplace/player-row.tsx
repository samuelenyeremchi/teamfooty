"use client"

// Marketplace browse — player-row with inline-expand listings stack.
//
// Per design spec round 2 §6. Replaces the prior pattern of mobile
// list + desktop card grid with one unified row that scales across
// breakpoints.
//
// Collapsed row: avatar + name/nation/pos/rank + Floor + listings
// count + Last-round pts + chevron.
//
// Expanded row: same header, plus a horizontally-scrolling stack
// of listing cards (price + mint number under each). Tap a card →
// existing CardDetailModal.
//
// 0-listings row: lower opacity, "No active listings" copy, no
// expand affordance. Tap → synthesised CardDetailModal preview.

import { ChevronDown, ChevronUp } from "lucide-react"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { type Player, RANK_COLORS, RANK_LABELS } from "@/types"
import type { ListingData } from "@/lib/marketplace"
import { cn } from "@/lib/utils"

interface PlayerRowProps {
  player: Player
  /** All listings for this player. Empty array = no listings — render
   *  the no-listings state. */
  listings: ListingData[]
  /** Last-round fantasy points (Vicente's-equivalent). Optional —
   *  pre-tournament data fallback shows "—". */
  lastRoundPoints?: number | null
  expanded: boolean
  onToggle: () => void
  onListingClick: (listing: ListingData) => void
  /** When 0 listings: tap-row delegates to a synthesised modal preview
   *  (per design spec). Caller wires it via dashboard.tsx:openPlayerFloor
   *  pattern. */
  onPreviewClick: (player: Player) => void
}

export function MarketPlayerRow({
  player, listings, lastRoundPoints, expanded, onToggle, onListingClick, onPreviewClick,
}: PlayerRowProps) {
  const hasListings = listings.length > 0
  const sortedListings = hasListings
    ? [...listings].sort((a, b) => a.price - b.price)
    : []
  const floor = hasListings ? sortedListings[0] : null
  const rankColor = RANK_COLORS[player.rank]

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
        <Avatar player={player} />
        <NameBlock player={player} />
        <div className="text-right shrink-0">
          <div className="text-muted text-sm">—</div>
          <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted/70">
            No active listings
          </div>
        </div>
        {lastRoundPoints != null && (
          <div className="text-right shrink-0 hidden md:block w-20">
            <div className="serif tab text-sm text-muted">{lastRoundPoints}</div>
            <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted/70">last rd</div>
          </div>
        )}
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
        <Avatar player={player} />
        <NameBlock player={player} />
        <div className="text-right shrink-0 w-20">
          <div className="serif tab text-base text-text-primary">${floor!.price.toFixed(0)}</div>
          <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted">
            {listings.length} listed
          </div>
        </div>
        {lastRoundPoints != null && (
          <div className="text-right shrink-0 hidden md:block w-20">
            <div className={cn("serif tab text-sm", lastRoundPoints > 0 ? rankColor.text : "text-muted")}>
              {lastRoundPoints}
            </div>
            <div className="mono uppercase text-[9px] tracking-[0.06em] text-muted/70">last rd</div>
          </div>
        )}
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
                />
                <div className="text-center">
                  <div className="serif tab text-sm text-text-primary leading-tight">
                    ${listing.price.toFixed(2)}
                  </div>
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

function Avatar({ player }: { player: Player }) {
  const rank = RANK_COLORS[player.rank]
  return (
    <div
      className={cn(
        "w-9 h-9 rounded-md border flex items-center justify-center shrink-0 mono tab text-xs font-bold",
        rank.text,
      )}
      style={{
        borderColor: `color-mix(in srgb, currentColor 35%, transparent)`,
        background: `color-mix(in srgb, currentColor 8%, transparent)`,
      }}
    >
      {player.rating}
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
