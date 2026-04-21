"use client"

import { useState, useEffect } from "react"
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
  const [saveToast, setSaveToast] = useState<"saving" | "saved" | "error" | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  // Auto-dismiss toast
  useEffect(() => {
    if (saveToast === "saved") {
      const timer = setTimeout(() => setSaveToast(null), 2000)
      return () => clearTimeout(timer)
    }
    if (saveToast === "error") {
      const timer = setTimeout(() => setSaveToast(null), 4000)
      return () => clearTimeout(timer)
    }
  }, [saveToast])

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
        <h2 className="text-3xl font-black text-foreground mb-4">No Cards Yet</h2>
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
    setSaveToast("saving")
    setSaveError(null)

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
      setSaveToast("error")
      setSaveError("Not signed in")
      return
    }

    try {
      const res = await authFetch("/api/squad", {
        method: "POST",
        body: JSON.stringify({ userId: state.userId, squad: state.squad }),
      })
      const data = await res.json()
      if (!res.ok) {
        setSaveToast("error")
        setSaveError(data.error || "Failed to save")
        return
      }
    } catch {
      setSaveToast("error")
      setSaveError("Network error")
      return
    }

    setSaveToast("saved")
  }

  return (
    <div className="relative">
      <TeamBuilder cards={cards} onSave={handleSave} initialSquad={initialSquad} />

      {/* Save toast */}
      {saveToast && (
        <div className="fixed top-20 left-1/2 z-50 toast-animate">
          <div className={`px-4 py-2 rounded-lg shadow-lg flex items-center gap-2 text-sm font-medium ${
            saveToast === "saving"
              ? "bg-card border border-card-border text-muted"
              : saveToast === "saved"
              ? "bg-card border border-primary/40 text-primary"
              : "bg-card border border-state-danger/40 text-state-danger"
          }`}>
            {saveToast === "saving" && (
              <>
                <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                <span>Saving...</span>
              </>
            )}
            {saveToast === "saved" && (
              <>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>
                <span>Saved</span>
              </>
            )}
            {saveToast === "error" && (
              <>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                <span>{saveError || "Save failed"}</span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
