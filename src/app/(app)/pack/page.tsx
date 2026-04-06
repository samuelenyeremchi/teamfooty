"use client"

import { useState } from "react"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { PackOpening } from "@/components/pack/pack-opening"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { useRouter } from "next/navigation"
import { ShareCard } from "@/components/ui/share-card"

export default function PackPage() {
  const router = useRouter()
  const { isAuthenticated, login, displayName } = useAuth()
  const { hasClaimed, cards, currentPack, packOpened, claimPack, openPack } = useAppStore()

  const [localPack, setLocalPack] = useState(currentPack)
  const [showOpening, setShowOpening] = useState(false)
  const [claiming, setClaiming] = useState(false)
  const [mintStatus, setMintStatus] = useState<string | null>(null)

  const handleClaim = async () => {
    if (claiming) return

    // MUST be authenticated — opens Privy login modal if not
    if (!isAuthenticated) {
      login()
      return // Stop here — user needs to complete login first
    }

    setClaiming(true)
    setMintStatus("Generating your pack...")

    try {
      const result = await claimPack()
      if (result.success && result.pack) {
        setLocalPack(result.pack)
        setMintStatus(null)
        setShowOpening(true)
      } else {
        setMintStatus(`Failed: ${result.error || "Unknown error"}`)
      }
    } catch (err) {
      setMintStatus(`Unexpected error: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setClaiming(false)
    }
  }

  const handleOpenComplete = () => {
    openPack()
    setShowOpening(false)
    setMintStatus(null)
  }

  // Pack opening animation
  if (showOpening && localPack) {
    return <PackOpening pack={localPack} onComplete={handleOpenComplete} />
  }

  // Show opened cards (already claimed)
  if (hasClaimed && packOpened && cards.length > 0) {
    const eliteCount = cards.filter((c) => c.player.rank === "world-class").length
    return (
      <div className="max-w-6xl mx-auto p-4 pt-8">
        <div className="text-center mb-8">
          <h2 className="text-3xl font-black text-white mb-2">Your Cards</h2>
          <p className="text-muted">
            {eliteCount > 0 && (
              <span className="text-yellow-400 font-bold">{eliteCount} Elite! </span>
            )}
            You have {cards.length} player cards. Build your team or trade on the marketplace.
          </p>
        </div>

        <div className="flex flex-wrap justify-center gap-4 mb-8">
          {[...cards]
            .sort((a, b) => {
              const order = { "world-class": 0, "elite": 1, "first-team": 2, "squad-player": 3 }
              return order[a.player.rank] - order[b.player.rank]
            })
            .map((card, i) => (
              <div key={card.id} className="card-reveal" style={{ animationDelay: `${i * 100}ms` }}>
                <PlayerCardComponent player={card.player} card={card} size="md" />
              </div>
            ))}
        </div>

        <div className="flex justify-center gap-4 mb-8">
          <Button size="lg" onClick={() => router.push("/team")}>Build Your Team</Button>
          <Button variant="secondary" size="lg" onClick={() => router.push("/marketplace")}>Visit Marketplace</Button>
        </div>

        <div className="max-w-md mx-auto">
          <ShareCard type="pack" cards={cards} displayName={displayName || "Player"} />
        </div>
      </div>
    )
  }

  // Claim screen
  return (
    <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
      <div className="mb-8">
        <div className="text-6xl mb-6">&#9917;</div>
        <h1 className="text-4xl font-black text-white mb-4">Claim Your Free Pack</h1>
        <p className="text-muted text-lg mb-2">Get 11 random player cards — enough to build a full team.</p>
        <p className="text-muted text-sm">
          Each pack includes at least 1 GK, 1 DEF, 1 MID, and 1 FWD. Higher-ranked cards are rarer.
        </p>
      </div>

      <div className="bg-card border border-card-border rounded-2xl p-6 mb-8">
        <div className="grid grid-cols-4 gap-3 text-center">
          <div>
            <p className="text-yellow-400 font-bold text-xl">2%</p>
            <p className="text-muted text-[10px]">World Class</p>
          </div>
          <div>
            <p className="text-purple-400 font-bold text-xl">8%</p>
            <p className="text-muted text-[10px]">Elite</p>
          </div>
          <div>
            <p className="text-blue-400 font-bold text-xl">25%</p>
            <p className="text-muted text-[10px]">First Team</p>
          </div>
          <div>
            <p className="text-slate-400 font-bold text-xl">65%</p>
            <p className="text-muted text-[10px]">Squad Player</p>
          </div>
        </div>
      </div>

      {mintStatus && (
        <p className="text-primary text-sm mb-4 animate-pulse">{mintStatus}</p>
      )}

      <Button
        size="lg"
        onClick={handleClaim}
        disabled={hasClaimed || claiming}
        className="text-lg px-12"
      >
        {claiming
          ? "Generating..."
          : hasClaimed
          ? "Pack Already Claimed"
          : isAuthenticated
          ? "Claim Free Pack"
          : "Sign In to Claim"}
      </Button>

      {!hasClaimed && (
        <p className="text-muted text-xs mt-4">
          {isAuthenticated
            ? "One free pack per user."
            : "Sign in with email, Google, or Apple to claim your free pack."}
        </p>
      )}
    </div>
  )
}
