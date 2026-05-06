"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Pencil, Check } from "lucide-react"
import { PlayerCard, Squad, getPlayerPositions } from "@/types"
import { Button } from "@/components/ui/button"
import { FORMATIONS, type FormationConfig } from "@/lib/formations"
import { compAccent, DEFAULT_COMP_ID } from "@/lib/competitions-meta"
import { useAppStore } from "@/lib/store"
import { type Slot } from "./pitch-slots"
import { MobilePitch, DesktopPitch } from "./pitch-views"
import { SaveSquadPrompt } from "./save-squad-prompt"
import { BenchSection } from "./bench-section"
import { AvailableCardsSection } from "./available-cards-section"
import { FormationPicker } from "./formation-picker"

interface TeamBuilderProps {
  cards: PlayerCard[]
  onSave: (squad: Squad) => void
  initialSquad?: {
    formationId?: string
    starters: Record<string, PlayerCard | null>
    bench: (PlayerCard | null)[]
    captainCardId: string | null
  }
  /** Vicente's comp id — wires the in-pitch Lineup Fill toggle to the
   *  right per-comp localStorage key. Optional so the builder still
   *  works without it (toggle is hidden in that case). */
  compId?: string
  /** Page-owned content rendered between Bench and Available so the
   *  linear flow reads pitch → bench → details → available. The page
   *  passes the DetailsBand here. */
  detailsBand?: React.ReactNode
}

function buildSlots(formation: FormationConfig): Slot[] {
  const slots: Slot[] = []

  // Row 4: GK (always 1)
  slots.push({ key: "gk", position: "GK", label: "GK", row: 4, col: 1, totalInRow: 1 })

  // Row 3: Defenders — role labels: LB/CB/RB for three, CB/CB for two.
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

  // Row 2: Midfielders — LM/CM/RM or CM/CM.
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

  // Row 1: Forwards — LW/ST/RW, ST/ST, or just ST.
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

export function TeamBuilder({ cards, onSave, initialSquad, compId, detailsBand }: TeamBuilderProps) {
  // Per-comp pitch accent — Sprint-1 token consumed via the helper.
  // Vicente's keeps acid-lime as its signature comp colour (decoupled
  // from --brand under the v6 cobalt pivot); future stat-comp pitches
  // (if/when they reuse this builder) inherit their own accent. Falls
  // back to DEFAULT_COMP_ID's accent when no compId is supplied so the
  // chrome never goes unlit.
  const accent = compAccent(compId ?? DEFAULT_COMP_ID)
  const savedFormation = initialSquad?.formationId
    ? FORMATIONS.find((f) => f.id === initialSquad.formationId) || FORMATIONS[0]
    : FORMATIONS[0]
  const [formation, setFormation] = useState<FormationConfig>(savedFormation)
  const [showFormationPicker, setShowFormationPicker] = useState(false)
  const [starters, setStarters] = useState<Record<string, PlayerCard | null>>(initialSquad?.starters || {})
  const [bench, setBench] = useState<(PlayerCard | null)[]>(initialSquad?.bench || [null, null, null])
  const [captainId, setCaptainId] = useState<string | null>(initialSquad?.captainCardId || null)
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null)
  // Pitch-card metric toggle: default to the FIFA rating; the user can
  // flip to "avg points" once matches start to optimise their squad
  // by real performance rather than card rating. Pre-tournament the
  // avg view shows "—" everywhere (honest empty state).
  const [pitchMetric, setPitchMetric] = useState<"rating" | "avgPoints">("rating")
  const [avgPoints, setAvgPoints] = useState<Record<string, number | null>>({})

  const slots = useMemo(() => buildSlots(formation), [formation])
  const totalStarters = slots.length

  const handleFormationChange = (f: FormationConfig) => {
    // Keep players that still fit the new formation's position/slot key.
    const newStarters: Record<string, PlayerCard | null> = {}
    const newSlots = buildSlots(f)
    for (const slot of newSlots) {
      if (starters[slot.key] && getPlayerPositions(starters[slot.key]!.player).includes(slot.position)) {
        newStarters[slot.key] = starters[slot.key]
      } else {
        newStarters[slot.key] = null
      }
    }
    setStarters(newStarters)
    setFormation(f)
    setSelectedSlot(null)
    setShowFormationPicker(false)
  }

  const assignedCardIds = new Set([
    ...Object.values(starters).filter(Boolean).map((c) => c!.id),
    ...bench.filter(Boolean).map((c) => c!.id),
  ])
  const availableCards = cards.filter((c) => !assignedCardIds.has(c.id))

  const handleSlotClick = (slot: string) => {
    setSelectedSlot(selectedSlot === slot ? null : slot)
  }

  // Unified card tap:
  //   - If a slot is selected, the card goes there (swap-safe: whatever
  //     was in the slot returns to the card's source slot when possible,
  //     falls to the first empty bench slot otherwise).
  //   - If no slot is selected:
  //     * Tapping a card already in the lineup selects its slot (so the
  //       next tap can be a swap partner).
  //     * Tapping an unassigned (available) or bench card auto-fills the
  //       first empty lineup slot of that position, else the first empty
  //       bench slot.
  //
  // This replaces the old "must select a slot first" flow, which didn't
  // allow swapping a lineup player with a bench player in one motion.
  const handleCardSelect = (card: PlayerCard) => {
    const fromBenchIdx = bench.findIndex((b) => b?.id === card.id)
    const fromSlotKey = (Object.entries(starters).find(([, c]) => c?.id === card.id) ?? [undefined])[0] as string | undefined

    // ---- No slot selected — auto-fill or select ----
    if (!selectedSlot) {
      // Tapping a lineup card just primes a swap — keep the old
      // "select the slot" behaviour.
      if (fromSlotKey) {
        setSelectedSlot(fromSlotKey)
        return
      }

      // Bench or available → drop into first empty matching lineup
      // slot. Versatile players (positions array length > 1) try
      // their primary position first, then secondary slots in
      // declared order — so Valverde lands in a MID slot if open,
      // otherwise DEF, otherwise FWD.
      const eligible = getPlayerPositions(card.player)
      let emptyLineup: typeof slots[number] | undefined
      for (const pos of eligible) {
        emptyLineup = slots.find((s) => s.position === pos && !starters[s.key])
        if (emptyLineup) break
      }
      if (emptyLineup) {
        const newStarters = { ...starters, [emptyLineup.key]: card }
        if (fromBenchIdx >= 0) {
          const newBench = [...bench]
          newBench[fromBenchIdx] = null
          setBench(newBench)
        }
        setStarters(newStarters)
        return
      }

      // Lineup of this position is full. If the card came from Available,
      // put it on the bench (if there's room).
      if (fromBenchIdx < 0) {
        const emptyBenchIdx = bench.findIndex((b) => b === null)
        if (emptyBenchIdx >= 0) {
          const newBench = [...bench]
          newBench[emptyBenchIdx] = card
          setBench(newBench)
          return
        }
      }

      // Bench card + lineup full + no other empty bench → just select the
      // bench slot so the user can decide what to do next.
      if (fromBenchIdx >= 0) {
        setSelectedSlot(`bench${fromBenchIdx}`)
      }
      return
    }

    // ---- A bench slot is selected ----
    if (selectedSlot.startsWith("bench")) {
      const destIdx = parseInt(selectedSlot.replace("bench", ""))
      const destCard = bench[destIdx] || null
      const newBench = [...bench]
      newBench[destIdx] = card

      if (fromBenchIdx >= 0 && fromBenchIdx !== destIdx) {
        // Bench ↔ bench reorder.
        newBench[fromBenchIdx] = destCard
      } else if (fromSlotKey) {
        // Bench slot picks up a lineup card — displaced bench card goes
        // into that lineup slot (position-compatible).
        const srcSlotCfg = slots.find((s) => s.key === fromSlotKey)
        const newStarters = { ...starters }
        newStarters[fromSlotKey] = (destCard && srcSlotCfg && getPlayerPositions(destCard.player).includes(srcSlotCfg.position))
          ? destCard
          : null
        if (destCard && !(srcSlotCfg && getPlayerPositions(destCard.player).includes(srcSlotCfg.position))) {
          // Displaced wouldn't fit — find another empty bench spot or drop.
          const otherEmpty = newBench.findIndex((b, i) => b === null && i !== destIdx)
          if (otherEmpty >= 0) newBench[otherEmpty] = destCard
        }
        setStarters(newStarters)
      }
      // Source was Available → displaced (if any) is dropped to Available.
      setBench(newBench)
      setSelectedSlot(null)
      return
    }

    // ---- A lineup slot is selected ----
    const slotCfg = slots.find((s) => s.key === selectedSlot)
    if (slotCfg && !getPlayerPositions(card.player).includes(slotCfg.position)) return
    // Tapping the currently-selected slot's own card — just deselect.
    if (fromSlotKey && fromSlotKey === selectedSlot) {
      setSelectedSlot(null)
      return
    }

    const destCard = starters[selectedSlot] || null
    const newStarters = { ...starters, [selectedSlot]: card }
    const newBench = [...bench]

    if (fromSlotKey) {
      // Lineup ↔ lineup swap — both slots have the same position per the
      // position check above.
      newStarters[fromSlotKey] = destCard
    } else if (fromBenchIdx >= 0) {
      // Bench → lineup: displaced lineup card takes the vacated bench spot.
      newBench[fromBenchIdx] = destCard
    } else if (destCard) {
      // Available → lineup: displaced card tries for an empty bench spot.
      const emptyBenchIdx = newBench.findIndex((b) => b === null)
      if (emptyBenchIdx >= 0) newBench[emptyBenchIdx] = destCard
    }

    setStarters(newStarters)
    setBench(newBench)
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

  // ---- Unsaved-changes navigation guard --------------------------------
  // Snapshot the starting state so "dirty" is always relative to the
  // last-persisted squad (what the parent passed in as `initialSquad`).
  // The ref never updates after mount — saves write through
  // `handleSave` and we reset the snapshot there so subsequent edits
  // register as dirty again.
  const setSquadDirty = useAppStore((s) => s.setSquadDirty)
  const pendingNavigationHref = useAppStore((s) => s.pendingNavigationHref)
  const setPendingNavigationHref = useAppStore((s) => s.setPendingNavigationHref)

  const takeSnapshot = (
    s: Record<string, PlayerCard | null>,
    b: (PlayerCard | null)[],
    cap: string | null,
    fid: string,
  ) => JSON.stringify({
    s: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v?.id ?? null])),
    b: b.map((x) => x?.id ?? null),
    cap,
    fid,
  })

  const baselineSnapshot = useRef<string>(
    takeSnapshot(
      initialSquad?.starters || {},
      initialSquad?.bench || [null, null, null],
      initialSquad?.captainCardId || null,
      initialSquad?.formationId || savedFormation.id,
    ),
  )

  const currentSnapshot = useMemo(
    () => takeSnapshot(starters, bench, captainId, formation.id),
    [starters, bench, captainId, formation.id],
  )
  // Read the baseline ref to derive dirty state. Reading a ref's
  // .current in render is fine here — the result feeds a useEffect
  // (which `setSquadDirty`s the store) and the JSX, not a sync
  // setState. The React 19 lint rule's conservative pattern-match
  // doesn't see that, so we silence it locally.
  // eslint-disable-next-line react-hooks/refs
  const isDirty = currentSnapshot !== baselineSnapshot.current

  useEffect(() => {
    setSquadDirty(isDirty)
  }, [isDirty, setSquadDirty])

  // Avg-points fetch — only fires when the user flips the pitch metric
  // toggle. We pull every player_id the user holds (starters + bench +
  // collection) so swapping cards onto the pitch later doesn't require
  // a re-fetch. Single batched round-trip via /api/avg-points?ids=...
  useEffect(() => {
    if (pitchMetric !== "avgPoints") return
    const ids = Array.from(new Set(cards.map((c) => c.playerId)))
    if (ids.length === 0) return
    let cancelled = false
    fetch(`/api/avg-points?ids=${encodeURIComponent(ids.join(","))}`)
      .then((r) => r.json())
      .then((d: { averages?: Record<string, number | null> }) => {
        if (!cancelled && d?.averages) setAvgPoints(d.averages)
      })
      .catch(() => {
        // Avg-points are non-critical — failure leaves the toggle
        // showing "—" everywhere, which is the honest empty state.
      })
    return () => { cancelled = true }
  }, [pitchMetric, cards])

  // Always release the guard when the team builder unmounts — otherwise
  // the dirty flag leaks to other routes and starts blocking navigation
  // from unrelated pages.
  useEffect(() => {
    return () => {
      setSquadDirty(false)
      setPendingNavigationHref(null)
    }
  }, [setSquadDirty, setPendingNavigationHref])


  const handleDiscardChanges = () => {
    setStarters(initialSquad?.starters || {})
    setBench(initialSquad?.bench || [null, null, null])
    setCaptainId(initialSquad?.captainCardId || null)
    setFormation(savedFormation)
    setSelectedSlot(null)
    // Ref doesn't change — the reset restores the original snapshot so
    // `isDirty` flips to false via the useMemo above.
  }

  const handleSave = () => {
    if (!isSquadComplete) return
    // Commit new baseline to the ref so subsequent edits flip dirty
    // back on. Done before onSave runs because save is a one-shot
    // action and the store state is already up to date.
    baselineSnapshot.current = currentSnapshot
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

  const positionFilter = selectedSlot && !selectedSlot.startsWith("bench")
    ? slots.find((s) => s.key === selectedSlot)?.position ?? null
    : null
  const filteredAvailable = positionFilter
    ? availableCards.filter((c) => getPlayerPositions(c.player).includes(positionFilter))
    : availableCards

  return (
    <>
      {/* Toolbar — Edit formation + Save lineup, side by side. Lineup
          Fill has been pulled out of this row and now lives at the
          top-left of the pitch itself (mirroring the rating / avg-pts
          toggle on the right). */}
      <div className="px-5 md:px-10 pt-3 pb-3 flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={() => setShowFormationPicker((v) => !v)}>
          <Pencil className="w-4 h-4 mr-2" />
          {showFormationPicker ? "Hide" : "Edit formation"}
        </Button>
        <Button size="sm" disabled={!isSquadComplete} onClick={handleSave}>
          <Check className="w-4 h-4 mr-2" />
          {isSquadComplete ? "Save lineup" : `${filledCount}/${totalStarters}`}
        </Button>
      </div>

      {showFormationPicker && (
        <FormationPicker currentFormationId={formation.id} onChange={handleFormationChange} />
      )}


      <MobilePitch
        slots={slots}
        starters={starters}
        selectedSlot={selectedSlot}
        captainId={captainId}
        avgPoints={avgPoints}
        pitchMetric={pitchMetric}
        setPitchMetric={setPitchMetric}
        accent={accent}
        compId={compId}
        onSlotClick={handleSlotClick}
        onCardTap={handleCardSelect}
        onSetCaptain={(cardId) => setCaptainId(cardId)}
        onRemoveCard={handleRemoveCard}
      />

      <div className="px-5 md:px-10 pt-4 md:pt-6 pb-6 space-y-6">
        <DesktopPitch
          slots={slots}
          starters={starters}
          selectedSlot={selectedSlot}
          captainId={captainId}
          avgPoints={avgPoints}
          pitchMetric={pitchMetric}
          setPitchMetric={setPitchMetric}
          accent={accent}
          compId={compId}
          onSlotClick={handleSlotClick}
          onCardTap={handleCardSelect}
          onSetCaptain={(cardId) => setCaptainId(cardId)}
          onRemoveCard={handleRemoveCard}
          formationLabel={formation.label}
          filledCount={filledCount}
          totalStarters={totalStarters}
        />

        <BenchSection
          bench={bench}
          selectedSlot={selectedSlot}
          onCardSelect={handleCardSelect}
          onSlotClick={handleSlotClick}
          onRemoveCard={handleRemoveCard}
        />

        {/* Slot for the page-owned details band — sits between Bench and
            Available so the linear flow reads pitch → bench → details
            → available. */}
        {detailsBand}

        <AvailableCardsSection
          cards={filteredAvailable}
          selectedSlot={selectedSlot}
          positionFilter={positionFilter}
          onCardSelect={handleCardSelect}
        />
      </div>

      {/* Unsaved-changes save prompt — fires when the user taps any
          guarded nav link while this builder has dirty state. */}
      <SaveSquadPrompt
        destinationHref={pendingNavigationHref}
        onClose={() => setPendingNavigationHref(null)}
        onSave={() => { handleSave(); setSquadDirty(false) }}
        onDiscard={() => { handleDiscardChanges(); setSquadDirty(false) }}
        isSquadComplete={isSquadComplete}
      />
    </>
  )
}

