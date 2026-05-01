"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Pencil, Check, X as XIcon } from "lucide-react"
import { Plus } from "lucide-react"
import { PlayerCard, Position, Squad } from "@/types"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { FORMATIONS, type FormationConfig } from "@/lib/formations"
import { getNationGradient } from "@/lib/nation-colors"
import { useAppStore } from "@/lib/store"
import { calculateSquadStrength } from "@/lib/scoring"
import { LineupFillToggle } from "./lineup-fill-toggle"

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
}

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

export function TeamBuilder({ cards, onSave, initialSquad, compId }: TeamBuilderProps) {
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
      if (starters[slot.key] && starters[slot.key]!.player.position === slot.position) {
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

      // Bench or available → drop into first empty matching lineup slot.
      const pos = card.player.position
      const emptyLineup = slots.find((s) => s.position === pos && !starters[s.key])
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
        newStarters[fromSlotKey] = (destCard && srcSlotCfg && destCard.player.position === srcSlotCfg.position)
          ? destCard
          : null
        if (destCard && !(srcSlotCfg && destCard.player.position === srcSlotCfg.position)) {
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
    if (slotCfg && card.player.position !== slotCfg.position) return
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
    ? availableCards.filter((c) => c.player.position === positionFilter)
    : availableCards

  // Right-rail summary stats
  const startersArr = slots.map((s) => starters[s.key]).filter(Boolean) as PlayerCard[]
  const avgRating = startersArr.length > 0
    ? (startersArr.reduce((sum, c) => sum + c.player.rating, 0) / startersArr.length).toFixed(1)
    : "—"
  // Squad Strength replaces the old $-value figure. 0–1000 score.
  // See calculateSquadStrength in src/lib/scoring.ts for the algo.
  const squadStrength = calculateSquadStrength(
    startersArr,
    bench.filter((c): c is PlayerCard => c !== null),
    captainId,
  )
  const projectedPoints = Math.round(
    startersArr.reduce((sum, c) => sum + c.player.rating * 1.8, 0) +
    (captainId ? (startersArr.find((c) => c.id === captainId)?.player.rating ?? 0) * 0.9 : 0),
  )
  const captainCard = captainId ? startersArr.find((c) => c.id === captainId) : null

  // Coverage bars: avg rating per position group.
  const coverage = (["GK", "DEF", "MID", "FWD"] as const).map((pos) => {
    const group = startersArr.filter((c) => c.player.position === pos)
    const avg = group.length > 0
      ? Math.round(group.reduce((s, c) => s + c.player.rating, 0) / group.length)
      : 0
    return { pos, avg, count: group.length }
  })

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
            radial-gradient(100% 70% at 50% 20%, rgba(34,197,94,0.18) 0%, transparent 60%),
            linear-gradient(180deg, #0d1811 0%, #0a120d 100%)
          `,
        }}
      >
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
              rgba(34,197,94,0.05) 0 52px,
              rgba(34,197,94,0.02) 52px 104px)`,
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
          <g stroke="rgba(255,255,255,0.12)" strokeWidth="0.25" fill="none">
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

      <div className="px-5 md:px-10 pt-4 md:pt-6 pb-16 lg:grid lg:grid-cols-[1fr_360px] lg:gap-6">
        {/* ---- Desktop pitch (md-up) ------------------------------------- */}
        <section
          className="hidden md:block relative rounded-2xl border border-border-subtle p-5 md:p-8 overflow-hidden"
          style={{ background: "linear-gradient(180deg, #0d2819 0%, #07180f 100%)", minHeight: 720 }}
        >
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
            <g stroke="rgba(255,255,255,0.12)" strokeWidth="1.5" fill="none">
              <line x1="4%" y1="50%" x2="96%" y2="50%" />
              <circle cx="50%" cy="50%" r="70" />
              <circle cx="50%" cy="50%" r="3" fill="rgba(255,255,255,0.2)" stroke="none" />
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
            <span className="w-1.5 h-1.5 rounded-full bg-primary" />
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

        {/* ---- Right rail --------------------------------------------------- */}
        <aside className="flex flex-col gap-5">
          {/* Projected points + summary */}
          <section className="tf-card p-5">
            <div className="eyebrow">Projected points</div>
            <div className="flex items-baseline gap-2.5 mt-2">
              <div className="serif tab text-[56px] leading-[0.9] text-text-primary">{projectedPoints}</div>
              {isSquadComplete && (
                <div className="mono text-[13px] text-state-success">ready</div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3.5 mt-5 pt-4.5 border-t border-border-subtle">
              <Summary label="Avg rating" value={avgRating} />
              <Summary label="Squad strength" value={String(squadStrength)} />
              <Summary
                label="Captain"
                value={captainCard ? captainCard.player.shortName : "—"}
                tone={captainCard ? "brand" : undefined}
              />
              <Summary label="Formation" value={formation.label} />
            </div>
          </section>

          {/* Bench */}
          <section className="tf-card p-5">
            <div className="flex items-baseline justify-between mb-3.5">
              <h3 className="font-display text-[22px]">Bench</h3>
              <span className="eyebrow">No points earned</span>
            </div>
            <div className="flex gap-2.5">
              {bench.map((card, i) => {
                const benchSlot = `bench${i}`
                return card ? (
                  <div key={i} className="relative">
                    <PlayerCardComponent
                      player={card.player}
                      card={card}
                      size="sm"
                      // Tap a filled bench card → `handleCardSelect` which
                      // swaps with the selected lineup slot (or auto-fills
                      // when nothing is selected), matching the v2 UX.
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

          {/* Coverage */}
          <section className="tf-card p-5">
            <h3 className="font-display text-[22px] mb-3.5">Coverage</h3>
            {coverage.map((g) => (
              <div
                key={g.pos}
                className="grid grid-cols-[38px_1fr_auto] gap-3 items-center py-2 border-b border-border-subtle last:border-0"
              >
                <span className="mono text-[11px] font-bold" style={{ color: `var(--position-${g.pos.toLowerCase()})` }}>
                  {g.pos}
                </span>
                <div className="h-1 rounded-full bg-surface-elevated overflow-hidden">
                  <div
                    className="h-full"
                    style={{
                      width: `${g.avg}%`,
                      background: `var(--position-${g.pos.toLowerCase()})`,
                    }}
                  />
                </div>
                <span className="mono tab text-[11px] text-text-secondary">{g.avg || "—"}</span>
              </div>
            ))}
          </section>

          {/* Available — filtered by selectedSlot position. */}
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
              <div className="grid grid-cols-2 gap-2.5 max-h-[420px] overflow-y-auto">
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
        </aside>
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

// --------------------------------------------------------------------------
// PitchSlot — one pitch position (role label, card or empty slot, captain &
// remove buttons). Extracted from the main component so the grid loop stays
// readable.

function PitchSlot({
  slot,
  card,
  isSelected,
  isCaptain,
  displayValue,
  onSlotClick,
  onCardTap,
  onSetCaptain,
  onRemove,
}: {
  slot: Slot
  card: PlayerCard | null
  isSelected: boolean
  isCaptain: boolean
  /** Override the giant rating number on the card. Powers the
   *  rating / avg-points toggle on the pitch. Undefined = use the
   *  player's static rating. */
  displayValue?: number | null
  /** Called when the user taps the slot and it is EMPTY. */
  onSlotClick: () => void
  /** Called when the user taps the slot and it holds a card. Routes
   *  through the parent's `handleCardSelect` so a pre-selected bench
   *  slot can swap with this lineup card on a single tap. */
  onCardTap: (card: PlayerCard) => void
  onSetCaptain: () => void
  onRemove: () => void
}) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      {/* Role label above the card — the broadcast-style chip. */}
      <div
        className="mono text-[9px] font-medium tracking-[0.14em] px-2 py-0.5 rounded-sm border"
        style={{
          color: "rgba(255,255,255,0.6)",
          background: "rgba(0,0,0,0.4)",
          borderColor: "rgba(255,255,255,0.08)",
        }}
      >
        {slot.label}
      </div>

      {card ? (
        <div className="relative">
          <PlayerCardComponent
            player={card.player}
            card={card}
            size="sm"
            onClick={() => onCardTap(card)}
            selected={isSelected}
            isCaptain={isCaptain}
            displayValue={displayValue}
          />
          <div className="flex gap-1 mt-1.5 justify-center">
            <button
              onClick={(e) => { e.stopPropagation(); onSetCaptain() }}
              title="Captain earns 1.5× fantasy points"
              className={cn(
                "mono text-[10px] px-1.5 py-0.5 rounded-sm font-semibold transition-colors",
                isCaptain
                  ? "bg-rank-worldclass text-text-inverse"
                  : "bg-foreground/10 text-foreground/60 hover:bg-foreground/20",
              )}
            >
              {isCaptain ? "C 1.5×" : "C"}
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); onRemove() }}
              className="mono text-[10px] px-1.5 py-0.5 rounded-sm bg-state-danger/20 text-state-danger hover:bg-state-danger/40 font-semibold"
              aria-label="Remove"
            >
              <XIcon className="w-3 h-3" />
            </button>
          </div>
        </div>
      ) : (
        <button
          onClick={onSlotClick}
          className={cn(
            "w-24 sm:w-28 aspect-[63/88] rounded-lg border border-dashed flex flex-col items-center justify-center transition-colors",
            isSelected
              ? "border-primary bg-primary/10"
              : "border-white/20 hover:border-white/40",
          )}
        >
          <span className="text-white/40 text-sm font-bold">{slot.label}</span>
          <span className="text-white/20 text-[11px] mt-1">{slot.position}</span>
        </button>
      )}
    </div>
  )
}

// Summary tile — eyebrow label + tabular value, optional brand colour.
// Pitch metric toggle — small two-segment pill that flips the giant
// number on each lineup card between "rating" (FIFA card overall) and
// "avg pts" (sum / matches played). Sits flush at the top-right of
// both pitch views so it doesn't compete with the actual lineup for
// attention. Pre-tournament every card shows "—" in avg-pts mode,
// which is the honest empty state (no data yet).
function PitchMetricToggle({
  metric, onChange, className,
}: {
  metric: "rating" | "avgPoints"
  onChange: (m: "rating" | "avgPoints") => void
  className?: string
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-px rounded-full p-0.5 backdrop-blur-sm border border-white/10",
        "bg-black/40",
        className,
      )}
    >
      {([
        { key: "rating" as const,    label: "RATING" },
        { key: "avgPoints" as const, label: "AVG PTS" },
      ]).map(({ key, label }) => (
        <button
          key={key}
          type="button"
          onClick={() => onChange(key)}
          className={cn(
            "mono uppercase text-[9px] tracking-[0.14em] px-2.5 py-1 rounded-full transition-colors",
            metric === key
              ? "bg-primary text-primary-foreground font-bold"
              : "text-white/70 hover:text-white",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function Summary({ label, value, tone }: { label: string; value: string; tone?: "brand" }) {
  return (
    <div>
      <div className="eyebrow">{label}</div>
      <div
        className={cn("tab text-[15px] font-semibold mt-1 truncate", tone === "brand" ? "text-primary" : "text-text-primary")}
      >
        {value}
      </div>
    </div>
  )
}

// --------------------------------------------------------------------------
// MobilePitchSlot — portrait-pitch jersey-shaped slot. SVG kit silhouette
// (sleeves + V-neck body) filled with the player's nation gradient and
// stroked in the rank color. Empty slots render the same outline dashed
// with a plus + role label inside. Absolute-positioned by percentage so
// the layout scales with device width.

// Jersey path (60×60 viewBox). Drawn from a hand sketch — smooth
// quadratic curves throughout, no straight shoulder/sleeve seams.
// Trace, clockwise from the left side of the crew-neck collar:
//   neck-base → shoulder curve → sleeve cap → sleeve outer-drop →
//   rounded sleeve hem → armpit → body L → CONCAVE hem (the "smile"
//   that gives the kit its silhouette) → body R → armpit → mirror
//   right sleeve → shoulder → crew-neck arc back to start.
const JERSEY_PATH =
  "M 24 8 Q 18 8 13 10 Q 8 11 5 16 Q 3 22 4 26 Q 5 28 10 27 Q 14 26 14 22 L 14 54 Q 30 60 46 54 L 46 22 Q 46 26 50 27 Q 55 28 56 26 Q 57 22 55 16 Q 52 11 47 10 Q 42 8 36 8 Q 30 13 24 8 Z"

function MobilePitchSlot({
  slot,
  x,
  y,
  card,
  isCaptain,
  isSelected,
  displayValue,
  onSlotClick,
  onCardTap,
  onSetCaptain,
  onRemove,
}: {
  slot: Slot
  x: number
  y: number
  card: PlayerCard | null
  isCaptain: boolean
  isSelected: boolean
  /** Override the giant rating number on the jersey readout (mobile
   *  pitch view). Powers the rating / avg-points toggle. */
  displayValue?: number | null
  /** Called for empty slot taps. */
  onSlotClick: () => void
  /** Called when the user taps a filled jersey. Routes through
   *  `handleCardSelect` so bench → lineup swaps work in one tap. */
  onCardTap: (card: PlayerCard) => void
  onSetCaptain: () => void
  onRemove: () => void
}) {
  const positionVar = `var(--position-${slot.position.toLowerCase()})`

  if (!card) {
    return (
      <button
        onClick={onSlotClick}
        aria-label={`Empty ${slot.label} slot`}
        className={cn(
          "absolute -translate-x-1/2 -translate-y-1/2 group",
          "transition-transform",
          isSelected && "scale-[1.06]",
        )}
        style={{ left: `${x}%`, top: `${y}%`, width: 64, height: 64 }}
      >
        <svg viewBox="0 0 60 60" className="absolute inset-0 w-full h-full" aria-hidden>
          <path
            d={JERSEY_PATH}
            fill="rgba(11,11,12,0.55)"
            stroke={positionVar}
            strokeWidth="1.5"
            strokeDasharray="3 2"
            strokeLinejoin="round"
            opacity={isSelected ? 1 : 0.55}
          />
        </svg>
        <div
          className="absolute inset-0 flex flex-col items-center justify-center pt-2"
          style={{ color: positionVar }}
        >
          <Plus className="w-[16px] h-[16px]" strokeWidth={2} />
          <span className="mono text-[8.5px] font-bold tracking-[0.08em] mt-0.5">{slot.label}</span>
        </div>
      </button>
    )
  }

  const nation = getNationGradient(card.player.nationalityCode)
  const rankColor =
    card.player.rank === "world-class"  ? "var(--rank-worldclass)" :
    card.player.rank === "elite"        ? "var(--rank-elite)" :
    card.player.rank === "first-team"   ? "var(--rank-firstteam)" :
                                          "var(--rank-squad)"
  // Per-jersey gradient id keyed off the card so two jerseys with the
  // same nation tint side-by-side don't collide on SVG `url(#)` lookups.
  const gradId = `jersey-${card.id}`
  return (
    <div
      className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5 w-[88px]"
      style={{ left: `${x}%`, top: `${y}%` }}
    >
      <button
        onClick={() => onCardTap(card)}
        aria-label={`${card.player.shortName}, ${slot.label}`}
        className={cn(
          "relative w-[64px] h-[64px] flex items-center justify-center",
          "transition-transform",
          isSelected && "scale-[1.06]",
        )}
        style={{ filter: `drop-shadow(0 6px 12px ${rankColor}55)` }}
      >
        <svg viewBox="0 0 60 60" className="absolute inset-0 w-full h-full" aria-hidden>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={nation.from} />
              <stop offset="100%" stopColor={nation.to} />
            </linearGradient>
          </defs>
          <path
            d={JERSEY_PATH}
            fill={`url(#${gradId})`}
            stroke={rankColor}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
        {/* Rating + position chip stacked over the jersey body. The
            font-display (Anton) keeps the kit-number broadcast feel
            without dragging a serif into the pitch view. */}
        <div className="relative flex flex-col items-center pt-3.5 pointer-events-none">
          <span
            className="font-display tab text-white"
            style={{
              // Decimal display values shrink slightly so "8.4" fits
              // the same readout area as the integer "92".
              fontSize: (displayValue !== undefined && displayValue !== null && !Number.isInteger(displayValue) ? 16 : 20),
              lineHeight: 0.9,
              textShadow: "0 1px 2px rgba(0,0,0,0.55)",
            }}
          >
            {displayValue === undefined
              ? card.player.rating
              : displayValue === null
                ? "—"
                : Number.isInteger(displayValue)
                  ? displayValue
                  : displayValue.toFixed(1)}
          </span>
          <span
            className="mono"
            style={{
              color: "#0a0c0f",
              background: positionVar,
              padding: "1px 4px",
              borderRadius: 2,
              letterSpacing: "0.04em",
              fontSize: 7.5,
              fontWeight: 800,
              marginTop: 2,
            }}
          >
            {card.player.position}
          </span>
        </div>
        {isCaptain && (
          <span
            className="absolute -top-1 -right-1 w-5 h-5 rounded-full flex items-center justify-center font-mono text-[11px] font-black"
            style={{
              background: "#f5b642",
              color: "#0a0c0f",
              boxShadow: "0 2px 8px rgba(245,182,66,0.5)",
            }}
          >
            C
          </span>
        )}
      </button>

      <div
        className="px-1.5 py-0.5 rounded-[4px] text-[10px] font-semibold text-white max-w-[88px] truncate"
        style={{
          background: "rgba(10,12,15,0.85)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        {card.player.shortName.split(" ").slice(-1)[0]}
      </div>

      {/* Captain toggle + remove tray — only when selected so the dot
          stays uncluttered the rest of the time. */}
      {isSelected && (
        <div className="flex gap-1 mt-0.5">
          <button
            onClick={(e) => { e.stopPropagation(); onSetCaptain() }}
            className={cn(
              "mono text-[10px] px-1.5 py-0.5 rounded-sm font-semibold transition-colors",
              isCaptain ? "bg-rank-worldclass text-text-inverse" : "bg-foreground/10 text-foreground/70",
            )}
            title="Captain earns 1.5×"
          >
            {isCaptain ? "C 1.5×" : "C"}
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); onRemove() }}
            className="mono text-[10px] px-1.5 py-0.5 rounded-sm bg-state-danger/20 text-state-danger font-semibold"
            aria-label="Remove"
          >
            <XIcon className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  )
}
