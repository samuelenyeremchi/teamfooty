"use client"

import { useState } from "react"
import { Player, PlayerCard, Position, Rarity } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { CardDetailModal } from "@/components/ui/card-detail-modal"
import { usePrizePool } from "@/lib/use-prize-pool"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ALL_PLAYERS } from "@/data/players"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"

interface Listing {
  id: string
  card: PlayerCard
  seller: string
  price: number
  listedAt: Date
}

// Generate mock marketplace listings
function generateListings(): Listing[] {
  return ALL_PLAYERS
    .filter((_, i) => i % 2 === 0) // ~80 listings
    .map((player, i) => ({
      id: `listing-${i}`,
      card: {
        id: `market-card-${i}`,
        playerId: player.id,
        player,
        mintNumber: Math.floor(Math.random() * (player.maxSupply === 99999 ? 5000 : player.maxSupply)) + 1,
        ownerId: `seller-${i}`,
        isListed: true,
        listPrice: player.rarity === "elite"
          ? Math.round((15 + Math.random() * 85) * 100) / 100
          : player.rarity === "standard"
          ? Math.round((2 + Math.random() * 18) * 100) / 100
          : Math.round((0.1 + Math.random() * 2) * 100) / 100,
        acquiredAt: new Date(),
      },
      seller: ["FootyFan", "GoalKing", "EliteTrader", "PackLuck", "SquadBoss", "CardShark", "TopBins", "MidMaestro", "WallBreaker", "NetFinder"][i % 10] + (i > 9 ? Math.floor(i / 10) : ""),
      price: 0, // set below
      listedAt: new Date(Date.now() - Math.random() * 86400000 * 7),
    }))
    .map((l) => ({ ...l, price: l.card.listPrice || 1 }))
    .sort((a, b) => b.price - a.price)
}

const allListings = generateListings()

type SortBy = "price-high" | "price-low" | "rating" | "recent"

export function Marketplace() {
  const [search, setSearch] = useState("")
  const [posFilter, setPosFilter] = useState<Position | "ALL">("ALL")
  const [rarityFilter, setRarityFilter] = useState<Rarity | "ALL">("ALL")
  const [sortBy, setSortBy] = useState<SortBy>("price-high")
  const { balance: prizePoolBalance } = usePrizePool()
  const [selectedListing, setSelectedListing] = useState<Listing | null>(null)
  const { isAuthenticated } = useAuth()
  const { cards } = useAppStore()

  // Tab: browse vs my listings
  const [tab, setTab] = useState<"browse" | "my-cards">("browse")

  let filtered = allListings.filter((l) => {
    if (search && !l.card.player.name.toLowerCase().includes(search.toLowerCase()) &&
        !l.card.player.nationality.toLowerCase().includes(search.toLowerCase())) return false
    if (posFilter !== "ALL" && l.card.player.position !== posFilter) return false
    if (rarityFilter !== "ALL" && l.card.player.rarity !== rarityFilter) return false
    return true
  })

  filtered.sort((a, b) => {
    switch (sortBy) {
      case "price-high": return b.price - a.price
      case "price-low": return a.price - b.price
      case "rating": return b.card.player.rating - a.card.player.rating
      case "recent": return b.listedAt.getTime() - a.listedAt.getTime()
      default: return 0
    }
  })

  const trending = allListings
    .filter((l) => l.card.player.rarity === "elite")
    .slice(0, 6)

  return (
    <div className="max-w-7xl mx-auto p-4">
      {/* Header */}
      <div className="mb-6">
        <h2 className="text-3xl font-black text-white mb-2">Marketplace</h2>
        <p className="text-muted">Buy and sell player cards. 5% of every trade funds the prize pool.</p>
      </div>

      {/* Prize pool + stats banner */}
      <div className="bg-gradient-to-r from-primary/10 to-accent/10 border border-primary/20 rounded-2xl p-4 mb-6 flex items-center justify-between">
        <div>
          <p className="text-primary text-sm font-medium">Every trade grows the prize pool</p>
          <p className="text-white font-black text-2xl">${prizePoolBalance}</p>
        </div>
        <div className="text-right text-muted text-sm">
          <p>{allListings.length} listings</p>
          <p>5% fee per trade</p>
        </div>
      </div>

      {/* Tabs: Browse / My Cards */}
      <div className="flex gap-1 bg-card border border-card-border rounded-xl p-1 mb-6">
        <button
          onClick={() => setTab("browse")}
          className={cn(
            "flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all",
            tab === "browse" ? "bg-primary text-white" : "text-muted hover:text-white"
          )}
        >
          Browse
        </button>
        <button
          onClick={() => setTab("my-cards")}
          className={cn(
            "flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all",
            tab === "my-cards" ? "bg-primary text-white" : "text-muted hover:text-white"
          )}
        >
          My Cards ({cards.length})
        </button>
      </div>

      {tab === "my-cards" ? (
        // My Cards tab — list your own cards
        <div>
          {cards.length === 0 ? (
            <div className="text-center py-16">
              <p className="text-muted text-lg mb-2">No cards yet</p>
              <p className="text-muted text-sm mb-6">Claim your free pack to get player cards.</p>
              <Button onClick={() => window.location.href = "/pack"}>Claim Pack</Button>
            </div>
          ) : (
            <div>
              <p className="text-muted text-sm mb-4">Click a card to list it for sale</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                {cards.map((card) => (
                  <div key={card.id} className="group">
                    <PlayerCardComponent
                      player={card.player}
                      card={card}
                      size="sm"
                      onClick={() => setSelectedListing({
                        id: card.id,
                        card,
                        seller: "You",
                        price: 0,
                        listedAt: new Date(),
                      })}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        // Browse tab
        <>
          {/* Trending */}
          <div className="mb-6">
            <h3 className="text-lg font-bold text-white mb-3">Trending</h3>
            <div className="flex gap-3 overflow-x-auto pb-2">
              {trending.map((listing) => (
                <div key={listing.id} className="flex-shrink-0">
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

          {/* Filters */}
          <div className="bg-card border border-card-border rounded-2xl p-4 mb-6 overflow-x-auto">
            <div className="flex flex-col sm:flex-row gap-3 min-w-0">
              <input
                type="text"
                placeholder="Search players, teams..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="flex-1 bg-background border border-card-border rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-muted focus:outline-none focus:border-primary transition-colors"
              />

              <div className="flex gap-1">
                {(["ALL", "GK", "DEF", "MID", "FWD"] as const).map((pos) => (
                  <button
                    key={pos}
                    onClick={() => setPosFilter(pos)}
                    className={cn(
                      "px-3 py-2 rounded-lg text-xs font-bold transition-colors",
                      posFilter === pos ? "bg-primary text-white" : "bg-white/5 text-muted hover:bg-white/10"
                    )}
                  >
                    {pos}
                  </button>
                ))}
              </div>

              <div className="flex gap-1">
                {(["ALL", "elite", "standard", "common"] as const).map((r) => (
                  <button
                    key={r}
                    onClick={() => setRarityFilter(r)}
                    className={cn(
                      "px-3 py-2 rounded-lg text-xs font-bold capitalize transition-colors",
                      rarityFilter === r
                        ? r === "elite" ? "bg-yellow-500 text-black"
                        : r === "standard" ? "bg-slate-400 text-black"
                        : r === "common" ? "bg-orange-700 text-white"
                        : "bg-primary text-white"
                        : "bg-white/5 text-muted hover:bg-white/10"
                    )}
                  >
                    {r === "ALL" ? "All" : r}
                  </button>
                ))}
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortBy)}
                className="bg-background border border-card-border rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-primary"
              >
                <option value="price-high">Price: High to Low</option>
                <option value="price-low">Price: Low to High</option>
                <option value="rating">Rating</option>
                <option value="recent">Recently Listed</option>
              </select>
            </div>
          </div>

          <p className="text-muted text-sm mb-4">{filtered.length} results</p>

          {/* Listings grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-4">
            {filtered.slice(0, 36).map((listing) => (
              <div key={listing.id} className="group">
                <PlayerCardComponent
                  player={listing.card.player}
                  card={listing.card}
                  size="sm"
                  showPrice
                  price={listing.price}
                  onClick={() => setSelectedListing(listing)}
                />
                <div className="mt-2 text-center opacity-0 group-hover:opacity-100 transition-opacity">
                  <Button size="sm" className="w-full text-xs">
                    Buy ${listing.price.toFixed(2)}
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {filtered.length === 0 && (
            <div className="text-center py-16">
              <p className="text-muted text-lg">No listings found</p>
              <p className="text-muted text-sm mt-1">Try adjusting your filters</p>
            </div>
          )}
        </>
      )}

      {/* Card detail modal */}
      {selectedListing && (
        <CardDetailModal
          card={selectedListing.card}
          onClose={() => setSelectedListing(null)}
          isOwned={selectedListing.seller === "You"}
          listingPrice={selectedListing.seller !== "You" ? selectedListing.price : undefined}
          sellerName={selectedListing.seller !== "You" ? selectedListing.seller : undefined}
        />
      )}
    </div>
  )
}
