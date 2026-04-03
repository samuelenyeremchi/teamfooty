"use client"

import { useState } from "react"
import { PlayerCard, Position, Squad } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface TeamBuilderProps {
  cards: PlayerCard[]
  onSave: (squad: Squad) => void
}

type SlotKey = "gk" | "def1" | "def2" | "def3" | "mid1" | "mid2" | "mid3" | "fwd1"

const FORMATION_SLOTS: { key: SlotKey; position: Position; label: string; row: number; col: number }[] = [
  { key: "gk", position: "GK", label: "GK", row: 4, col: 2 },
  { key: "def1", position: "DEF", label: "LB", row: 3, col: 1 },
  { key: "def2", position: "DEF", label: "CB", row: 3, col: 2 },
  { key: "def3", position: "DEF", label: "RB", row: 3, col: 3 },
  { key: "mid1", position: "MID", label: "LM", row: 2, col: 1 },
  { key: "mid2", position: "MID", label: "CM", row: 2, col: 2 },
  { key: "mid3", position: "MID", label: "RM", row: 2, col: 3 },
  { key: "fwd1", position: "FWD", label: "ST", row: 1, col: 2 },
]

export function TeamBuilder({ cards, onSave }: TeamBuilderProps) {
  const [starters, setStarters] = useState<Record<SlotKey, PlayerCard | null>>({
    gk: null, def1: null, def2: null, def3: null,
    mid1: null, mid2: null, mid3: null, fwd1: null,
  })
  const [bench, setBench] = useState<(PlayerCard | null)[]>([null, null, null])
  const [captainId, setCaptainId] = useState<string | null>(null)
  const [selectedSlot, setSelectedSlot] = useState<SlotKey | "bench0" | "bench1" | "bench2" | null>(null)

  const assignedCardIds = new Set([
    ...Object.values(starters).filter(Boolean).map((c) => c!.id),
    ...bench.filter(Boolean).map((c) => c!.id),
  ])

  const availableCards = cards.filter((c) => !assignedCardIds.has(c.id))

  const handleSlotClick = (slot: SlotKey | "bench0" | "bench1" | "bench2") => {
    setSelectedSlot(selectedSlot === slot ? null : slot)
  }

  const handleCardSelect = (card: PlayerCard) => {
    if (!selectedSlot) return

    if (selectedSlot.startsWith("bench")) {
      const idx = parseInt(selectedSlot.replace("bench", ""))
      const newBench = [...bench]
      newBench[idx] = card
      setBench(newBench)
    } else {
      const slot = selectedSlot as SlotKey
      const slotConfig = FORMATION_SLOTS.find((s) => s.key === slot)
      if (slotConfig && card.player.position !== slotConfig.position) return
      setStarters({ ...starters, [slot]: card })
    }
    setSelectedSlot(null)
  }

  const handleRemoveCard = (slot: SlotKey | "bench0" | "bench1" | "bench2") => {
    if (slot.startsWith("bench")) {
      const idx = parseInt(slot.replace("bench", ""))
      const newBench = [...bench]
      newBench[idx] = null
      setBench(newBench)
    } else {
      setStarters({ ...starters, [slot as SlotKey]: null })
    }
  }

  const isSquadComplete = Object.values(starters).every(Boolean)

  const handleSave = () => {
    if (!isSquadComplete) return
    onSave({
      id: `squad-${Date.now()}`,
      userId: "",
      starters: starters as { gk: PlayerCard; def1: PlayerCard; def2: PlayerCard; def3: PlayerCard; mid1: PlayerCard; mid2: PlayerCard; mid3: PlayerCard; fwd1: PlayerCard },
      bench: bench,
      captainCardId: captainId,
    })
  }

  const getPositionFilter = (): Position | null => {
    if (!selectedSlot || selectedSlot.startsWith("bench")) return null
    const slot = FORMATION_SLOTS.find((s) => s.key === selectedSlot)
    return slot?.position || null
  }

  const positionFilter = getPositionFilter()
  const filteredAvailable = positionFilter
    ? availableCards.filter((c) => c.player.position === positionFilter)
    : availableCards

  return (
    <div className="max-w-6xl mx-auto p-4">
      <div className="text-center mb-8">
        <h2 className="text-3xl font-black text-white mb-2">Build Your Squad</h2>
        <p className="text-muted">1-3-3-1 Formation / Select your starting 8 + 3 bench</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Formation pitch */}
        <div className="lg:col-span-2">
          <div className="relative bg-gradient-to-b from-pitch-green to-pitch-dark rounded-3xl p-6 min-h-[500px] overflow-hidden">
            {/* Pitch markings */}
            <div className="absolute inset-4 border-2 border-white/20 rounded-2xl" />
            <div className="absolute top-1/2 left-4 right-4 h-px bg-white/20" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-24 h-24 border-2 border-white/20 rounded-full" />

            {/* Formation slots */}
            <div className="relative grid grid-rows-4 gap-4 h-full min-h-[450px]">
              {[1, 2, 3, 4].map((row) => (
                <div key={row} className="flex items-center justify-center gap-8">
                  {FORMATION_SLOTS.filter((s) => s.row === row).map((slot) => {
                    const card = starters[slot.key]
                    const isSelected = selectedSlot === slot.key
                    return (
                      <div key={slot.key} className="relative">
                        {card ? (
                          <div className="relative">
                            <PlayerCardComponent
                              player={card.player}
                              card={card}
                              size="sm"
                              onClick={() => handleSlotClick(slot.key)}
                              selected={isSelected}
                              isCaptain={captainId === card.id}
                            />
                            <div className="flex gap-1 mt-1 justify-center">
                              <button
                                onClick={(e) => { e.stopPropagation(); setCaptainId(card.id) }}
                                className={cn(
                                  "text-[10px] px-1.5 py-0.5 rounded font-bold transition-colors",
                                  captainId === card.id
                                    ? "bg-yellow-500 text-black"
                                    : "bg-white/10 text-white/60 hover:bg-white/20"
                                )}
                              >
                                C
                              </button>
                              <button
                                onClick={(e) => { e.stopPropagation(); handleRemoveCard(slot.key) }}
                                className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/20 text-red-400 hover:bg-red-500/40 font-bold"
                              >
                                X
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleSlotClick(slot.key)}
                            className={cn(
                              "w-28 h-40 rounded-xl border-2 border-dashed flex flex-col items-center justify-center transition-all",
                              isSelected
                                ? "border-primary bg-primary/10 scale-105"
                                : "border-white/20 hover:border-white/40"
                            )}
                          >
                            <span className="text-white/40 text-sm font-bold">{slot.label}</span>
                            <span className="text-white/20 text-xs mt-1">{slot.position}</span>
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>

          {/* Bench */}
          <div className="mt-4 bg-card border border-card-border rounded-2xl p-4">
            <h3 className="text-sm font-bold text-white mb-3">Bench (3 reserves)</h3>
            <div className="flex gap-3">
              {bench.map((card, i) => {
                const benchSlot = `bench${i}` as "bench0" | "bench1" | "bench2"
                const isSelected = selectedSlot === benchSlot
                return card ? (
                  <div key={i} className="relative">
                    <PlayerCardComponent
                      player={card.player}
                      card={card}
                      size="sm"
                      onClick={() => handleSlotClick(benchSlot)}
                      selected={isSelected}
                    />
                    <button
                      onClick={() => handleRemoveCard(benchSlot)}
                      className="absolute -top-1 -right-1 w-5 h-5 bg-red-500 rounded-full text-white text-xs flex items-center justify-center"
                    >
                      X
                    </button>
                  </div>
                ) : (
                  <button
                    key={i}
                    onClick={() => handleSlotClick(benchSlot)}
                    className={cn(
                      "w-28 h-40 rounded-xl border-2 border-dashed flex items-center justify-center",
                      isSelected
                        ? "border-primary bg-primary/10"
                        : "border-card-border hover:border-white/30"
                    )}
                  >
                    <span className="text-white/30 text-xs">Bench {i + 1}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* Available cards panel */}
        <div className="bg-card border border-card-border rounded-2xl p-4 max-h-[700px] overflow-y-auto">
          <h3 className="text-sm font-bold text-white mb-1">
            {selectedSlot
              ? `Select a ${positionFilter || "player"} for ${selectedSlot}`
              : "Your Cards"}
          </h3>
          <p className="text-muted text-xs mb-4">
            {filteredAvailable.length} available
          </p>

          {selectedSlot && (
            <div className="flex flex-wrap gap-2 mb-3">
              {(["GK", "DEF", "MID", "FWD"] as Position[]).map((pos) => {
                const count = availableCards.filter((c) => c.player.position === pos).length
                return (
                  <span key={pos} className="text-[10px] text-muted bg-white/5 px-2 py-1 rounded">
                    {pos}: {count}
                  </span>
                )
              })}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            {filteredAvailable.map((card) => (
              <PlayerCardComponent
                key={card.id}
                player={card.player}
                card={card}
                size="sm"
                onClick={() => handleCardSelect(card)}
                className={cn(
                  selectedSlot && "hover:ring-2 hover:ring-primary"
                )}
              />
            ))}
          </div>

          {filteredAvailable.length === 0 && selectedSlot && (
            <p className="text-muted text-sm text-center py-8">
              No {positionFilter} cards available.
              Trade on the marketplace to get more!
            </p>
          )}
        </div>
      </div>

      {/* Save button */}
      <div className="mt-8 text-center">
        <Button
          size="lg"
          onClick={handleSave}
          disabled={!isSquadComplete}
        >
          {isSquadComplete ? "Save Squad" : `Fill all positions (${Object.values(starters).filter(Boolean).length}/8)`}
        </Button>
      </div>
    </div>
  )
}
