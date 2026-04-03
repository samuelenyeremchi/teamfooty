"use client"

import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { CardDetailModal } from "@/components/ui/card-detail-modal"
import { ShareCard } from "@/components/ui/share-card"
import { Button } from "@/components/ui/button"
import { useRouter } from "next/navigation"
import { useState, useEffect } from "react"
import { PlayerCard } from "@/types"
import { supabase } from "@/lib/supabase"

export default function ProfilePage() {
  const router = useRouter()
  const { isAuthenticated, login, logout, displayName, isDemoMode } = useAuth()
  const { hasClaimed, cards, squad, userId } = useAppStore()
  const [selectedCard, setSelectedCard] = useState<PlayerCard | null>(null)
  const [userPoints, setUserPoints] = useState({ total: 0, group: 0, knockout: 0, weighted: 0, rank: 0 })

  // Fetch real points from Supabase
  useEffect(() => {
    if (!userId || !supabase) return
    async function fetchPoints() {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase!.from("users") as any)
        .select("total_points, group_stage_points, knockout_points, weighted_score")
        .eq("privy_id", userId)
        .single()
      if (data) {
        setUserPoints({
          total: data.total_points,
          group: data.group_stage_points,
          knockout: data.knockout_points,
          weighted: data.weighted_score,
          rank: 0,
        })
      }
    }
    fetchPoints()
  }, [userId])

  if (!isAuthenticated) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <div className="text-6xl mb-6">&#128100;</div>
        <h2 className="text-3xl font-black text-white mb-4">Sign In</h2>
        <p className="text-muted mb-4">Sign in to view your profile, cards, and stats.</p>
        <p className="text-muted text-sm mb-8">Use email, Google, or Apple. No crypto wallet needed.</p>
        <Button size="lg" onClick={login}>Sign In</Button>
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
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-4">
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
              {isDemoMode && (
                <span className="text-[10px] bg-amber-500/10 text-amber-400 px-2 py-0.5 rounded-full font-semibold">
                  Demo Mode
                </span>
              )}
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={logout}>Sign Out</Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Stat label="Total Cards" value={cards.length} color="text-white" />
          <Stat label="Elite" value={eliteCount} color="text-yellow-400" />
          <Stat label="Squad Filled" value={`${startersAssigned}/8`} color="text-white" />
          <Stat label="Total Points" value={userPoints.total || 0} color="text-primary" />
        </div>
      </div>

      {/* Get started CTA */}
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
              <span className="bg-orange-800/10 text-orange-400 px-2 py-1 rounded-lg font-bold">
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
                  onClick={() => setSelectedCard(card)}
                />
              ))}
          </div>

          {/* Share card */}
          <div className="mt-6 max-w-md mx-auto">
            <ShareCard type="pack" cards={cards} displayName={displayName || "Player"} />
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Button variant="secondary" className="w-full" onClick={() => router.push("/team")} disabled={cards.length === 0}>
          {startersAssigned > 0 ? "Edit Squad" : "Build Squad"}
        </Button>
        <Button variant="secondary" className="w-full" onClick={() => router.push("/marketplace")}>
          Marketplace
        </Button>
        <Button variant="secondary" className="w-full" onClick={() => router.push("/leaderboard")}>
          Leaderboard
        </Button>
      </div>

      {/* Card detail modal */}
      {selectedCard && (
        <CardDetailModal
          card={selectedCard}
          onClose={() => setSelectedCard(null)}
          isOwned={true}
        />
      )}
    </div>
  )
}

function Stat({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <div className="bg-background rounded-xl p-4 text-center">
      <p className={`text-2xl font-black ${color}`}>{value}</p>
      <p className="text-muted text-xs">{label}</p>
    </div>
  )
}
