"use client"

import { useState } from "react"
import { useAppStore } from "@/lib/store"
import { PackOpening } from "@/components/pack/pack-opening"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { useRouter } from "next/navigation"
import { areContractsDeployed } from "@/lib/contracts"
import { getTotalPacksClaimed } from "@/lib/minting"
import { ShareCard } from "@/components/ui/share-card"

export default function PackPage() {
  const router = useRouter()
  const {
    isAuthenticated,
    displayName,
    hasClaimed,
    cards,
    currentPack,
    packOpened,
    claimPack,
    openPack,
    demoLogin,
  } = useAppStore()

  const [localPack, setLocalPack] = useState(currentPack)
  const [showOpening, setShowOpening] = useState(false)
  const [claiming, setClaiming] = useState(false)
  const [mintStatus, setMintStatus] = useState<string | null>(null)

  const handleClaim = async () => {
    if (claiming) return
    setClaiming(true)

    try {
      // Auto-login in demo mode if not authenticated
      if (!isAuthenticated) {
        demoLogin()
      }

      // Get total packs for rarity curve (from chain if deployed)
      let totalPacks = 1000
      if (areContractsDeployed()) {
        totalPacks = await getTotalPacksClaimed()
        setMintStatus("Generating your pack...")
      }

      const pack = claimPack()
      setLocalPack(pack)

      if (areContractsDeployed()) {
        setMintStatus("Cards will be minted to your wallet when you connect...")
        // Note: actual on-chain minting requires admin wallet to call mintPack()
        // This will be automated via a backend API in production
      }

      setShowOpening(true)
    } catch (err) {
      console.error("Failed to claim pack:", err)
      setMintStatus("Failed to claim. Please try again.")
    } finally {
      setClaiming(false)
    }
  }

  const handleOpenComplete = () => {
    openPack()
    setShowOpening(false)
    setMintStatus(null)
  }

  // Show pack opening overlay
  if (showOpening && localPack) {
    return <PackOpening pack={localPack} onComplete={handleOpenComplete} />
  }

  // Show opened cards
  if (hasClaimed && packOpened && cards.length > 0) {
    const eliteCount = cards.filter((c) => c.player.rarity === "elite").length
    return (
      <div className="max-w-6xl mx-auto p-4 pt-8">
        <div className="text-center mb-8">
          <h2 className="text-3xl font-black text-white mb-2">Your Cards</h2>
          <p className="text-muted">
            {eliteCount > 0 && (
              <span className="text-yellow-400 font-bold">
                {eliteCount} Elite!{" "}
              </span>
            )}
            You have {cards.length} player cards. Build your team or trade on the marketplace.
          </p>
          {areContractsDeployed() && (
            <p className="text-primary text-xs mt-2">
              Cards minted on Base Sepolia
            </p>
          )}
        </div>

        <div className="flex flex-wrap justify-center gap-4 mb-8">
          {[...cards]
            .sort((a, b) => {
              const order = { elite: 0, standard: 1, common: 2 }
              return order[a.player.rarity] - order[b.player.rarity]
            })
            .map((card, i) => (
              <div key={card.id} className="card-reveal" style={{ animationDelay: `${i * 100}ms` }}>
                <PlayerCardComponent
                  player={card.player}
                  card={card}
                  size="md"
                />
              </div>
            ))}
        </div>

        <div className="flex justify-center gap-4 mb-8">
          <Button size="lg" onClick={() => router.push("/team")}>
            Build Your Team
          </Button>
          <Button variant="secondary" size="lg" onClick={() => router.push("/marketplace")}>
            Visit Marketplace
          </Button>
        </div>

        {/* Share card */}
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
        <h1 className="text-4xl font-black text-white mb-4">
          Claim Your Free Pack
        </h1>
        <p className="text-muted text-lg mb-2">
          Get 11 random player cards — enough to build a full team.
        </p>
        <p className="text-muted text-sm">
          Each pack includes at least 1 GK, 1 DEF, 1 MID, and 1 FWD.
          Rare Elite cards have limited supply.
        </p>
      </div>

      {/* Pack preview */}
      <div className="bg-card border border-card-border rounded-2xl p-6 mb-8">
        <div className="grid grid-cols-3 gap-4 text-center">
          <div>
            <p className="text-yellow-400 font-bold text-2xl">0-1</p>
            <p className="text-muted text-xs">Elite Cards</p>
          </div>
          <div>
            <p className="text-slate-300 font-bold text-2xl">2-3</p>
            <p className="text-muted text-xs">Standard Cards</p>
          </div>
          <div>
            <p className="text-orange-700 font-bold text-2xl">7-9</p>
            <p className="text-muted text-xs">Common Cards</p>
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
        {claiming ? "Generating..." : hasClaimed ? "Pack Already Claimed" : "Claim Free Pack"}
      </Button>

      {!hasClaimed && (
        <p className="text-muted text-xs mt-4">
          One free pack per user.
          {areContractsDeployed() ? " Cards minted on Base." : " Pack opens automatically after 2 hours."}
        </p>
      )}
    </div>
  )
}
