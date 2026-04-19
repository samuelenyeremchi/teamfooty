"use client"

import { useState, useMemo } from "react"
import { PlayerCard, Position, Squad } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { HelpButton } from "@/components/ui/help-button"
import { cn } from "@/lib/utils"

interface TeamBuilderProps {
  cards: PlayerCard[]
  onSave: (squad: Squad) => void
  initialSquad?: {
    formationId?: string
    starters: Record<string, PlayerCard | null>
    bench: (PlayerCard | null)[]
    captainCardId: string | null
  }
}

// All supported formations: GK is always 1, total outfield = 7
type FormationId = "1-3-3-1" | "1-3-2-2" | "1-2-3-2" | "1-2-2-3"

interface FormationConfig {
  id: FormationId
  label: string
  description: string
  def: number
  mid: number
  fwd: number
}

const FORMATIONS: FormationConfig[] = [
  { id: "1-3-3-1", label: "1-3-3-1", description: "Balanced", def: 3, mid: 3, fwd: 1 },
  { id: "1-3-2-2", label: "1-3-2-2", description: "Solid defense, twin strikers", def: 3, mid: 2, fwd: 2 },
  { id: "1-2-3-2", label: "1-2-3-2", description: "Midfield control", def: 2, mid: 3, fwd: 2 },
  { id: "1-2-2-3", label: "1-2-2-3", description: "All-out attack", def: 2, mid: 2, fwd: 3 },
]

interface Slot {
  key: string
  position: Position
  label: string
  row: number
  col: number
  totalInRow: number
}

function buildSlots(formation: FormationConfig): Slot[] {
  const slots: Slot[] = []

  // Row 4: GK (always 1)
  slots.push({ key: "gk", position: "GK", label: "GK", row: 4, col: 1, totalInRow: 1 })

  // Row 3: Defenders
  for (let i = 0; i < formation.def; i++) {
    slots.push({
      key: `def${i + 1}`,
      position: "DEF",
      label: formation.def === 3 ? ["LB", "CB", "RB"][i] : ["CB", "CB"][i],
      row: 3,
      col: i + 1,
      totalInRow: formation.def,
    })
  }

  // Row 2: Midfielders
  for (let i = 0; i < formation.mid; i++) {
    slots.push({
      key: `mid${i + 1}`,
      position: "MID",
      label: formation.mid === 3 ? ["LM", "CM", "RM"][i] : ["CM", "CM"][i],
      row: 2,
      col: i + 1,
      totalInRow: formation.mid,
    })
  }

  // Row 1: Forwards
  for (let i = 0; i < formation.fwd; i++) {
    slots.push({
      key: `fwd${i + 1}`,
      position: "FWD",
      label: formation.fwd === 3 ? ["LW", "ST", "RW"][i] : formation.fwd === 2 ? ["ST", "ST"][i] : "ST",
      row: 1,
      col: i + 1,
      totalInRow: formation.fwd,
    })
  }

  return slots
}

// All possible slot keys across all formations
type SlotKey = string

export function TeamBuilder({ cards, onSave, initialSquad }: TeamBuilderProps) {
  const savedFormation = initialSquad?.formationId
    ? FORMATIONS.find((f) => f.id === initialSquad.formationId) || FORMATIONS[0]
    : FORMATIONS[0]
  const [formation, setFormation] = useState<FormationConfig>(savedFormation)
  const [starters, setStarters] = useState<Record<string, PlayerCard | null>>(initialSquad?.starters || {})
  const [bench, setBench] = useState<(PlayerCard | null)[]>(initialSquad?.bench || [null, null, null])
  const [captainId, setCaptainId] = useState<string | null>(initialSquad?.captainCardId || null)
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null)

  const slots = useMemo(() => buildSlots(formation), [formation])
  const totalStarters = slots.length // always 8 (1 GK + 7 outfield)

  const handleFormationChange = (f: FormationConfig) => {
    // When changing formation, keep GK and clear outfield that doesn't fit
    const newStarters: Record<string, PlayerCard | null> = {}
    const newSlots = buildSlots(f)

    for (const slot of newSlots) {
      // Try to carry over matching slot
      if (starters[slot.key] && starters[slot.key]!.player.position === slot.position) {
        newStarters[slot.key] = starters[slot.key]
      } else {
        newStarters[slot.key] = null
      }
    }

    setStarters(newStarters)
    setFormation(f)
    setSelectedSlot(null)
  }

  const assignedCardIds = new Set([
    ...Object.values(starters).filter(Boolean).map((c) => c!.id),
    ...bench.filter(Boolean).map((c) => c!.id),
  ])

  const availableCards = cards.filter((c) => !assignedCardIds.has(c.id))

  const handleSlotClick = (slot: string) => {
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
      const slotConfig = slots.find((s) => s.key === selectedSlot)
      if (slotConfig && card.player.position !== slotConfig.position) return
      setStarters({ ...starters, [selectedSlot]: card })
    }
    setSelectedSlot(null)
  }

  const handleRemoveCard = (slot: string) => {
    if (slot.startsWith("bench")) {
      const idx = parseInt(slot.replace("bench", ""))
      const newBench = [...bench]
      newBench[idx] = null
      setBench(newBench)
    } else {
      setStarters({ ...starters, [slot]: null })
    }
  }

  const filledCount = slots.filter((s) => starters[s.key]).length
  const isSquadComplete = filledCount === totalStarters

  const handleSave = () => {
    if (!isSquadComplete) return
    onSave({
      id: `squad-${Date.now()}`,
      userId: "",
      formationId: formation.id,
      starters: {
        gk: starters.gk || null,
        def1: starters.def1 || null,
        def2: starters.def2 || null,
        def3: starters.def3 || null,
        def4: starters.def4 || null,
        mid1: starters.mid1 || null,
        mid2: starters.mid2 || null,
        mid3: starters.mid3 || null,
        mid4: starters.mid4 || null,
        fwd1: starters.fwd1 || null,
        fwd2: starters.fwd2 || null,
        fwd3: starters.fwd3 || null,
      },
      bench,
      captainCardId: captainId,
    })
  }

  const getPositionFilter = (): Position | null => {
    if (!selectedSlot || selectedSlot.startsWith("bench")) return null
    const slot = slots.find((s) => s.key === selectedSlot)
    return slot?.position || null
  }

  const positionFilter = getPositionFilter()
  const filteredAvailable = positionFilter
    ? availableCards.filter((c) => c.player.position === positionFilter)
    : availableCards

  return (
    <div className="max-w-6xl mx-auto p-4">
      <div className="text-center mb-6">
        <div className="flex items-center justify-center gap-3 mb-2">
          <h2 className="text-3xl font-black text-white">Build Your Squad</h2>
          <HelpButton name="team" size="sm" />
        </div>
        <p className="text-muted">Choose your formation and select your starting 8 + 3 bench</p>
      </div>

      {/* Formation selector */}
      <div className="flex flex-wrap justify-center gap-2 mb-6">
        {FORMATIONS.map((f) => (
          <button
            key={f.id}
            onClick={() => handleFormationChange(f)}
            className={cn(
              "px-4 py-2.5 rounded-xl text-sm font-bold transition-all border",
              formation.id === f.id
                ? "bg-primary text-white border-primary"
                : "bg-card text-muted border-card-border hover:border-white/30"
            )}
          >
            <span className="block">{f.label}</span>
            <span className={cn(
              "text-[10px] font-normal block",
              formation.id === f.id ? "text-white/70" : "text-muted"
            )}>
              {f.description}
            </span>
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Formation pitch */}
        <div className="lg:col-span-2">
          <div className="relative bg-gradient-to-b from-pitch-green to-pitch-dark rounded-3xl p-3 sm:p-6 min-h-[420px] sm:min-h-[500px] overflow-hidden">
            {/* Pitch markings */}
            <div className="absolute inset-4 border-2 border-white/20 rounded-2xl" />
            <div className="absolute top-1/2 left-4 right-4 h-px bg-white/20" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-24 h-24 border-2 border-white/20 rounded-full" />

            {/* Formation slots */}
            <div className="relative grid grid-rows-4 gap-2 sm:gap-4 h-full min-h-[380px] sm:min-h-[450px]">
              {[1, 2, 3, 4].map((row) => {
                const rowSlots = slots.filter((s) => s.row === row)
                return (
                  <div key={row} className="flex items-center justify-center gap-2 sm:gap-8">
                    {rowSlots.map((slot) => {
                      const card = starters[slot.key] || null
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
                                  title="Captain earns 1.5x fantasy points"
                                  className={cn(
                                    "text-[10px] px-1.5 py-0.5 rounded font-bold transition-colors",
                                    captainId === card.id
                                      ? "bg-yellow-500 text-black"
                                      : "bg-white/10 text-white/60 hover:bg-white/20"
                                  )}
                                >
                                  {captainId === card.id ? "C (1.5x)" : "C"}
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
                                "w-20 h-28 sm:w-28 sm:h-40 rounded-xl border-2 border-dashed flex flex-col items-center justify-center transition-all",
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
                )
              })}
            </div>
          </div>

          {/* Bench */}
          <div className="mt-4 bg-card border border-card-border rounded-2xl p-4">
            <h3 className="text-sm font-bold text-white mb-3">Bench (3 reserves)</h3>
            <div className="flex gap-3">
              {bench.map((card, i) => {
                const benchSlot = `bench${i}`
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
                      "w-20 h-28 sm:w-28 sm:h-40 rounded-xl border-2 border-dashed flex items-center justify-center",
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
            <div className="text-center py-8">
              <p className="text-3xl mb-2">&#9917;</p>
              <p className="text-white font-bold mb-1">No {positionFilter || ""} cards available</p>
              <p className="text-muted text-sm mb-4">Head to the marketplace to trade for more players!</p>
              <Button variant="outline" size="sm" onClick={() => window.location.href = "/marketplace"}>
                Go to Marketplace
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Captain info + Save button */}
      <div className="mt-8 text-center">
        {captainId ? (
          <p className="text-yellow-400 text-sm mb-3 font-medium">
            Captain earns 1.5x fantasy points — choose wisely!
          </p>
        ) : isSquadComplete ? (
          <p className="text-muted text-sm mb-3">
            Tip: Tap &quot;C&quot; on a player to set them as captain (1.5x points)
          </p>
        ) : null}
        <Button
          size="lg"
          onClick={handleSave}
          disabled={!isSquadComplete}
        >
          {isSquadComplete ? `Save Squad (${formation.label})` : `Fill all positions (${filledCount}/${totalStarters})`}
        </Button>
      </div>
    </div>
  )
}
