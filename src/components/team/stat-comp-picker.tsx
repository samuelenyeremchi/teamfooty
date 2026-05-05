"use client"

// Stat-comp picker — the team-page UI for the 5 active stat comps.
//
// Lineup shape varies per comp (3+2 vs 2+1 for Thibaut's). Vicente's
// is NOT rendered here — that comp keeps the existing TeamBuilder
// component, which has formation logic + captain pick + 1-3-3-1 pitch.
//
// Flow:
//   1. Fetch user's current picks via GET /api/picks
//   2. User taps slot → picker modal opens with eligible inventory
//   3. User taps card → fills slot, picker closes
//   4. User taps Save → PUT /api/picks
//
// Save is disabled when local state matches server state. Lock
// countdown chip is rendered next to the round label; once locked,
// all interaction disables.

import { useEffect, useMemo, useState } from "react"
import { X } from "lucide-react"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { LineupFillToggle } from "./lineup-fill-toggle"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { compFitScore } from "@/lib/competition-heuristic"
import { type CompMeta, compAccent } from "@/lib/competitions-meta"
import { cn } from "@/lib/utils"
import type { PlayerCard, Position } from "@/types"

interface StatCompPickerProps {
  comp: CompMeta
  /** Current round id for this comp. UI fetches picks scoped to this
   *  round; locked rounds disable editing (read-only display). */
  roundId: string | null
  lockAt: Date | null
}

// Jersey silhouette — same path as the Vicente's mobile pitch so the
// "kit on grass" empty-slot read is consistent across comps.
const JERSEY_PATH =
  "M 24 8 Q 18 8 13 10 Q 8 11 5 16 Q 3 22 4 26 Q 5 28 10 27 Q 14 26 14 22 L 14 54 Q 30 60 46 54 L 46 22 Q 46 26 50 27 Q 55 28 56 26 Q 57 22 55 16 Q 52 11 47 10 Q 42 8 36 8 Q 30 13 24 8 Z"

interface PickRow {
  slot: string
  cardId: string
  isPreFilled: boolean
}

interface SaveStatus {
  state: "idle" | "saving" | "saved" | "error"
  message?: string
}

const SLOT_NAMES = ["pick_1", "pick_2", "pick_3"] as const
const BENCH_NAMES = ["bench_1", "bench_2"] as const

export function StatCompPicker({ comp, roundId, lockAt }: StatCompPickerProps) {
  const { cards, userId } = useAppStore()
  const authFetch = useAuthFetch()

  // Server-snapshot picks (last fetched / saved). Used for diff
  // detection — Save button enabled only when local state differs.
  const [serverPicks, setServerPicks] = useState<PickRow[]>([])
  // Local picks (mutated as user edits). { slot: cardId | null }
  const [localPicks, setLocalPicks] = useState<Record<string, string | null>>({})
  const [loading, setLoading] = useState(true)
  const [pickerSlot, setPickerSlot] = useState<string | null>(null)
  const [save, setSave] = useState<SaveStatus>({ state: "idle" })

  // Slot vocab for this comp. Memoised so the array reference is
  // stable across renders — without useMemo the spread would create
  // a new array each time, which made the downstream useMemo at
  // line 143 churn its dep array every render.
  const starterSlotIds = useMemo(() => SLOT_NAMES.slice(0, comp.starterSlots), [comp.starterSlots])
  const benchSlotIds = useMemo(() => BENCH_NAMES.slice(0, comp.benchSlots), [comp.benchSlots])
  const allSlotIds = useMemo(() => [...starterSlotIds, ...benchSlotIds], [starterSlotIds, benchSlotIds])

  // Fetch picks on mount + when round changes.
  useEffect(() => {
    if (!userId || !roundId) {
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    authFetch(`/api/picks?compId=${comp.id}&roundId=${roundId}&userId=${userId}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return
        const rows: PickRow[] = (d.picks ?? []).map((p: { slot: string; cardId: string; isPreFilled: boolean }) => ({
          slot: p.slot,
          cardId: p.cardId,
          isPreFilled: p.isPreFilled,
        }))
        setServerPicks(rows)
        setLocalPicks(Object.fromEntries(allSlotIds.map((s) => [s, rows.find((r) => r.slot === s)?.cardId ?? null])))
      })
      .catch(() => {
        if (cancelled) return
        setServerPicks([])
        setLocalPicks(Object.fromEntries(allSlotIds.map((s) => [s, null])))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comp.id, roundId, userId])

  // Lookup — current card for a slot.
  const cardById = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards])

  // Eligibility filter — Thibaut's = GK only.
  const eligibleCards = useMemo(() => {
    if (comp.positionLock) {
      const lock: Position = comp.positionLock
      return cards.filter((c) => c.player.position === lock)
    }
    return cards
  }, [cards, comp.positionLock])

  // Available rail = eligible cards NOT currently in any slot. The
  // inUseCardIds Set is derived inside the memo callback to keep its
  // dep array stable (otherwise the Set is freshly constructed every
  // render and the downstream memo recomputes unnecessarily).
  const availableCards = useMemo(() => {
    const inUseCardIds = new Set(Object.values(localPicks).filter((v): v is string => Boolean(v)))
    const filtered = eligibleCards.filter((c) => !inUseCardIds.has(c.id))
    // Rank by comp-fit (heuristic-equivalent score) so the user sees
    // the most relevant cards first.
    return [...filtered].sort((a, b) => {
      const scoreA = compFitScore(a.player, comp.id)
      const scoreB = compFitScore(b.player, comp.id)
      if (scoreA !== scoreB) return scoreB - scoreA
      return a.mintNumber - b.mintNumber
    })
  }, [eligibleCards, localPicks, comp.id])

  // Diff: are local picks dirty vs server?
  const dirty = useMemo(() => {
    for (const slot of allSlotIds) {
      const localId = localPicks[slot] ?? null
      const serverId = serverPicks.find((r) => r.slot === slot)?.cardId ?? null
      if (localId !== serverId) return true
    }
    return false
  }, [localPicks, serverPicks, allSlotIds])

  const locked = lockAt ? Date.now() >= lockAt.getTime() : false

  // ---- Slot click → open picker for that slot ----------------------------

  const handleSlotClick = (slot: string) => {
    if (locked) return
    setPickerSlot(slot)
  }

  // ---- Picker selection — fill the slot, close picker -------------------

  const handlePickCard = (cardId: string) => {
    if (!pickerSlot) return
    // Defensive: if the picked card is already in another slot, swap.
    const existingSlot = Object.entries(localPicks).find(
      ([s, cid]) => cid === cardId && s !== pickerSlot,
    )?.[0]
    setLocalPicks((prev) => {
      const next = { ...prev, [pickerSlot]: cardId }
      if (existingSlot) next[existingSlot] = prev[pickerSlot] ?? null
      return next
    })
    setPickerSlot(null)
  }

  // ---- Slot clear (tap filled slot's "remove" affordance) ---------------

  const handleSlotClear = (slot: string) => {
    if (locked) return
    setLocalPicks((prev) => ({ ...prev, [slot]: null }))
  }

  // ---- Save → PUT /api/picks --------------------------------------------

  const handleSave = async () => {
    if (!userId || !roundId || locked) return
    setSave({ state: "saving" })
    type PickPayload = { slot: string; cardId: string; isPreFilled: boolean }
    const picks: PickPayload[] = allSlotIds
      .map((slot): PickPayload | null => {
        const cardId = localPicks[slot]
        if (!cardId) return null
        // Clear is_pre_filled when user explicitly saved a slot — even
        // if they didn't change it from the heuristic's selection,
        // saving is an explicit affirmation.
        return { slot, cardId, isPreFilled: false }
      })
      .filter((v): v is PickPayload => v !== null)

    try {
      const res = await authFetch("/api/picks", {
        method: "PUT",
        body: JSON.stringify({ userId, compId: comp.id, roundId, picks }),
      })
      const data = await res.json()
      if (!res.ok) {
        setSave({ state: "error", message: data.error || `Save failed (${res.status})` })
        return
      }
      // Refresh server snapshot from the saved set.
      setServerPicks(picks.map((p) => ({ slot: p.slot, cardId: p.cardId, isPreFilled: false })))
      setSave({ state: "saved" })
      setTimeout(() => setSave({ state: "idle" }), 2000)
    } catch (err) {
      setSave({ state: "error", message: err instanceof Error ? err.message : "Network error" })
    }
  }

  // -----------------------------------------------------------------------

  return (
    <div className="px-5 md:px-10 pt-2 pb-16 space-y-6">
      {/* Lineup — green pitch with mowed-turf stripes; jersey
          silhouettes for empty slots. Same visual language as
          Vicente's pitch so stat comps feel like fielding a team
          rather than picking from a list. Lineup Fill toggle sits
          top-right ABOVE the lineup box, mirroring its placement on
          Vicente's pitch (top-left there, top-right here per spec). */}
      <section>
        <div className="flex items-end justify-between mb-2.5">
          <div className="eyebrow">Lineup</div>
          <LineupFillToggle compId={comp.id} />
        </div>
        <div
          className="relative overflow-hidden rounded-md p-4 md:p-5 -mx-1 md:mx-0"
          style={{
            background: `
              radial-gradient(80% 60% at 50% 30%, rgba(34,197,94,0.20) 0%, transparent 65%),
              linear-gradient(180deg, #0d1811 0%, #0a120d 100%)
            `,
          }}
        >
          {/* Sprint-6 v5 chrome — per-comp accent stripe across the
              top of the pitch + soft accent wash from the upper edge.
              Lights the stat-comp pitch with the same colour family
              as the dashboard carousel slide for that comp
              (Cristiano's = orange, Lionel's = sky, Luka's = violet,
              Ngolo's = green, Thibaut's = sky). z-10 stays under the
              page-level comp dropdown (z-30) so opening it doesn't
              get sliced by this strip. */}
          <div
            aria-hidden
            className="absolute top-0 left-0 right-0 z-10"
            style={{ height: 3, background: compAccent(comp.id) }}
          />
          <div
            aria-hidden
            className="absolute pointer-events-none"
            style={{
              inset: 0,
              background: `radial-gradient(60% 28% at 50% 0%, color-mix(in srgb, ${compAccent(comp.id)} 22%, transparent) 0%, transparent 70%)`,
            }}
          />
          <div className="pitch-stripes absolute inset-0 opacity-50" aria-hidden />
          {/* Center-circle accent — same broadcast vocabulary as
              the Vicente's pitch. */}
          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-center pointer-events-none" aria-hidden>
            <div className="w-32 h-32 rounded-full border border-white/10" />
          </div>
          {/* 3-col grid at every comp size so the tile footprint is
              constant — Thibaut's Wall (2 picks) places its picks in
              cols 1 + 3, leaving col 2 empty so the two tiles spread
              to the pitch edges instead of inflating to fill half the
              row each. */}
          <div className="relative grid grid-cols-3 gap-3 place-items-center">
            {starterSlotIds.map((slot, idx) => {
              const cardId = localPicks[slot]
              const card = cardId ? cardById.get(cardId) : null
              const wasPreFilled = serverPicks.find((r) => r.slot === slot)?.isPreFilled
              const colClass =
                comp.starterSlots === 2
                  ? (idx === 0 ? "col-start-1" : "col-start-3")
                  : ""
              return (
                <div key={slot} className={colClass}>
                  <SlotTile
                    slot={slot}
                    index={idx + 1}
                    card={card}
                    disabled={locked}
                    isPreFilled={Boolean(wasPreFilled && card)}
                    onClick={() => handleSlotClick(slot)}
                    onClear={() => handleSlotClear(slot)}
                  />
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* Bench — sits below the pitch per spec. Same footprint as
          Vicente's bench (w-24 dashed boxes with "Bench N" labels;
          no jersey silhouette). */}
      <section>
        <div className="eyebrow mb-2.5">Bench</div>
        <div className="flex gap-2.5">
          {benchSlotIds.map((slot, idx) => {
            const cardId = localPicks[slot]
            const card = cardId ? cardById.get(cardId) : null
            const wasPreFilled = serverPicks.find((r) => r.slot === slot)?.isPreFilled
            return (
              <SlotTile
                key={slot}
                slot={slot}
                index={idx + 1}
                card={card}
                disabled={locked}
                isPreFilled={Boolean(wasPreFilled && card)}
                bench
                onClick={() => handleSlotClick(slot)}
                onClear={() => handleSlotClear(slot)}
              />
            )
          })}
        </div>
      </section>

      {/* Save / status row */}
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs text-muted">
          {locked
            ? "Round in play — picks locked."
            : dirty
              ? "Unsaved changes"
              : loading
                ? "Loading picks…"
                : "Saved"}
        </div>
        <div className="flex items-center gap-2">
          {save.state === "error" && (
            <span className="text-state-danger text-xs">{save.message}</span>
          )}
          {save.state === "saved" && (
            <span className="text-primary text-xs">Saved</span>
          )}
          <Button
            size="sm"
            disabled={locked || !dirty || save.state === "saving"}
            onClick={handleSave}
          >
            {save.state === "saving" ? "Saving…" : "Save picks"}
          </Button>
        </div>
      </div>

      {/* Available rail */}
      <section>
        <div className="eyebrow mb-2.5">
          Available
          {comp.positionLock && (
            <span className="text-muted/70 ml-2 normal-case tracking-normal">
              · {comp.positionLock} only
            </span>
          )}
        </div>
        {availableCards.length === 0 ? (
          <div className="text-muted text-sm py-6 text-center">
            {comp.positionLock
              ? `No more eligible ${comp.positionLock} cards in your inventory. Trade for more.`
              : "All your cards are in this lineup."}
          </div>
        ) : (
          <div className="flex gap-3 overflow-x-auto pb-2 -mx-5 px-5 md:-mx-10 md:px-10">
            {availableCards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => {
                  // Tap a rail card = fill the first empty slot, or open
                  // picker if every slot is full.
                  const emptySlot = allSlotIds.find((s) => !localPicks[s])
                  if (!emptySlot) {
                    setPickerSlot(starterSlotIds[0])  // open picker on starter slot 1 to swap
                    return
                  }
                  setLocalPicks((prev) => ({ ...prev, [emptySlot]: card.id }))
                }}
                className="shrink-0 hover:scale-105 transition-transform disabled:opacity-50"
                disabled={locked}
                aria-label={`Add ${card.player.shortName} to lineup`}
              >
                <PlayerCardComponent player={card.player} card={card} size="sm" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Picker modal */}
      {pickerSlot && (
        <SlotPickerModal
          slot={pickerSlot}
          inventory={eligibleCards}
          currentlyAssigned={localPicks}
          onPick={handlePickCard}
          onClose={() => setPickerSlot(null)}
        />
      )}
    </div>
  )
}

// ---- SlotTile ----------------------------------------------------------

function SlotTile({
  slot, index, card, disabled, isPreFilled, bench, onClick, onClear,
}: {
  slot: string
  index: number
  card: PlayerCard | null | undefined
  disabled: boolean
  isPreFilled: boolean
  bench?: boolean
  onClick: () => void
  onClear: () => void
}) {
  if (card) {
    return (
      <div className="relative group">
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          className={cn(
            "block w-full transition-transform",
            !disabled && "hover:scale-[1.02] cursor-pointer",
            isPreFilled && "ring-2 ring-primary/40 rounded-md",
          )}
          aria-label={`Slot ${slot} — ${card.player.shortName} (tap to swap)`}
        >
          <PlayerCardComponent player={card.player} card={card} size="sm" />
        </button>
        {!disabled && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onClear() }}
            className={cn(
              "absolute -top-1.5 -right-1.5 w-6 h-6 rounded-full",
              "bg-state-danger text-white flex items-center justify-center",
              "opacity-0 group-hover:opacity-100 transition-opacity shadow-md",
            )}
            aria-label="Remove from slot"
          >
            <X className="w-3.5 h-3.5" strokeWidth={2.5} />
          </button>
        )}
        {isPreFilled && (
          <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2">
            <span className="mono uppercase text-[8px] tracking-[0.1em] font-semibold text-primary bg-card px-1.5 py-0.5 rounded">
              Pre-filled
            </span>
          </div>
        )}
      </div>
    )
  }
  // Bench empty tile — Vicente's style: dashed-border box with a
  // simple "Bench N" label. No shirt silhouette.
  if (bench) {
    return (
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={cn(
          "w-24 aspect-[63/88] rounded-lg border border-dashed flex items-center justify-center transition-colors",
          "border-border-subtle text-muted",
          !disabled && "hover:border-border-soft cursor-pointer",
          disabled && "opacity-50 cursor-not-allowed",
        )}
        aria-label={`Empty bench slot — tap to pick`}
      >
        <span className="text-muted text-[11px]">Bench {index}</span>
      </button>
    )
  }

  // Lineup empty tile — bare jersey silhouette sized to the filled
  // card footprint (w-24 aspect-[63/88]). No card-outline rectangle
  // around it; the shirt itself is the affordance.
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "w-24 aspect-[63/88] flex items-center justify-center transition-transform",
        !disabled && "hover:scale-[1.03] cursor-pointer",
        disabled && "opacity-50 cursor-not-allowed",
        "text-white/70",
      )}
      aria-label={`Empty pick ${index} — tap to fill`}
    >
      <svg viewBox="0 0 60 60" className="w-full h-full" aria-hidden>
        <path
          d={JERSEY_PATH}
          fill="rgba(11,11,12,0.45)"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="3 2"
          strokeLinejoin="round"
          opacity={0.85}
        />
        <g transform="translate(30 36)" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none">
          <line x1="-4" y1="0" x2="4" y2="0" />
          <line x1="0" y1="-4" x2="0" y2="4" />
        </g>
      </svg>
    </button>
  )
}

// ---- SlotPickerModal ---------------------------------------------------
// Tap-to-fill overlay. Same UX as a select — the slot's eligible
// inventory rendered as a grid, tap card to confirm.

function SlotPickerModal({
  slot, inventory, currentlyAssigned, onPick, onClose,
}: {
  slot: string
  inventory: PlayerCard[]
  currentlyAssigned: Record<string, string | null>
  onPick: (cardId: string) => void
  onClose: () => void
}) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-end md:items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Choose card for ${slot}`}
        className="bg-card border border-card-border rounded-xl w-full max-w-2xl max-h-[80vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b border-card-border sticky top-0 bg-card">
          <div>
            <div className="eyebrow">Pick a card</div>
            <div className="text-xs text-muted mt-0.5">
              {slot.startsWith("bench") ? "Bench slot" : "Starter slot"} · tap a card
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-md text-muted hover:text-text-primary hover:bg-foreground/5 flex items-center justify-center"
            aria-label="Close picker"
          >
            <X className="w-4 h-4" strokeWidth={2.4} />
          </button>
        </div>
        <div className="p-4 grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
          {inventory.map((card) => {
            const inUseSlot = Object.entries(currentlyAssigned).find(([s, cid]) => cid === card.id && s !== slot)?.[0]
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => onPick(card.id)}
                className="text-left hover:scale-105 transition-transform relative"
              >
                <PlayerCardComponent player={card.player} card={card} size="sm" />
                {inUseSlot && (
                  <div className="absolute inset-x-0 bottom-1 mx-1 bg-state-warning/90 text-black mono uppercase text-[8px] tracking-[0.1em] text-center py-0.5 rounded">
                    In {inUseSlot.replace("_", " ")}
                  </div>
                )}
              </button>
            )
          })}
          {inventory.length === 0 && (
            <div className="col-span-full text-center py-12 text-muted text-sm">
              No eligible cards in your inventory.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
