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
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { LineupFillToggle } from "./lineup-fill-toggle"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { compFitScore } from "@/lib/competition-heuristic"
import { type CompMeta, compAccent } from "@/lib/competitions-meta"
import { getPlayerPositions, type Position } from "@/types"
import { SlotTile, SlotPickerModal } from "./stat-comp-picker-tiles"

interface StatCompPickerProps {
  comp: CompMeta
  /** Current round id for this comp. UI fetches picks scoped to this
   *  round; locked rounds disable editing (read-only display). */
  roundId: string | null
  lockAt: Date | null
}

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

  // Eligibility filter — Thibaut's = GK only. Versatile players whose
  // `positions[]` list includes the lock count as eligible even when
  // their primary `position` is different.
  const eligibleCards = useMemo(() => {
    if (comp.positionLock) {
      const lock: Position = comp.positionLock
      return cards.filter((c) => getPlayerPositions(c.player).includes(lock))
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

// SlotTile + SlotPickerModal moved to ./stat-comp-picker-tiles.tsx —
// they're prop-driven presentational pieces with no shared state.
