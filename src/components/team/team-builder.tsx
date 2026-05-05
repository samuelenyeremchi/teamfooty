"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Pencil, Check, X as XIcon } from "lucide-react"
import { PlayerCard, Squad, getPlayerPositions } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { FORMATIONS, type FormationConfig } from "@/lib/formations"
import { compAccent, DEFAULT_COMP_ID } from "@/lib/competitions-meta"
import { useAppStore } from "@/lib/store"
import { LineupFillToggle } from "./lineup-fill-toggle"
import { PitchSlot, MobilePitchSlot, PitchMetricToggle, type Slot } from "./pitch-slots"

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
  // Vicente's reads brand-acid; future stat-comp pitches (if/when
  // they reuse this builder) inherit their own accent. Falls back
  // to DEFAULT_COMP_ID's accent when no compId is supplied so the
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
  const router = useRouter()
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

  const [savePromptBusy, setSavePromptBusy] = useState(false)
  const [savePromptError, setSavePromptError] = useState<string | null>(null)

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
        <div className="px-5 md:px-10 pt-5 pb-1">
          <div className="tf-card p-4 flex flex-wrap gap-2">
            {FORMATIONS.map((f) => (
              <button
                key={f.id}
                onClick={() => handleFormationChange(f)}
                className={cn(
                  "rounded-md border text-left px-4 py-2.5 transition-colors",
                  formation.id === f.id
                    ? "border-primary bg-primary/10"
                    : "border-border-subtle hover:border-border-soft hover:bg-surface-elevated",
                )}
              >
                <div className={cn("serif tab text-base", formation.id === f.id ? "text-primary" : "text-text-primary")}>
                  {f.label}
                </div>
                <div className="text-[11px] text-muted mt-0.5">{f.description}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ---- Mobile portrait pitch (md-down) -----------------------------
          No rounded corners / outer padding — flush full-bleed strip so
          the 62px avatar-dot slots read as the focus. */}
      <section
        className="md:hidden relative overflow-hidden"
        style={{
          height: 520,
          background: `
            radial-gradient(100% 70% at 50% 20%, var(--pitch-glow) 0%, transparent 60%),
            linear-gradient(180deg, var(--pitch-mobile-stadium) 0%, var(--pitch-mobile-stadium-end) 100%)
          `,
        }}
      >
        {/* Sprint-6 v5 chrome — per-comp accent stripe across the
            top of the pitch so the surface reads as part of the same
            stadium-scoreboard family as the dashboard carousel and
            ONE-THING chip. z-10 sits above the pitch background +
            stripes but below the page-level comp dropdown (z-30) so
            opening the dropdown doesn't get sliced by this strip. */}
        <div
          aria-hidden
          className="absolute top-0 left-0 right-0 z-10"
          style={{ height: 3, background: accent }}
        />
        {/* Soft accent glow tucked into the upper-centre of the
            pitch — adds the comp colour as a stadium-light wash
            without disturbing the green pitch identity. */}
        <div
          aria-hidden
          className="absolute pointer-events-none"
          style={{
            inset: 0,
            background: `radial-gradient(60% 28% at 50% 0%, color-mix(in srgb, ${accent} 22%, transparent) 0%, transparent 70%)`,
          }}
        />
        {/* Metric toggle — top-right of the pitch, above the forwards
            row. Switches the giant rating number on every lineup card
            from "rating" (FIFA card overall) to "avg pts" (sum / matches
            played). Pre-tournament avg renders as "—" everywhere. */}
        <PitchMetricToggle metric={pitchMetric} onChange={setPitchMetric} className="absolute top-2 right-2 z-20" />
        {/* Lineup Fill — top-left, mirrored against the metric toggle.
            Compact pill so it doesn't compete with the lineup cards. */}
        {compId && <LineupFillToggle compId={compId} className="absolute top-2 left-2 z-20" />}
        {/* Vertical stripes — mowed-turf for the portrait orientation. */}
        <div
          className="absolute inset-0"
          aria-hidden
          style={{
            background: `repeating-linear-gradient(180deg,
              var(--pitch-stripe-a) 0 52px,
              var(--pitch-stripe-b) 52px 104px)`,
          }}
        />

        {/* Pitch lines — portrait. Drawn in a viewport-stretched SVG so
            the markings scale proportionally regardless of device width. */}
        <svg
          viewBox="0 0 100 180"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden
        >
          <g stroke="var(--pitch-line)" strokeWidth="0.25" fill="none">
            <rect x="2" y="2" width="96" height="176" />
            <line x1="2" y1="90" x2="98" y2="90" />
            <circle cx="50" cy="90" r="10" />
            <rect x="25" y="2" width="50" height="22" />
            <rect x="25" y="156" width="50" height="22" />
            <rect x="38" y="2" width="24" height="10" />
            <rect x="38" y="168" width="24" height="10" />
          </g>
        </svg>

        {/* Avatar-dot slots, absolutely positioned by row/col percentages.
            Order top→bottom: FWD → MID → DEF → GK. */}
        {slots.map((slot) => {
          // Row → Y percentage mapping (portrait pitch).
          const yPct = slot.row === 1 ? 18 : slot.row === 2 ? 44 : slot.row === 3 ? 70 : 88
          // X% distributes evenly across the row's slots.
          const col = slot.col - 1
          const n = slot.totalInRow
          const xPct = n === 1 ? 50 : 18 + (col * (64 / Math.max(1, n - 1)))
          return (
            <MobilePitchSlot
              key={slot.key}
              slot={slot}
              x={xPct}
              y={yPct}
              card={starters[slot.key] || null}
              isCaptain={captainId === starters[slot.key]?.id}
              isSelected={selectedSlot === slot.key}
              displayValue={
                pitchMetric === "avgPoints" && starters[slot.key]
                  ? avgPoints[starters[slot.key]!.playerId] ?? null
                  : undefined
              }
              onSlotClick={() => handleSlotClick(slot.key)}
              onCardTap={handleCardSelect}
              onSetCaptain={() => {
                const c = starters[slot.key]
                if (c) setCaptainId(c.id)
              }}
              onRemove={() => handleRemoveCard(slot.key)}
            />
          )
        })}
      </section>

      <div className="px-5 md:px-10 pt-4 md:pt-6 pb-6 space-y-6">
        {/* ---- Desktop pitch (md-up) ------------------------------------- */}
        <section
          className="hidden md:block relative rounded-2xl border border-border-subtle p-5 md:p-8 overflow-hidden"
          style={{
            background: "linear-gradient(180deg, var(--pitch-stadium) 0%, var(--pitch-stadium-end) 100%)",
            minHeight: 720,
          }}
        >
          {/* Sprint-6 v5 chrome — per-comp accent stripe across the
              top of the pitch and a soft accent wash tucked into
              the upper edge. Same chrome language as the dashboard
              carousel slide and ONE-THING chip so the team builder
              reads as a sibling surface. z-10 stays under the page-
              level comp dropdown (z-30). */}
          <div
            aria-hidden
            className="absolute top-0 left-0 right-0 z-10"
            style={{ height: 4, background: accent }}
          />
          <div
            aria-hidden
            className="absolute pointer-events-none"
            style={{
              inset: 0,
              background: `radial-gradient(50% 22% at 50% 0%, color-mix(in srgb, ${accent} 18%, transparent) 0%, transparent 70%)`,
            }}
          />
          {/* Metric toggle (desktop). Same affordance as the mobile pitch
              header — sits flush in the top-right corner above the
              forwards row. */}
          <PitchMetricToggle metric={pitchMetric} onChange={setPitchMetric} className="absolute top-3 right-3 z-20" />
          {compId && <LineupFillToggle compId={compId} className="absolute top-3 left-3 z-20" />}

          {/* Broadcast layers: mowed-turf stripes + subtle grid overlay. */}
          <div className="pitch-stripes absolute inset-0 opacity-60" aria-hidden />
          <div className="pitch-grid absolute inset-0 opacity-25" aria-hidden />

          {/* Pitch markings — halfway line, center circle, both penalty boxes. */}
          <svg className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden>
            <g stroke="var(--pitch-line)" strokeWidth="1.5" fill="none">
              <line x1="4%" y1="50%" x2="96%" y2="50%" />
              <circle cx="50%" cy="50%" r="70" />
              <circle cx="50%" cy="50%" r="3" fill="var(--pitch-line-strong)" stroke="none" />
              <rect x="22%" y="2%" width="56%" height="18%" />
              <rect x="32%" y="2%" width="36%" height="8%" />
              <rect x="22%" y="80%" width="56%" height="18%" />
              <rect x="32%" y="90%" width="36%" height="8%" />
            </g>
          </svg>

          {/* Broadcast labels — pushed below the toggles so the top
              edge of the pitch is clear (Lineup Fill on the left,
              rating/avg-pts on the right). */}
          <div className="absolute top-12 left-5 flex items-center gap-2.5 z-10">
            <span
              aria-hidden
              className="tf-pulse"
              style={{ width: 6, height: 6, borderRadius: "50%", background: accent, display: "inline-block" }}
            />
            <span className="eyebrow text-text-secondary">Formation · {formation.label}</span>
          </div>
          <div className="absolute top-12 right-5 mono text-[10px] text-muted tracking-[0.1em] z-10">
            {filledCount} / {totalStarters} STARTERS
          </div>

          {/* Rows — FWD / MID / DEF / GK from top to bottom. */}
          <div className="relative h-full flex flex-col justify-around pt-10 pb-5 min-h-[640px]">
            {[1, 2, 3, 4].map((row) => {
              const rowSlots = slots.filter((s) => s.row === row)
              return (
                <div key={row} className={cn(
                  "flex justify-around items-start",
                  rowSlots.length === 1 && "justify-center",
                  rowSlots.length > 1 && "px-[6%]",
                )}>
                  {rowSlots.map((slot) => (
                    <PitchSlot
                      key={slot.key}
                      slot={slot}
                      card={starters[slot.key] || null}
                      isSelected={selectedSlot === slot.key}
                      isCaptain={captainId === starters[slot.key]?.id}
                      displayValue={
                        pitchMetric === "avgPoints" && starters[slot.key]
                          ? avgPoints[starters[slot.key]!.playerId] ?? null
                          : undefined
                      }
                      onSlotClick={() => handleSlotClick(slot.key)}
                      onCardTap={handleCardSelect}
                      onSetCaptain={() => {
                        const c = starters[slot.key]
                        if (c) setCaptainId(c.id)
                      }}
                      onRemove={() => handleRemoveCard(slot.key)}
                    />
                  ))}
                </div>
              )
            })}
          </div>
        </section>

        {/* Bench — inline below the pitch on every breakpoint per spec
            (was previously stuffed into a desktop right rail). Title
            stays bare; no "no points earned" sass. */}
        <section className="tf-card p-5">
          <h3 className="font-display text-[22px] mb-3.5">Bench</h3>
          <div className="flex gap-2.5">
            {bench.map((card, i) => {
              const benchSlot = `bench${i}`
              return card ? (
                <div key={i} className="relative">
                  <PlayerCardComponent
                    player={card.player}
                    card={card}
                    size="sm"
                    onClick={() => handleCardSelect(card)}
                    selected={selectedSlot === benchSlot}
                  />
                  <button
                    onClick={() => handleRemoveCard(benchSlot)}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-state-danger rounded-full text-white flex items-center justify-center"
                    aria-label="Remove"
                  >
                    <XIcon className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  key={i}
                  onClick={() => handleSlotClick(benchSlot)}
                  className={cn(
                    "w-24 aspect-[63/88] rounded-lg border border-dashed flex items-center justify-center transition-colors",
                    selectedSlot === benchSlot
                      ? "border-primary bg-primary/10"
                      : "border-border-subtle hover:border-border-soft",
                  )}
                >
                  <span className="text-muted text-[11px]">Bench {i + 1}</span>
                </button>
              )
            })}
          </div>
        </section>

        {/* Slot for the page-owned details band — sits between Bench and
            Available so the linear flow reads pitch → bench → details
            → available. */}
        {detailsBand}

        {/* Available — owned cards not in lineup or bench. Filtered by
            the currently selected slot's position when one is active. */}
        <section className="tf-card p-5">
          <div className="flex items-baseline justify-between mb-2">
            <h3 className="font-display text-[22px]">
              {selectedSlot
                ? `Pick a ${positionFilter || "card"}`
                : "Available"}
            </h3>
            <span className="mono text-[11px] text-primary">{filteredAvailable.length} cards</span>
          </div>
          <p className="text-[11px] text-muted mb-3.5 leading-snug">
            {selectedSlot
              ? "Tap a card below to fill this slot."
              : "Tap a pitch slot to filter by position."}
          </p>

          {filteredAvailable.length === 0 ? (
            <div className="text-center py-5">
              <p className="text-text-primary text-sm">No {positionFilter || ""} cards available</p>
              <p className="text-muted text-[12px] mt-1 mb-3">Head to the marketplace to trade for more.</p>
              <Button variant="outline" size="sm" onClick={() => window.location.href = "/marketplace"}>
                Go to Marketplace
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
              {filteredAvailable.slice(0, 20).map((card) => (
                <PlayerCardComponent
                  key={card.id}
                  player={card.player}
                  card={card}
                  size="sm"
                  onClick={() => handleCardSelect(card)}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ---- Unsaved-changes save prompt ---------------------------------
          Triggered when the user taps any guarded nav link while this
          builder has dirty state. Three actions: Save & Leave (completes
          the save, then navigates), Discard (resets to last-saved state
          and navigates), Cancel (stays, keeps edits). */}
      {pendingNavigationHref && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-4 not-italic"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-squad-prompt-title"
          onClick={() => {
            if (savePromptBusy) return
            setPendingNavigationHref(null)
            setSavePromptError(null)
          }}
        >
          <div
            className="bg-card border border-card-border rounded-xl shadow-2xl max-w-md w-full p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="save-squad-prompt-title" className="font-display text-foreground text-xl font-bold leading-tight tracking-tight">
              Save squad changes?
            </h2>
            <p className="text-muted text-sm leading-relaxed mt-2">
              You&rsquo;ve edited your lineup but haven&rsquo;t saved yet. Save now so your squad scores on matchday, or discard to go back to your last saved version.
            </p>

            {savePromptError && (
              <p className="mt-3 text-state-danger text-xs">{savePromptError}</p>
            )}

            <div className="mt-5 flex flex-col gap-2">
              <Button
                disabled={savePromptBusy || !isSquadComplete}
                onClick={async () => {
                  if (!isSquadComplete) {
                    setSavePromptError("Finish filling your 8 starters before saving.")
                    return
                  }
                  const dest = pendingNavigationHref
                  setSavePromptBusy(true)
                  setSavePromptError(null)
                  try {
                    handleSave()
                    // Give parent (TeamPage.handleSave) a tick to run its
                    // async persistence before navigating away. The store
                    // writes are synchronous, so the destination page will
                    // render with up-to-date data on next paint.
                    setSquadDirty(false)
                    setPendingNavigationHref(null)
                    router.push(dest)
                  } catch (err) {
                    setSavePromptError(err instanceof Error ? err.message : "Save failed")
                  } finally {
                    setSavePromptBusy(false)
                  }
                }}
              >
                {savePromptBusy ? "Saving…" : "Save & leave"}
              </Button>
              <Button
                variant="outline"
                disabled={savePromptBusy}
                onClick={() => {
                  const dest = pendingNavigationHref
                  handleDiscardChanges()
                  setSquadDirty(false)
                  setPendingNavigationHref(null)
                  router.push(dest)
                }}
                className="text-state-danger border-state-danger/30"
              >
                Discard changes
              </Button>
              <Button
                variant="ghost"
                disabled={savePromptBusy}
                onClick={() => {
                  setPendingNavigationHref(null)
                  setSavePromptError(null)
                }}
              >
                Keep editing
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

