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

export default function ProfilePage() {
  const router = useRouter()
  const { isAuthenticated, login, logout, displayName, isDemoMode } = useAuth()
  const { hasClaimed, cards, squad, userPoints, userId } = useAppStore()
  const [selectedCard, setSelectedCard] = useState<PlayerCard | null>(null)
  const [balance, setBalance] = useState(0)
  const [claimingFaucet, setClaimingFaucet] = useState(false)
  const [faucetMsg, setFaucetMsg] = useState<string | null>(null)

  // Fetch balance
  useEffect(() => {
    if (!userId) return
    fetch(`/api/balance?userId=${userId}`).then((r) => r.json()).then((d) => setBalance(d.balance || 0)).catch(() => {})
  }, [userId])

  const handleClaimFaucet = async () => {
    if (!userId) return
    setClaimingFaucet(true)
    setFaucetMsg(null)
    try {
      const res = await fetch("/api/balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "faucet", userId }),
      })
      const data = await res.json()
      if (data.success) {
        setBalance(data.balance)
        setFaucetMsg("$100 claimed!")
      } else {
        setFaucetMsg(data.error || "Failed to claim")
      }
    } catch { setFaucetMsg("Network error") }
    setClaimingFaucet(false)
    setTimeout(() => setFaucetMsg(null), 3000)
  }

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
  const worldClassCount = cards.filter((c) => c.player.rank === "world-class").length
  const eliteCount = cards.filter((c) => c.player.rank === "elite").length
  const firstTeamCount = cards.filter((c) => c.player.rank === "first-team").length
  const squadPlayerCount = cards.filter((c) => c.player.rank === "squad-player").length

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
          <Stat label="World Class" value={worldClassCount} color="text-yellow-400" />
          <Stat label="Squad Filled" value={`${startersAssigned}/8`} color="text-white" />
          <Stat label="Total Points" value={userPoints.total || 0} color="text-primary" />
          <div className="bg-background rounded-xl p-4 text-center col-span-2 sm:col-span-4">
            <div className="flex items-center justify-center gap-4">
              <div>
                <p className="text-2xl font-black text-green-400">${balance.toFixed(2)}</p>
                <p className="text-muted text-xs">Balance (mock USDC)</p>
              </div>
              <Button size="sm" onClick={handleClaimFaucet} disabled={claimingFaucet} variant="outline">
                {claimingFaucet ? "Claiming..." : "Claim $100"}
              </Button>
            </div>
            {faucetMsg && <p className="text-primary text-xs mt-2">{faucetMsg}</p>}
          </div>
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
            <div className="flex gap-2 text-xs flex-wrap">
              {worldClassCount > 0 && (
                <span className="bg-yellow-500/10 text-yellow-400 px-2 py-1 rounded-lg font-bold">
                  {worldClassCount} World Class
                </span>
              )}
              {eliteCount > 0 && (
                <span className="bg-purple-500/10 text-purple-400 px-2 py-1 rounded-lg font-bold">
                  {eliteCount} Elite
                </span>
              )}
              {firstTeamCount > 0 && (
                <span className="bg-blue-500/10 text-blue-400 px-2 py-1 rounded-lg font-bold">
                  {firstTeamCount} First Team
                </span>
              )}
              {squadPlayerCount > 0 && (
                <span className="bg-slate-500/10 text-slate-400 px-2 py-1 rounded-lg font-bold">
                  {squadPlayerCount} Squad Player
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            {[...cards]
              .sort((a, b) => {
                const order = { "world-class": 0, "elite": 1, "first-team": 2, "squad-player": 3 }
                return order[a.player.rank] - order[b.player.rank]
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
