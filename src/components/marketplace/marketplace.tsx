"use client"

import { useState, useEffect } from "react"
import { PlayerCard, Position, Rarity } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { CardDetailModal } from "@/components/ui/card-detail-modal"
import { usePrizePool } from "@/lib/use-prize-pool"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ALL_PLAYERS } from "@/data/players"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { getActiveListings, getMarketplaceStats, ListingData } from "@/lib/marketplace"
import { supabase } from "@/lib/supabase"

// Generate mock listings as fallback when no real listings exist
function generateMockListings(): ListingData[] {
  return ALL_PLAYERS
    .filter((_, i) => i % 2 === 0)
    .map((player, i) => ({
      cardId: `mock-${i}`,
      playerId: player.id,
      sellerId: `seller-${i}`,
      sellerName: ["FootyFan", "GoalKing", "EliteTrader", "PackLuck", "SquadBoss", "CardShark", "TopBins", "MidMaestro"][i % 8],
      price: player.rarity === "elite"
        ? Math.round((15 + Math.random() * 85) * 100) / 100
        : player.rarity === "standard"
        ? Math.round((2 + Math.random() * 18) * 100) / 100
        : Math.round((0.1 + Math.random() * 2) * 100) / 100,
      mintNumber: Math.floor(Math.random() * 500) + 1,
      offerCount: Math.floor(Math.random() * 3),
      highestOffer: Math.random() > 0.7 ? Math.round(Math.random() * 20 * 100) / 100 : null,
      card: {
        id: `mock-card-${i}`,
        playerId: player.id,
        player,
        mintNumber: Math.floor(Math.random() * 500) + 1,
        ownerId: `seller-${i}`,
        isListed: true,
        listPrice: 0,
        acquiredAt: new Date(),
      },
    }))
    .sort((a, b) => b.price - a.price)
}

type SortBy = "price-high" | "price-low" | "rating" | "recent"

export function Marketplace() {
  const [search, setSearch] = useState("")
  const [posFilter, setPosFilter] = useState<Position | "ALL">("ALL")
  const [rarityFilter, setRarityFilter] = useState<Rarity | "ALL">("ALL")
  const [sortBy, setSortBy] = useState<SortBy>("price-high")
  const { balance: prizePoolBalance } = usePrizePool()
  const [selectedListing, setSelectedListing] = useState<ListingData | null>(null)
  const [listings, setListings] = useState<ListingData[]>(generateMockListings())
  const [stats, setStats] = useState({ totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0 })
  const [isLive, setIsLive] = useState(false)
  const { isAuthenticated } = useAuth()
  const { cards } = useAppStore()
  const [tab, setTab] = useState<"browse" | "my-cards">("browse")

  // Load real listings from Supabase
  useEffect(() => {
    if (!supabase) return

    async function loadData() {
      const [listingsResult, statsResult] = await Promise.all([
        getActiveListings({ limit: 100 }),
        getMarketplaceStats(),
      ])

      if (listingsResult.listings.length > 0) {
        setListings(listingsResult.listings)
        setIsLive(true)
      }
      setStats(statsResult)
    }

    loadData()
    const interval = setInterval(loadData, 15000)
    return () => clearInterval(interval)
  }, [])

  // Apply client-side filters
  let filtered = listings.filter((l) => {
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
      default: return 0
    }
  })

  const trending = listings
    .filter((l) => l.card.player.rarity === "elite")
    .slice(0, 6)

  const handleAction = () => {
    // Refresh listings after buy/list/offer
    if (supabase) {
      getActiveListings({ limit: 100 }).then((r) => {
        if (r.listings.length > 0) setListings(r.listings)
      })
      getMarketplaceStats().then(setStats)
    }
  }

  return (
    <div className="max-w-7xl mx-auto p-4">
      <div className="mb-6">
        <h2 className="text-3xl font-black text-white mb-2">Marketplace</h2>
        <p className="text-muted">
          Buy and sell player cards. 5% of every trade funds the prize pool.
          {isLive && <span className="text-primary ml-2">Live</span>}
        </p>
      </div>

      {/* Stats banner */}
      <div className="bg-gradient-to-r from-primary/10 to-accent/10 border border-primary/20 rounded-2xl p-4 mb-6 grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div>
          <p className="text-muted text-xs">Prize Pool</p>
          <p className="text-white font-black text-xl">${stats.prizePool > 0 ? stats.prizePool.toFixed(2) : prizePoolBalance}</p>
        </div>
        <div>
          <p className="text-muted text-xs">Listings</p>
          <p className="text-white font-black text-xl">{stats.totalListings || listings.length}</p>
        </div>
        <div>
          <p className="text-muted text-xs">Total Volume</p>
          <p className="text-white font-black text-xl">${stats.totalVolume.toFixed(2)}</p>
        </div>
        <div>
          <p className="text-muted text-xs">Trades</p>
          <p className="text-white font-black text-xl">{stats.totalTrades}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-card border border-card-border rounded-xl p-1 mb-6">
        <button onClick={() => setTab("browse")} className={cn("flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all", tab === "browse" ? "bg-primary text-white" : "text-muted hover:text-white")}>
          Browse
        </button>
        <button onClick={() => setTab("my-cards")} className={cn("flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all", tab === "my-cards" ? "bg-primary text-white" : "text-muted hover:text-white")}>
          My Cards ({cards.length})
        </button>
      </div>

      {tab === "my-cards" ? (
        <div>
          {cards.length === 0 ? (
            <div className="text-center py-16">
              <p className="text-muted text-lg mb-2">No cards yet</p>
              <p className="text-muted text-sm mb-6">Claim your free pack to get player cards.</p>
              <Button onClick={() => window.location.href = "/pack"}>Claim Pack</Button>
            </div>
          ) : (
            <div>
              <p className="text-muted text-sm mb-4">Click a card to list it for sale or view details</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                {cards.map((card) => (
                  <div key={card.id}>
                    <PlayerCardComponent
                      player={card.player}
                      card={card}
                      size="sm"
                      onClick={() => setSelectedListing({
                        cardId: card.id, playerId: card.playerId, sellerId: card.ownerId,
                        sellerName: "You", price: card.listPrice || 0, mintNumber: card.mintNumber,
                        offerCount: 0, highestOffer: null, card,
                      })}
                    />
                    {card.isListed && (
                      <p className="text-primary text-[10px] text-center mt-1 font-bold">Listed: ${card.listPrice}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Trending */}
          <div className="mb-6">
            <h3 className="text-lg font-bold text-white mb-3">Trending</h3>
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

          {/* Filters */}
          <div className="bg-card border border-card-border rounded-2xl p-4 mb-6 overflow-x-auto">
            <div className="flex flex-col sm:flex-row gap-3 min-w-0">
              <input type="text" placeholder="Search players, teams..." value={search} onChange={(e) => setSearch(e.target.value)}
                className="flex-1 bg-background border border-card-border rounded-xl px-4 py-2.5 text-white text-sm placeholder:text-muted focus:outline-none focus:border-primary" />
              <div className="flex gap-1">
                {(["ALL", "GK", "DEF", "MID", "FWD"] as const).map((pos) => (
                  <button key={pos} onClick={() => setPosFilter(pos)} className={cn("px-3 py-2 rounded-lg text-xs font-bold transition-colors", posFilter === pos ? "bg-primary text-white" : "bg-white/5 text-muted hover:bg-white/10")}>{pos}</button>
                ))}
              </div>
              <div className="flex gap-1">
                {(["ALL", "elite", "standard", "common"] as const).map((r) => (
                  <button key={r} onClick={() => setRarityFilter(r)} className={cn("px-3 py-2 rounded-lg text-xs font-bold capitalize transition-colors", rarityFilter === r ? r === "elite" ? "bg-yellow-500 text-black" : r === "standard" ? "bg-slate-400 text-black" : r === "common" ? "bg-orange-700 text-white" : "bg-primary text-white" : "bg-white/5 text-muted hover:bg-white/10")}>{r === "ALL" ? "All" : r}</button>
                ))}
              </div>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortBy)} className="bg-background border border-card-border rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-primary">
                <option value="price-high">Price: High to Low</option>
                <option value="price-low">Price: Low to High</option>
                <option value="rating">Rating</option>
              </select>
            </div>
          </div>

          <p className="text-muted text-sm mb-4">{filtered.length} results</p>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-4">
            {filtered.slice(0, 36).map((listing) => (
              <div key={listing.cardId} className="group">
                <PlayerCardComponent
                  player={listing.card.player}
                  card={listing.card}
                  size="sm"
                  showPrice
                  price={listing.price}
                  onClick={() => setSelectedListing(listing)}
                />
                {listing.offerCount > 0 && (
                  <p className="text-accent text-[10px] text-center mt-1">{listing.offerCount} offer{listing.offerCount > 1 ? "s" : ""}</p>
                )}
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

      {selectedListing && (
        <CardDetailModal
          card={selectedListing.card}
          onClose={() => setSelectedListing(null)}
          isOwned={selectedListing.sellerName === "You"}
          listingPrice={selectedListing.sellerName !== "You" ? selectedListing.price : undefined}
          sellerName={selectedListing.sellerName !== "You" ? selectedListing.sellerName : undefined}
          onAction={handleAction}
        />
      )}
    </div>
  )
}
