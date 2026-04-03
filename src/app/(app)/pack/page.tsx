"use client"

import { useState } from "react"
import { Pack } from "@/types"
import { generatePack } from "@/lib/pack-generator"
import { PackOpening } from "@/components/pack/pack-opening"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { useRouter } from "next/navigation"

export default function PackPage() {
  const router = useRouter()
  const [pack, setPack] = useState<Pack | null>(null)
  const [isOpened, setIsOpened] = useState(false)
  const [hasClaimed, setHasClaimed] = useState(false)

  const handleClaim = () => {
    const newPack = generatePack("demo-user", 1000)
    setPack(newPack)
  }

  const handleOpenComplete = () => {
    if (pack) {
      setPack({ ...pack, isOpened: true, openedAt: new Date() })
      setIsOpened(true)
      setHasClaimed(true)
    }
  }

  // Show pack opening overlay
  if (pack && !isOpened) {
    return <PackOpening pack={pack} onComplete={handleOpenComplete} />
  }

  // Show opened cards
  if (pack && isOpened) {
    return (
      <div className="max-w-6xl mx-auto p-4 pt-8">
        <div className="text-center mb-8">
          <h2 className="text-3xl font-black text-white mb-2">Your Cards</h2>
          <p className="text-muted">
            {pack.cards.filter((c) => c.player.rarity === "elite").length > 0 && (
              <span className="text-yellow-400 font-bold">
                {pack.cards.filter((c) => c.player.rarity === "elite").length} Elite!{" "}
              </span>
            )}
            You have {pack.cards.length} player cards. Build your team or trade on the marketplace.
          </p>
        </div>

        <div className="flex flex-wrap justify-center gap-4 mb-8">
          {pack.cards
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

        <div className="flex justify-center gap-4">
          <Button size="lg" onClick={() => router.push("/team")}>
            Build Your Team
          </Button>
          <Button variant="secondary" size="lg" onClick={() => router.push("/marketplace")}>
            Visit Marketplace
          </Button>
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

      <Button
        size="lg"
        onClick={handleClaim}
        disabled={hasClaimed}
        className="text-lg px-12"
      >
        {hasClaimed ? "Pack Already Claimed" : "Claim Free Pack"}
      </Button>

      {!hasClaimed && (
        <p className="text-muted text-xs mt-4">
          One free pack per user. Pack opens automatically after 2 hours.
        </p>
      )}
    </div>
  )
}
