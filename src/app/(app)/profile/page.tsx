"use client"

import { useAppStore } from "@/lib/store"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useRouter } from "next/navigation"

export default function ProfilePage() {
  const router = useRouter()
  const {
    isAuthenticated,
    displayName,
    hasClaimed,
    cards,
    squad,
    demoLogin,
  } = useAppStore()

  if (!isAuthenticated) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <div className="text-6xl mb-6">&#128100;</div>
        <h2 className="text-3xl font-black text-white mb-4">Sign In</h2>
        <p className="text-muted mb-8">Sign in to view your profile, cards, and stats.</p>
        <Button size="lg" onClick={demoLogin}>Sign In</Button>
      </div>
    )
  }

  const starterSlots = ["gk", "def1", "def2", "def3", "mid1", "mid2", "mid3", "fwd1"] as const
  const startersAssigned = starterSlots.filter((s) => squad[s] !== null).length
  const eliteCount = cards.filter((c) => c.player.rarity === "elite").length
  const standardCount = cards.filter((c) => c.player.rarity === "standard").length
  const commonCount = cards.filter((c) => c.player.rarity === "common").length

  return (
    <div className="max-w-4xl mx-auto p-4 pt-8">
      {/* Profile header */}
      <div className="bg-card border border-card-border rounded-2xl p-6 mb-8">
        <div className="flex items-center gap-4 mb-6">
          <div className="w-16 h-16 bg-primary/20 rounded-full flex items-center justify-center">
            <span className="text-primary text-2xl font-black">
              {(displayName || "U")[0].toUpperCase()}
            </span>
          </div>
          <div>
            <h2 className="text-2xl font-black text-white">{displayName}</h2>
            <p className="text-muted text-sm">
              {hasClaimed ? `${cards.length} cards` : "No pack claimed yet"}
              {startersAssigned > 0 && ` / ${startersAssigned}/8 starters`}
            </p>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-background rounded-xl p-4 text-center">
            <p className="text-2xl font-black text-white">{cards.length}</p>
            <p className="text-muted text-xs">Total Cards</p>
          </div>
          <div className="bg-background rounded-xl p-4 text-center">
            <p className="text-2xl font-black text-yellow-400">{eliteCount}</p>
            <p className="text-muted text-xs">Elite</p>
          </div>
          <div className="bg-background rounded-xl p-4 text-center">
            <p className="text-2xl font-black text-white">{startersAssigned}/8</p>
            <p className="text-muted text-xs">Squad Filled</p>
          </div>
          <div className="bg-background rounded-xl p-4 text-center">
            <p className="text-2xl font-black text-primary">0</p>
            <p className="text-muted text-xs">Total Points</p>
          </div>
        </div>
      </div>

      {/* Quick actions */}
      {!hasClaimed && (
        <div className="bg-gradient-to-r from-primary/10 to-primary/5 border border-primary/30 rounded-2xl p-6 mb-8 text-center">
          <h3 className="text-lg font-bold text-white mb-2">Get Started</h3>
          <p className="text-muted text-sm mb-4">Claim your free pack to start collecting player cards.</p>
          <Button onClick={() => router.push("/pack")}>Claim Free Pack</Button>
        </div>
      )}

      {/* Collection */}
      {cards.length > 0 && (
        <div className="mb-8">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-white">Your Collection</h3>
            <div className="flex gap-2 text-xs">
              {eliteCount > 0 && (
                <span className="bg-yellow-500/10 text-yellow-400 px-2 py-1 rounded-lg font-bold">
                  {eliteCount} Elite
                </span>
              )}
              {standardCount > 0 && (
                <span className="bg-slate-400/10 text-slate-300 px-2 py-1 rounded-lg font-bold">
                  {standardCount} Standard
                </span>
              )}
              <span className="bg-orange-800/10 text-orange-700 px-2 py-1 rounded-lg font-bold">
                {commonCount} Common
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            {[...cards]
              .sort((a, b) => {
                const order = { elite: 0, standard: 1, common: 2 }
                return order[a.player.rarity] - order[b.player.rarity]
              })
              .map((card) => (
                <PlayerCardComponent
                  key={card.id}
                  player={card.player}
                  card={card}
                  size="sm"
                  isCaptain={squad.captainCardId === card.id}
                />
              ))}
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => router.push("/team")}
          disabled={cards.length === 0}
        >
          {startersAssigned > 0 ? "Edit Squad" : "Build Squad"}
        </Button>
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => router.push("/marketplace")}
        >
          Marketplace
        </Button>
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => router.push("/leaderboard")}
        >
          Leaderboard
        </Button>
      </div>
    </div>
  )
}
