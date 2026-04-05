"use client"

import { useState } from "react"
import { useAppStore } from "@/lib/store"
import { useAuth } from "@/lib/auth"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { isBurnMechanicActive, getEliminatedCards, getActiveCards, generateBurnRewardCards } from "@/lib/burn"
import { getPlayerById } from "@/data/players"

export default function BurnPage() {
  const { isAuthenticated, login } = useAuth()
  const { cards, userId } = useAppStore()
  const [selectedForBurn, setSelectedForBurn] = useState<Set<string>>(new Set())
  const [rewardCards, setRewardCards] = useState<ReturnType<typeof generateBurnRewardCards>>([])
  const [burning, setBurning] = useState(false)
  const [phase, setPhase] = useState<"select" | "confirm" | "result">("select")

  if (!isAuthenticated) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <div className="text-6xl mb-6">&#128293;</div>
        <h2 className="text-3xl font-black text-white mb-4">Card Burn</h2>
        <p className="text-muted mb-8">Sign in to access the burn mechanic.</p>
        <Button size="lg" onClick={login}>Sign In</Button>
      </div>
    )
  }

  if (!isBurnMechanicActive()) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <div className="text-6xl mb-6">&#128293;</div>
        <h2 className="text-3xl font-black text-white mb-4">Burn Mechanic</h2>
        <p className="text-muted mb-4">
          Available after the group stage ends.
        </p>
        <p className="text-muted text-sm mb-8">
          Burn cards from eliminated teams to receive new cards from teams still in the knockout stage.
          Burn 3 cards, get 3 knockout-stage cards back.
        </p>
        <div className="bg-card border border-card-border rounded-2xl p-6">
          <h3 className="text-white font-bold mb-3">How it works</h3>
          <ol className="text-muted text-sm space-y-2 text-left">
            <li>1. Group stage ends — some teams get eliminated</li>
            <li>2. Cards from eliminated teams stop earning points</li>
            <li>3. Select eliminated cards you want to burn</li>
            <li>4. Receive the same number of cards from advancing teams</li>
            <li>5. Burns are permanent — the old cards are destroyed</li>
          </ol>
        </div>
      </div>
    )
  }

  const eliminatedCards = getEliminatedCards(cards)
  const activeCards = getActiveCards(cards)

  const toggleCard = (cardId: string) => {
    const next = new Set(selectedForBurn)
    if (next.has(cardId)) next.delete(cardId)
    else next.add(cardId)
    setSelectedForBurn(next)
  }

  const handleBurn = () => {
    if (selectedForBurn.size === 0) return
    setPhase("confirm")
  }

  const handleConfirmBurn = async () => {
    setBurning(true)

    const existingIds = new Set(cards.map((c) => c.playerId))
    const rewards = generateBurnRewardCards(selectedForBurn.size, existingIds)
    setRewardCards(rewards)

    // TODO: Call /api/burn to persist — remove burned cards, add reward cards
    // For now, update local store
    const burnedIds = selectedForBurn
    const remainingCards = cards.filter((c) => !burnedIds.has(c.id))
    const newCards = rewards.map((player, i) => ({
      id: `burn-reward-${Date.now()}-${i}`,
      playerId: player.id,
      player,
      mintNumber: Math.floor(Math.random() * player.maxSupply) + 1,
      ownerId: userId || "",
      isListed: false,
      acquiredAt: new Date(),
    }))

    useAppStore.setState({ cards: [...remainingCards, ...newCards] })
    setBurning(false)
    setPhase("result")
  }

  if (phase === "result") {
    return (
      <div className="max-w-4xl mx-auto p-4 pt-8 text-center">
        <div className="text-5xl mb-4">&#128293;</div>
        <h2 className="text-3xl font-black text-white mb-2">Burn Complete!</h2>
        <p className="text-muted mb-6">
          Burned {selectedForBurn.size} eliminated cards. Here are your knockout-stage replacements:
        </p>
        <div className="flex flex-wrap justify-center gap-4 mb-8">
          {rewardCards.map((player, i) => (
            <div key={i} className="card-reveal" style={{ animationDelay: `${i * 200}ms` }}>
              <PlayerCardComponent player={player} size="md" />
            </div>
          ))}
        </div>
        <Button onClick={() => { setPhase("select"); setSelectedForBurn(new Set()); setRewardCards([]) }}>
          Burn More
        </Button>
      </div>
    )
  }

  if (phase === "confirm") {
    const selectedCards = cards.filter((c) => selectedForBurn.has(c.id))
    return (
      <div className="max-w-2xl mx-auto p-4 pt-8 text-center">
        <div className="text-5xl mb-4">&#9888;&#65039;</div>
        <h2 className="text-2xl font-black text-white mb-2">Confirm Burn</h2>
        <p className="text-red-400 text-sm mb-6">
          This is permanent. These {selectedForBurn.size} cards will be destroyed forever.
        </p>
        <div className="flex flex-wrap justify-center gap-3 mb-8">
          {selectedCards.map((card) => (
            <PlayerCardComponent key={card.id} player={card.player} card={card} size="sm" />
          ))}
        </div>
        <p className="text-muted text-sm mb-6">
          You will receive {selectedForBurn.size} random cards from knockout-stage teams.
        </p>
        <div className="flex justify-center gap-4">
          <Button variant="outline" onClick={() => setPhase("select")}>Cancel</Button>
          <Button onClick={handleConfirmBurn} disabled={burning} className="bg-red-600 hover:bg-red-700">
            {burning ? "Burning..." : `Burn ${selectedForBurn.size} Cards`}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-4xl mx-auto p-4 pt-8">
      <div className="mb-8">
        <h2 className="text-3xl font-black text-white mb-2">Burn & Replace</h2>
        <p className="text-muted">
          Select eliminated team cards to burn. Receive knockout-stage cards in return.
        </p>
      </div>

      {/* Eliminated cards */}
      <div className="mb-8">
        <h3 className="text-lg font-bold text-white mb-3">
          Eliminated Cards ({eliminatedCards.length})
          {selectedForBurn.size > 0 && (
            <span className="text-red-400 text-sm ml-2">{selectedForBurn.size} selected</span>
          )}
        </h3>
        {eliminatedCards.length === 0 ? (
          <p className="text-muted text-sm">You don&apos;t have any cards from eliminated teams.</p>
        ) : (
          <div className="flex flex-wrap gap-3">
            {eliminatedCards.map((card) => (
              <div key={card.id} className="relative">
                <PlayerCardComponent
                  player={card.player}
                  card={card}
                  size="sm"
                  selected={selectedForBurn.has(card.id)}
                  onClick={() => toggleCard(card.id)}
                />
                {selectedForBurn.has(card.id) && (
                  <div className="absolute inset-0 bg-red-500/20 rounded-xl border-2 border-red-500 flex items-center justify-center">
                    <span className="text-red-400 font-black text-2xl">&#128293;</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Active cards */}
      <div className="mb-8">
        <h3 className="text-lg font-bold text-white mb-3">Active Cards ({activeCards.length})</h3>
        <div className="flex flex-wrap gap-3">
          {activeCards.map((card) => (
            <PlayerCardComponent key={card.id} player={card.player} card={card} size="sm" />
          ))}
        </div>
      </div>

      {/* Burn button */}
      {selectedForBurn.size > 0 && (
        <div className="fixed bottom-20 md:bottom-8 left-0 right-0 flex justify-center z-30">
          <Button onClick={handleBurn} size="lg" className="bg-red-600 hover:bg-red-700 shadow-2xl">
            Burn {selectedForBurn.size} Card{selectedForBurn.size > 1 ? "s" : ""} → Get {selectedForBurn.size} New
          </Button>
        </div>
      )}
    </div>
  )
}
