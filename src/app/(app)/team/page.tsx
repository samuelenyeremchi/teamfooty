"use client"

import { useState } from "react"
import { useAppStore } from "@/lib/store"
import { Squad } from "@/types"
import { TeamBuilder } from "@/components/team/team-builder"
import { Button } from "@/components/ui/button"
import { useRouter } from "next/navigation"
import { useAuthFetch } from "@/lib/auth-fetch"

export default function TeamPage() {
  const router = useRouter()
  const authFetch = useAuthFetch()
  const { cards, hasClaimed, squad, setSquadSlot, setCaptain } = useAppStore()
  const [saved, setSaved] = useState(false)

  // Build initial starters from saved squad (all possible slots)
  const allSlots = ["gk", "def1", "def2", "def3", "def4", "mid1", "mid2", "mid3", "mid4", "fwd1", "fwd2", "fwd3"] as const
  const initialSquad = {
    formationId: squad.formationId || "1-3-3-1",
    starters: Object.fromEntries(
      allSlots.map((slot) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const cardId = (squad as any)[slot] as string | null
        const card = cardId ? cards.find((c) => c.id === cardId) : null
        return [slot, card || null]
      })
    ),
    bench: squad.bench.map((id) => id ? cards.find((c) => c.id === id) || null : null),
    captainCardId: squad.captainCardId,
  }

  // If user hasn't claimed a pack yet, redirect them
  if (!hasClaimed || cards.length === 0) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-20 text-center">
        <div className="text-6xl mb-6">&#9917;</div>
        <h2 className="text-3xl font-black text-white mb-4">No Cards Yet</h2>
        <p className="text-muted mb-8">
          Claim your free pack first to get player cards, then come back to build your team.
        </p>
        <Button size="lg" onClick={() => router.push("/profile")}>
          Claim Free Pack
        </Button>
      </div>
    )
  }

  const handleSave = async (newSquad: Squad) => {
    // Persist each slot to the store
    const allSlotKeys = ["gk", "def1", "def2", "def3", "def4", "mid1", "mid2", "mid3", "mid4", "fwd1", "fwd2", "fwd3"]
    for (const slot of allSlotKeys) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const card = (newSquad.starters as any)[slot]
      setSquadSlot(slot, card?.id || null)
    }
    // Save formation ID
    useAppStore.setState((state) => ({
      squad: { ...state.squad, formationId: (newSquad as unknown as { formationId?: string }).formationId || "1-3-3-1" }
    }))

    // Bench
    newSquad.bench.forEach((card, i) => {
      setSquadSlot(`bench${i}`, card?.id || null)
    })

    // Captain
    setCaptain(newSquad.captainCardId)

    // Read updated state and persist to server with auth token
    const state = useAppStore.getState()
    if (!state.userId) {
      alert("Not signed in — please sign in to save your squad.")
      return
    }

    try {
      const res = await authFetch("/api/squad", {
        method: "POST",
        body: JSON.stringify({ userId: state.userId, squad: state.squad }),
      })
      const data = await res.json()
      if (!res.ok) {
        alert(data.error || "Failed to save squad. Please try again.")
        return
      }
    } catch (err) {
      alert("Network error saving squad. Please try again.")
      console.error(err)
      return
    }

    setSaved(true)
  }

  if (saved) {
    return (
      <div className="max-w-2xl mx-auto p-4 pt-8 text-center">
        <div className="text-5xl mb-4">&#9989;</div>
        <h2 className="text-3xl font-black text-white mb-2">Squad Saved!</h2>
        <p className="text-muted mb-8">
          Your starting 8 will earn fantasy points when World Cup matches are played.
        </p>
        <div className="flex justify-center gap-4">
          <Button onClick={() => setSaved(false)}>Edit Squad</Button>
          <Button variant="secondary" onClick={() => router.push("/marketplace")}>
            Visit Marketplace
          </Button>
          <Button variant="outline" onClick={() => router.push("/leaderboard")}>
            View Leaderboard
          </Button>
        </div>
      </div>
    )
  }

  return <TeamBuilder cards={cards} onSave={handleSave} initialSquad={initialSquad} />
}
