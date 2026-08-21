"use client"

// Browse tab — the marketplace's default view. A trending strip
// across the top, then a search + sort + filter row, then the
// player-row list (with a "Load more" tail if filters yield more
// than the visible window).
//
// Owns the heavy filtering / sorting work itself (the rows are
// derived from the raw listings + every filter input). Rendering
// state lives upstream so deep-links (?q=, ?sort=, ?pos=, ?rarity=,
// ?listed=) keep round-tripping through the URL.

import { Search, Store } from "lucide-react"
import { ALL_PLAYERS } from "@/data/players"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { cn, matchesSearch } from "@/lib/utils"
import { type PlayerBrowseStats, EMPTY_BROWSE_STATS } from "@/lib/player-browse-stats"
import type { Position, PlayerRank } from "@/types"
import { RANK_ORDER } from "@/types"
import type { ListingData } from "@/lib/marketplace"
import { SortMenu, getSortLabel, type SortKey } from "./sort-menu"
import { MarketPlayerRow } from "./player-row"
import { getCompPointsForSort } from "./relevant-stats"

interface BrowseTabProps {
  listings: ListingData[]
  isLoading: boolean
  totalListings: number
  // Filter / sort state — lifted to the parent so URL params stay
  // the source of truth.
  search: string
  setSearch: (s: string) => void
  posFilter: Position | "ALL"
  setPosFilter: (p: Position | "ALL") => void
  rarityFilter: PlayerRank | "ALL"
  setRarityFilter: (r: PlayerRank | "ALL") => void
  sortBy: SortKey
  setSortBy: (s: SortKey) => void
  listedOnly: boolean
  setListedOnly: (next: boolean | ((prev: boolean) => boolean)) => void
  // Load-more pagination — also lifted so it survives tab switches.
  displayCount: number
  setDisplayCount: (next: number | ((prev: number) => number)) => void
  // Per-player browse stats keyed by player.id. Used by both the row
  // (3 stat cells) and the comp-points sort.
  playerStats: Record<string, PlayerBrowseStats>
  // Modal openers
  setSelectedListing: (l: ListingData) => void
  setPreviewListing: (l: ListingData) => void
  // Empty-state CTA: switch to "my-cards" tab.
  onSwitchToMyCards: () => void
}

export function BrowseTab({
  listings, isLoading, totalListings,
  search, setSearch,
  posFilter, setPosFilter,
  rarityFilter, setRarityFilter,
  sortBy, setSortBy,
  listedOnly, setListedOnly,
  displayCount, setDisplayCount,
  playerStats,
  setSelectedListing, setPreviewListing,
  onSwitchToMyCards,
}: BrowseTabProps) {
  // Apply client-side filters
  const filtered = listings.filter((l) => {
    if (search && !matchesSearch(l.card.player.name, search) &&
        !matchesSearch(l.card.player.shortName, search) &&
        !matchesSearch(l.card.player.nationality, search) &&
        // Club too. Typing "Arsenal" or "Bayern" returned nothing,
        // which in a club game is the first thing anyone tries.
        !matchesSearch(l.card.player.club ?? "", search)) return false
    if (posFilter !== "ALL" && l.card.player.position !== posFilter) return false
    if (rarityFilter !== "ALL" && l.card.player.rank !== rarityFilter) return false
    return true
  })

  // Group by player so the row list shows one entry per WC player
  // even when multiple sellers list copies.
  const groupedListings = (() => {
    const byPlayer = new Map<string, ListingData[]>()
    for (const l of filtered) {
      const arr = byPlayer.get(l.playerId) || []
      arr.push(l); byPlayer.set(l.playerId, arr)
    }
    return byPlayer
  })()

  // Trending strip — top World Class listings. Pre-filter so the
  // strip stays static across search / filter changes.
  const trending = listings
    .filter((l) => l.card.player.rank === "world-class")
    .slice(0, 6)

  return (
    <>
      {/* Trending */}
      <div className="mb-6">
        <h3 className="text-lg font-bold text-foreground mb-3">Trending</h3>
        <div className="flex gap-3 overflow-x-auto pb-2">
          {trending.map((listing) => (
            <div key={listing.cardId} className="flex-shrink-0">
              <PlayerCardComponent
                player={listing.card.player}
                card={listing.card}
                size="sm"
                showPrice
                price={listing.price}
                onClick={() => setSelectedListing(listing)}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Filters — Stadium DNA in three stacked rows.
          1. Search row: ink-raised input with mono-uppercase
             placeholder + leading Search glyph, sort select
             pulled to the right as the same chip family.
          2. Position row: 5-col grid (ALL/GK/DEF/MID/FWD).
          3. Player-category row: 5-col grid (ALL/WC/Elite/1st/
             Squad).
          Both pill rows share the same grid template so every
          chip is uniform in width. Active state forces ink-black
          via inline style so it can't be overridden by the
          global text-foreground inheritance. */}
      <div className="mb-5 space-y-2.5">
        {/* Search row */}
        <div className="flex gap-2">
          <div className="flex-1 flex items-center gap-2.5 px-3 h-10 border border-border-soft bg-surface-raised">
            <Search className="w-4 h-4 text-muted flex-shrink-0" strokeWidth={1.75} />
            <input
              type="text"
              placeholder={`Search ${totalListings.toLocaleString()} listings...`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="flex-1 min-w-0 bg-transparent text-foreground text-sm placeholder:font-mono placeholder:uppercase placeholder:text-[11px] placeholder:tracking-[0.14em] placeholder:text-muted focus:outline-none"
            />
          </div>
          <SortMenu
            value={sortBy}
            onChange={(next) => setSortBy(next)}
          />
        </div>

        {/* Sort hint — shows the current sort axis with a one-tap
            clear when it differs from the default. Helps users who
            applied a deep-stack sort (Goals · Cristiano's, etc.)
            remember what's active when they scroll. */}
        {sortBy !== "rating-high" && (
          <div className="flex items-center gap-2 text-[11px] mono uppercase tracking-[0.06em] text-muted">
            <span>Sorted by</span>
            <span className="text-text-primary">{getSortLabel(sortBy)}</span>
            <button
              type="button"
              onClick={() => setSortBy("rating-high")}
              className="ml-auto text-[11px] hover:text-text-primary transition-colors"
              aria-label="Clear sort"
            >
              Clear
            </button>
          </div>
        )}

        {/* Position grid — uniform widths via 5-col grid. */}
        <div className="grid grid-cols-5 gap-1.5">
          {(["ALL", "GK", "DEF", "MID", "FWD"] as const).map((pos) => {
            const active = posFilter === pos
            return (
              <button
                key={pos}
                onClick={() => setPosFilter(pos)}
                className={cn(
                  "mono uppercase text-[11px] tracking-[0.12em] font-bold px-2 py-2 border transition-colors text-center",
                  active
                    ? "bg-paper border-paper"
                    : "border-border-soft text-muted hover:text-foreground",
                )}
                style={active ? { color: "var(--ink)" } : undefined}
              >
                {pos}
              </button>
            )
          })}
        </div>

        {/* Player-category grid — same template as position so the
            pill widths line up exactly. Short labels avoid the
            truncation that "World Class" / "Squad Player" would
            otherwise cause inside narrow cells. */}
        <div className="grid grid-cols-5 gap-1.5">
          {([
            { key: "ALL" as const,           label: "ALL" },
            { key: "world-class" as const,   label: "WC" },
            { key: "elite" as const,         label: "Elite" },
            { key: "first-team" as const,    label: "1st" },
            { key: "squad-player" as const,  label: "Squad" },
          ]).map(({ key, label }) => {
            const active = rarityFilter === key
            return (
              <button
                key={key}
                onClick={() => setRarityFilter(key)}
                className={cn(
                  "mono uppercase text-[11px] tracking-[0.12em] font-bold px-2 py-2 border transition-colors text-center",
                  active
                    ? "bg-paper border-paper"
                    : "border-border-soft text-muted hover:text-foreground",
                )}
                style={active ? { color: "var(--ink)" } : undefined}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {isLoading ? (
        <>
          <Skeleton className="h-4 w-24 mb-4" />
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="aspect-[3/4] w-full rounded-xl" />
                <Skeleton className="h-3 w-3/4 mx-auto" />
                <Skeleton className="h-3 w-1/2 mx-auto" />
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          {(() => {
            // Player-row pattern (design spec round 2 §6). Build a
            // unified row list across ALL_PLAYERS so 0-listings
            // players render too. Apply the same search / position /
            // rank filters as before; "Listed only" toggle hides the
            // 0-listings rows when on.
            const candidatePlayers = ALL_PLAYERS.filter((p) => {
              if (search) {
                if (
                  !matchesSearch(p.shortName, search) &&
                  !matchesSearch(p.name, search) &&
                  !matchesSearch(p.nationality, search) &&
                  !matchesSearch(p.club ?? "", search)
                ) return false
              }
              if (posFilter !== "ALL" && p.position !== posFilter) return false
              if (rarityFilter !== "ALL" && p.rank !== rarityFilter) return false
              return true
            })
            const rows = candidatePlayers
              .filter((p) => !listedOnly || groupedListings.has(p.id))
              .map((p) => ({
                player: p,
                listings: (groupedListings.get(p.id) ?? []).slice().sort((a, b) => a.price - b.price),
              }))
            // Sort. Floor sorts always push unlisted rows to the
            // bottom (regardless of low/high direction) — for "low"
            // they'd otherwise sort first because they read as
            // POSITIVE_INFINITY; for "high" they'd sort first as
            // INFINITY-greater-than-anything. Stat sorts read
            // null values as 0 so pre-tournament rows tie at the
            // bottom of descending lists.
            const statsFor = (id: string): PlayerBrowseStats =>
              playerStats[id] ?? EMPTY_BROWSE_STATS
            const matchPoints = (id: string): number => {
              const v = statsFor(id).points
              return v == null ? 0 : Number(v)
            }
            rows.sort((a, b) => {
              const aHas = a.listings.length > 0
              const bHas = b.listings.length > 0
              switch (sortBy) {
                case "floor-low": {
                  if (!aHas && !bHas) return 0
                  if (!aHas) return 1
                  if (!bHas) return -1
                  return a.listings[0].price - b.listings[0].price
                }
                case "floor-high": {
                  if (!aHas && !bHas) return 0
                  if (!aHas) return 1
                  if (!bHas) return -1
                  return b.listings[0].price - a.listings[0].price
                }
                case "rating-high":
                  return RANK_ORDER[b.player.rank] - RANK_ORDER[a.player.rank]
                case "rating-low":
                  return RANK_ORDER[a.player.rank] - RANK_ORDER[b.player.rank]
                case "points-all":
                case "points-last-round":
                  // "Match Points" sort — total fantasy points
                  // accumulated this tournament.
                  return matchPoints(b.player.id) - matchPoints(a.player.id)
                // All stat sorts now sort by their corresponding
                // comp's points (Cristiano's for goals, Lionel's
                // for assists, etc.) via getCompPointsForSort —
                // matches the 4th "Points" cell shown in the row.
                // High → low, so the player with the most comp
                // points sits on top.
                case "goals-all":
                case "goals-last-round":
                case "assists-all":
                case "assists-last-round":
                case "saves-all":
                case "saves-last-round":
                case "defense-all":
                case "defense-last-round":
                case "cards-all":
                case "cards-last-round":
                  return getCompPointsForSort(sortBy, statsFor(b.player.id))
                    - getCompPointsForSort(sortBy, statsFor(a.player.id))
                default:
                  return 0
              }
            })
            const visible = rows.slice(0, displayCount)
            return (
              <>
                <div className="flex items-center justify-between gap-3 mb-3">
                  <p className="mono uppercase text-[11px] text-muted tracking-[0.14em]">
                    {rows.length} player{rows.length !== 1 ? "s" : ""} · {filtered.length} listing{filtered.length !== 1 ? "s" : ""}
                  </p>
                  <button
                    type="button"
                    onClick={() => setListedOnly((v: boolean) => !v)}
                    role="switch"
                    aria-checked={listedOnly}
                    className={cn(
                      "inline-flex items-center gap-1.5 mono uppercase text-[10px] tracking-[0.06em] font-semibold",
                      "px-3 py-1.5 rounded-md border transition-colors",
                      listedOnly
                        ? "border-primary/40 bg-primary/10 text-primary"
                        : "border-border-subtle text-muted hover:text-text-primary",
                    )}
                  >
                    <span
                      className={cn(
                        "w-2 h-2 rounded-full",
                        listedOnly ? "bg-primary" : "bg-muted/40",
                      )}
                    />
                    Listed only
                  </button>
                </div>

                <div className={cn(
                  "-mx-5 md:-mx-10 border-y border-border-subtle bg-surface-base",
                  // Desktop: stack rows into a multi-col grid so each
                  // row stays denser instead of spreading labels and
                  // values across a 700+px-wide row. 2 cols on lg
                  // (~1024px), 3 cols on 2xl (~1536px). Vertical
                  // separators via per-cell border-r — the grid's
                  // column rule. Rows still render their own
                  // border-b for horizontal divider.
                  "lg:grid lg:grid-cols-2 lg:[&>*:not(:nth-child(2n))]:border-r lg:[&>*:not(:nth-child(2n))]:border-border-subtle/50",
                  "2xl:grid-cols-3 2xl:[&>*]:border-r 2xl:[&>*]:border-border-subtle/50 2xl:[&>*:nth-child(3n)]:border-r-0",
                )}>
                  {visible.map(({ player, listings: rowListings }) => (
                    <MarketPlayerRow
                      key={player.id}
                      player={player}
                      listings={rowListings}
                      stats={playerStats[player.id]}
                      sortBy={sortBy}
                      onListingClick={setSelectedListing}
                      onPreviewClick={(p) => {
                        // Synthesised preview per spec — modal renders
                        // face/stats/bio normally with no listing.
                        setPreviewListing({
                          cardId: `preview:${p.id}`,
                          playerId: p.id,
                          sellerId: "",
                          sellerName: "",
                          price: 0,
                          mintNumber: 0,
                          offerCount: 0,
                          highestOffer: null,
                          listExpiresAt: null,
                          card: {
                            id: `preview:${p.id}`,
                            playerId: p.id,
                            player: p,
                            mintNumber: 0,
                            ownerId: "",
                            isListed: false,
                            acquiredAt: new Date(),
                          },
                        })
                      }}
                    />
                  ))}
                </div>

                {rows.length > displayCount && (
                  <div className="mt-6 text-center">
                    <Button
                      variant="outline"
                      onClick={() => setDisplayCount((n: number) => n + 36)}
                    >
                      Load more ({rows.length - displayCount} remaining)
                    </Button>
                  </div>
                )}
              </>
            )
          })()}

          {filtered.length === 0 && listings.length === 0 && (
            <EmptyState
              icon={<Store />}
              title="Nobody's listed yet"
              description="Be first. Head to My Cards, pick one, set a price — you set the floor."
              action={
                <Button variant="outline" size="sm" onClick={onSwitchToMyCards}>
                  Go to my cards
                </Button>
              }
            />
          )}
          {filtered.length === 0 && listings.length > 0 && (
            <EmptyState
              icon={<Search />}
              title="No listings match your filters"
              description="Try widening your search or clearing the position / rank filters."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => { setSearch(""); setPosFilter("ALL"); setRarityFilter("ALL") }}
                >
                  Clear filters
                </Button>
              }
            />
          )}
        </>
      )}
    </>
  )
}
