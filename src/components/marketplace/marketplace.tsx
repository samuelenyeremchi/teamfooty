"use client"

import { useState, useEffect } from "react"
import { Player, Position, Rarity } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { usePrizePool } from "@/lib/use-prize-pool"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ALL_PLAYERS } from "@/data/players"
import { getListings, getCollectionStats, getListTransaction, getBuyTransaction } from "@/lib/reservoir"
import { areContractsDeployed } from "@/lib/contracts"
import { useAppStore } from "@/lib/store"

// Generate mock listings for demo/fallback when no real listings exist
function generateMockListings() {
  return ALL_PLAYERS
    .filter((_, i) => i % 3 === 0)
    .map((player, i) => ({
      id: `listing-${i}`,
      player,
      seller: `User${Math.floor(Math.random() * 1000)}`,
      price: player.rarity === "elite"
        ? Math.round((15 + Math.random() * 85) * 100) / 100
        : player.rarity === "standard"
        ? Math.round((2 + Math.random() * 18) * 100) / 100
        : Math.round((0.1 + Math.random() * 2) * 100) / 100,
      listedAt: new Date(Date.now() - Math.random() * 86400000 * 3),
      isOnChain: false,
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
  const [selectedListing, setSelectedListing] = useState<string | null>(null)
  const [listings, setListings] = useState(generateMockListings())
  const [collectionStats, setCollectionStats] = useState({ floorPrice: 0, totalVolume: 0, listedCount: 0, ownerCount: 0 })
  const [isLive, setIsLive] = useState(false)
  const { isAuthenticated } = useAppStore()

  // Try to load real listings from Reservoir
  useEffect(() => {
    if (!areContractsDeployed()) return

    async function loadLiveData() {
      const [listingsData, stats] = await Promise.all([
        getListings(0, 50),
        getCollectionStats(),
      ])

      if (listingsData.listings.length > 0) {
        setIsLive(true)
        // TODO: map Reservoir listings to our format once real trades exist
      }
      setCollectionStats(stats)
    }

    loadLiveData()
    const interval = setInterval(loadLiveData, 30000)
    return () => clearInterval(interval)
  }, [])

  let filtered = listings.filter((l) => {
    if (search && !l.player.name.toLowerCase().includes(search.toLowerCase()) &&
        !l.player.nationality.toLowerCase().includes(search.toLowerCase())) return false
    if (posFilter !== "ALL" && l.player.position !== posFilter) return false
    if (rarityFilter !== "ALL" && l.player.rarity !== rarityFilter) return false
    return true
  })

  filtered.sort((a, b) => {
    switch (sortBy) {
      case "price-high": return b.price - a.price
      case "price-low": return a.price - b.price
      case "rating": return b.player.rating - a.player.rating
      case "recent": return b.listedAt.getTime() - a.listedAt.getTime()
      default: return 0
    }
  })

  const trending = listings
    .filter((l) => l.player.rarity === "elite")
    .slice(0, 5)

  return (
    <div className="max-w-7xl mx-auto p-4">
      {/* Header */}
      <div className="mb-8">
        <h2 className="text-3xl font-black text-white mb-2">Marketplace</h2>
        <p className="text-muted">
          Buy and sell player cards. 5% of every trade funds the prize pool.
          {isLive && <span className="text-primary ml-2">Live on Base</span>}
        </p>
      </div>

      {/* Prize pool banner */}
      <div className="bg-gradient-to-r from-primary/10 to-accent/10 border border-primary/20 rounded-2xl p-4 mb-8 flex items-center justify-between">
        <div>
          <p className="text-primary text-sm font-medium">Every trade grows the prize pool</p>
          <p className="text-white font-black text-2xl">${prizePoolBalance}</p>
        </div>
        <div className="text-right text-muted text-sm">
          {isLive ? (
            <>
              <p>{collectionStats.listedCount} listed on-chain</p>
              <p>{collectionStats.ownerCount} owners</p>
            </>
          ) : (
            <>
              <p>{listings.length} listings</p>
              <p>5% fee per trade</p>
            </>
          )}
        </div>
      </div>

      {/* Trending */}
      <div className="mb-8">
        <h3 className="text-lg font-bold text-white mb-4">Trending Players</h3>
        <div className="flex gap-4 overflow-x-auto pb-2 scrollbar-none">
          {trending.map((listing) => (
            <div key={listing.id} className="flex-shrink-0">
              <PlayerCardComponent
                player={listing.player}
                size="sm"
                showPrice
                price={listing.price}
                onClick={() => setSelectedListing(listing.id)}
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
                  posFilter === pos
                    ? "bg-primary text-white"
                    : "bg-white/5 text-muted hover:bg-white/10"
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
        {filtered.slice(0, 30).map((listing) => (
          <div key={listing.id} className="group">
            <PlayerCardComponent
              player={listing.player}
              size="sm"
              showPrice
              price={listing.price}
              onClick={() => setSelectedListing(listing.id)}
              selected={selectedListing === listing.id}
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

      {selectedListing && (
        <CardDetailModal
          listing={listings.find((l) => l.id === selectedListing)!}
          onClose={() => setSelectedListing(null)}
          isAuthenticated={isAuthenticated}
        />
      )}
    </div>
  )
}

function CardDetailModal({
  listing,
  onClose,
  isAuthenticated,
}: {
  listing: { id: string; player: Player; seller: string; price: number; isOnChain: boolean }
  onClose: () => void
  isAuthenticated: boolean
}) {
  const [buying, setBuying] = useState(false)
  const [listing_, setListingState] = useState<"idle" | "listing" | "done">("idle")

  const handleBuy = async () => {
    if (!isAuthenticated) {
      useAppStore.getState().demoLogin()
      return
    }
    setBuying(true)
    // In live mode, this would call getBuyTransaction and execute via wallet
    setTimeout(() => {
      setBuying(false)
      alert("Buy flow will execute via Reservoir + Privy wallet when marketplace is live on-chain.")
    }, 1000)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-card border border-card-border rounded-3xl p-6 max-w-md w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center mb-6">
          <PlayerCardComponent player={listing.player} size="lg" />
        </div>

        <div className="text-center mb-6">
          <h3 className="text-xl font-bold text-white">{listing.player.name}</h3>
          <p className="text-muted text-sm">
            {listing.player.position} / {listing.player.nationality} / {listing.player.rarity.toUpperCase()}
          </p>
          {listing.isOnChain && (
            <span className="inline-block mt-1 text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full">
              On-chain
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3 mb-6">
          {[
            { label: "Rating", value: listing.player.rating },
            { label: "Supply", value: listing.player.maxSupply === 99999 ? "Unlimited" : listing.player.maxSupply },
            { label: "Seller", value: listing.seller },
          ].map((stat) => (
            <div key={stat.label} className="bg-background rounded-xl p-3 text-center">
              <p className="text-muted text-[10px] uppercase">{stat.label}</p>
              <p className="text-white font-bold text-sm">{stat.value}</p>
            </div>
          ))}
        </div>

        <div className="bg-background rounded-xl p-4 mb-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-muted text-sm">Price</span>
            <span className="text-white font-black text-2xl">${listing.price.toFixed(2)}</span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted">
            <span>Platform fee (5%)</span>
            <span>${(listing.price * 0.05).toFixed(2)}</span>
          </div>
        </div>

        <div className="flex gap-3">
          <Button className="flex-1" size="lg" onClick={handleBuy} disabled={buying}>
            {buying ? "Processing..." : "Buy Now"}
          </Button>
          <Button variant="outline" className="flex-1" size="lg">
            Make Offer
          </Button>
        </div>

        <button onClick={onClose} className="w-full mt-3 text-muted text-sm hover:text-white transition-colors">
          Close
        </button>
      </div>
    </div>
  )
}
