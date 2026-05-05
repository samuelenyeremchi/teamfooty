"use client"

import { useEffect, useMemo, useState } from "react"
import { useAppStore } from "@/lib/store"
import { Squad } from "@/types"
import { TeamBuilder } from "@/components/team/team-builder"
import { StatCompPicker } from "@/components/team/stat-comp-picker"
import { CompDropdown } from "@/components/ui/comp-dropdown"
import { DetailsBand } from "@/components/team/details-band"
import { LogsSection } from "@/components/team/logs-section"
import { AnalyzeSection } from "@/components/team/analyze-section"
import { Button } from "@/components/ui/button"
import { useRouter } from "next/navigation"
import { useAuthFetch } from "@/lib/auth-fetch"
import { calculateSquadStrength } from "@/lib/scoring"
import { getStarterSlotKeys } from "@/lib/formations"
import {
  ACTIVE_COMPETITIONS,
  DEFAULT_COMP_ID,
  getCompMeta,
} from "@/lib/competitions-meta"
import type { PlayerCard } from "@/types"

interface RoundInfo {
  id: string
  roundLabel: string
  lockAt: string
}

export default function TeamPage() {
  const router = useRouter()
  const authFetch = useAuthFetch()
  const { cards, hasClaimed, squad, setSquadSlot, setCaptain, userId } = useAppStore()
  const [selectedCompId, setSelectedCompId] = useState<string>(DEFAULT_COMP_ID)
  const [saveToast, setSaveToast] = useState<"saving" | "saved" | "error" | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  // Per-comp round metadata — fetched on comp change so the StatComp
  // picker knows which round to scope picks to + when it locks.
  const [roundInfo, setRoundInfo] = useState<{ currentRoundId: string | null; rounds: RoundInfo[] } | null>(null)
  // The compId whose data is currently in roundInfo. Used to derive
  // `roundLoading` (selectedCompId ahead of fetchedCompId == loading)
  // without setRoundLoading(true) inside the effect — React 19 lint
  // forbids synchronous setState in effect bodies.
  const [fetchedCompId, setFetchedCompId] = useState<string | null>(null)
  const roundLoading = fetchedCompId !== selectedCompId

  // Comp metadata for the active selection. Drives the page title
  // (via CompDropdown) + which sub-component renders below.
  const comp = getCompMeta(selectedCompId)

  // Auto-dismiss save toast (only relevant on Vicente's; stat comps
  // surface their own status row).
  useEffect(() => {
    if (saveToast === "saved") {
      const t = setTimeout(() => setSaveToast(null), 2000)
      return () => clearTimeout(t)
    }
    if (saveToast === "error") {
      const t = setTimeout(() => setSaveToast(null), 4000)
      return () => clearTimeout(t)
    }
  }, [saveToast])

  // Fetch rounds whenever comp changes. Stat comps need round + lock
  // info; Vicente's also benefits (lock countdown chip alongside the
  // existing builder header) but currently only StatCompPicker reads it.
  useEffect(() => {
    let cancelled = false
    fetch(`/api/competition-rounds?compId=${selectedCompId}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return
        setRoundInfo({
          currentRoundId: d.currentRoundId ?? null,
          rounds: d.rounds ?? [],
        })
        setFetchedCompId(selectedCompId)
      })
      .catch(() => {
        if (cancelled) return
        setRoundInfo({ currentRoundId: null, rounds: [] })
        setFetchedCompId(selectedCompId)
      })
    return () => { cancelled = true }
  }, [selectedCompId])

  // Vicente's-only: build initial squad shape from store. allSlots is
  // declared inside the memo callback so it's not part of the dep
  // array (top-level const would create a new array each render and
  // bust the memo).
  const initialSquad = useMemo(() => {
    const allSlots = ["gk", "def1", "def2", "def3", "def4", "mid1", "mid2", "mid3", "mid4", "fwd1", "fwd2", "fwd3"] as const
    return {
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
  }, [squad, cards])

  // Squad strength for Vicente's details band. Hoisted above the
  // empty-state early return so React's rules-of-hooks rule is
  // satisfied — every render path calls these memos in the same order.
  const squadStrength = useMemo(() => {
    const cardById = new Map<string, PlayerCard>(cards.map((c) => [c.id, c]))
    const slotKeys = getStarterSlotKeys(squad.formationId || "1-3-3-1")
    type SquadRec = Record<string, string | null | unknown>
    const squadRec = squad as SquadRec
    const starters = slotKeys
      .map((k) => squadRec[k])
      .filter((v): v is string => typeof v === "string")
      .map((id) => cardById.get(id))
      .filter((c): c is PlayerCard => Boolean(c))
    const benchIds = (squad.bench ?? []) as (string | null)[]
    const benchCards = benchIds
      .filter((id): id is string => typeof id === "string")
      .map((id) => cardById.get(id))
      .filter((c): c is PlayerCard => Boolean(c))
    return calculateSquadStrength(starters, benchCards, squad.captainCardId ?? null)
  }, [cards, squad])

  // Captain name for Vicente's details band. Same hoist rationale.
  const captainName = useMemo(() => {
    if (!squad.captainCardId) return null
    const c = cards.find((card) => card.id === squad.captainCardId)
    return c?.player.shortName ?? null
  }, [cards, squad.captainCardId])

  // Empty-state — same gate as before, applies regardless of comp.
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

  // ---- Vicente's save (existing flow, unchanged behaviour) ---------------

  const handleSaveVicentes = async (newSquad: Squad) => {
    setSaveToast("saving")
    setSaveError(null)
    const allSlotKeys = ["gk", "def1", "def2", "def3", "def4", "mid1", "mid2", "mid3", "mid4", "fwd1", "fwd2", "fwd3"]
    for (const slot of allSlotKeys) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const card = (newSquad.starters as any)[slot]
      setSquadSlot(slot, card?.id || null)
    }
    useAppStore.setState((state) => ({
      squad: { ...state.squad, formationId: (newSquad as unknown as { formationId?: string }).formationId || "1-3-3-1" },
    }))
    newSquad.bench.forEach((card, i) => {
      setSquadSlot(`bench${i}`, card?.id || null)
    })
    setCaptain(newSquad.captainCardId)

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

  // ---- Render ------------------------------------------------------------

  const compOptions = ACTIVE_COMPETITIONS.map((c) => ({
    key: c.id,
    label: c.name,
  }))

  const currentRound = roundInfo?.rounds.find((r) => r.id === roundInfo.currentRoundId) ?? null
  const currentRoundLabel = currentRound?.roundLabel ?? null
  const currentLockAt = currentRound ? new Date(currentRound.lockAt) : null

  return (
    <div className="relative">
      {/* Comp switcher — full-width dropdown title. No trailing lock
          chip (banner above main handles "lock approaching" globally).
          Comp options capitalized in the menu. */}
      <div className="px-5 md:px-10 pt-5 md:pt-6 pb-3 border-b border-border-subtle">
        <CompDropdown
          mode="page"
          selectedKey={selectedCompId}
          options={compOptions}
          onChange={setSelectedCompId}
          subtitle={comp?.subtitle}
          fullWidth
        />
      </div>

      {/* Comp body */}
      {comp?.kind === "lineup" ? (
        <>
          {/* Linear flow per spec: pitch → bench → details band →
              available, all rendered inside TeamBuilder. Logs and
              Analyze sit below. */}
          <TeamBuilder
            cards={cards}
            onSave={handleSaveVicentes}
            initialSquad={initialSquad}
            compId={comp.id}
            detailsBand={
              <DetailsBand
                variant="vicentes"
                fields={{
                  lastRoundPoints: null,
                  currentRoundLabel: currentRoundLabel,
                  currentRoundPoints: null,
                  projectedPoints: null,
                  captainName,
                  formationId: squad.formationId || "1-3-3-1",
                  squadStrength,
                }}
              />
            }
          />
          <div className="px-5 md:px-10 pb-16 space-y-6">
            <LogsSection compId={comp.id} userId={userId} />
            <AnalyzeSection comp={comp} />
          </div>
        </>
      ) : comp ? (
        roundLoading ? (
          <div className="px-5 md:px-10 py-12 text-center text-muted text-sm">
            Loading round…
          </div>
        ) : roundInfo?.currentRoundId ? (
          <>
            <StatCompPicker
              comp={comp}
              roundId={roundInfo.currentRoundId}
              lockAt={currentLockAt}
            />
            <div className="px-5 md:px-10 pb-16 space-y-6">
              <DetailsBand
                variant="stat"
                fields={{
                  lastRoundPoints: null,
                  currentRoundLabel: currentRoundLabel,
                  currentRoundPoints: null,
                  projectedPoints: null,
                }}
              />
              <LogsSection compId={comp.id} userId={userId} />
              <AnalyzeSection comp={comp} />
            </div>
          </>
        ) : (
          <div className="px-5 md:px-10 py-12 text-center text-muted text-sm">
            All rounds for {comp.name} are locked. Picks open at the next round.
          </div>
        )
      ) : (
        <div className="px-5 md:px-10 py-12 text-center text-muted text-sm">
          Unknown competition.
        </div>
      )}

      {/* Save toast — Vicente's only */}
      {saveToast && comp?.kind === "lineup" && (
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
