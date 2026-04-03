"use client"

import { useState } from "react"
import { PlayerCard, Squad } from "@/types"
import { generatePack } from "@/lib/pack-generator"
import { TeamBuilder } from "@/components/team/team-builder"
import { Button } from "@/components/ui/button"

export default function TeamPage() {
  // Demo: generate a pack's worth of cards for the team builder
  const [cards] = useState<PlayerCard[]>(() => {
    const pack = generatePack("demo-user", 5000)
    return pack.cards
  })
  const [squad, setSquad] = useState<Squad | null>(null)
  const [saved, setSaved] = useState(false)

  const handleSave = (newSquad: Squad) => {
    setSquad(newSquad)
    setSaved(true)
  }

  if (saved && squad) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-8 text-center">
        <div className="text-5xl mb-4">&#9989;</div>
        <h2 className="text-3xl font-black text-white mb-2">Squad Saved!</h2>
        <p className="text-muted mb-8">
          Your starting 8 will earn fantasy points when World Cup matches are played.
          {squad.captainCardId && " Your captain earns 1.5x points."}
        </p>
        <div className="flex justify-center gap-4">
          <Button onClick={() => setSaved(false)}>Edit Squad</Button>
          <Button variant="secondary" onClick={() => window.location.href = "/marketplace"}>
            Visit Marketplace
          </Button>
        </div>
      </div>
    )
  }

  return <TeamBuilder cards={cards} onSave={handleSave} />
}
