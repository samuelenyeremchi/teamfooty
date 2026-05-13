"use client"

// Card Forge tab — burn-mechanic UI with three modes:
//
//   Combine (upward)   — sacrifice 2-10 cards for a chance at a
//                        higher-rank single card. Forbids World
//                        Class inputs (already at the top).
//   Burn (downward)    — sacrifice 1 card for 2-4 lower-rank cards
//                        (guaranteed minimums per source rank).
//                        Forbids Squad Player input (already at
//                        the bottom).
//   Retire             — swap any 1 card for a same-rank
//                        replacement. Used for retiring/unsupported
//                        players.
//
// Owns its own burn state. The list of `cards` and a `userId` come
// from the parent; on success the component refreshes the user's
// cards directly into the app store so the underlying inventory
// stays in sync without a page reload.

import { useEffect, useState } from "react"
import Link from "next/link"
import { Flame } from "lucide-react"
import { useAuthFetch } from "@/lib/auth-fetch"
import { useAppStore } from "@/lib/store"
import { refreshUserCards } from "@/lib/marketplace"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { type PlayerCard, type PlayerRank, RANK_LABELS } from "@/types"
import { TICKET_WEIGHT, type TicketTier } from "@/lib/tf-display"
import { TicketArt } from "@/components/shop/ticket-art"

type BurnMode = "upward" | "downward" | "retirement"

interface BurnResult {
  result?: { playerName: string; rank: string }
  results?: { playerName: string; rank: string }[]
}

interface ForgeTabProps {
  cards: PlayerCard[]
  userId: string | null
}

export function ForgeTab({ cards, userId }: ForgeTabProps) {
  const authFetch = useAuthFetch()
  const [burnMode, setBurnMode] = useState<BurnMode>("upward")
  const [burnSelected, setBurnSelected] = useState<Set<string>>(new Set())
  const [burnProcessing, setBurnProcessing] = useState(false)
  const [burnResult, setBurnResult] = useState<BurnResult | null>(null)
  const [burnError, setBurnError] = useState<string | null>(null)
  const [burnConfirm, setBurnConfirm] = useState(false)

  // Forge ticket inventory + the combine-input picker counts.
  // Tickets are only meaningful in upward combine — downward and
  // retirement modes ignore them.
  const [ticketInventory, setTicketInventory] = useState<Record<TicketTier, number>>({ wood: 0, bronze: 0, silver: 0 })
  const [ticketsUsed, setTicketsUsed] = useState<Record<TicketTier, number>>({ wood: 0, bronze: 0, silver: 0 })

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    // authFetch (not plain fetch) — tickets endpoint is auth-gated.
    authFetch(`/api/tf/tickets?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: { inventory?: Record<TicketTier, number> }) => {
        if (!cancelled && d?.inventory) setTicketInventory(d.inventory)
      })
      .catch(() => { /* non-fatal; picker just shows 0s */ })
    return () => { cancelled = true }
  }, [userId, authFetch])

  const ticketsTotal = ticketsUsed.wood + ticketsUsed.bronze + ticketsUsed.silver

  const adjustTicketUsage = (tier: TicketTier, delta: number) => {
    setTicketsUsed((prev) => {
      const next = { ...prev }
      const wanted = next[tier] + delta
      // Clamp: can't go below 0, can't exceed inventory, can't push
      // total inputs above the 10-input combine cap.
      const totalAfter = ticketsTotal - prev[tier] + Math.max(0, wanted)
      const headroomFromInventory = ticketInventory[tier]
      const headroomFromCap = 10 - burnSelected.size - (ticketsTotal - prev[tier])
      const clamped = Math.max(0, Math.min(wanted, headroomFromInventory, headroomFromCap < 0 ? 0 : headroomFromCap))
      next[tier] = clamped
      // Re-read totalAfter against clamped value (might have been
      // constrained by either headroom).
      void totalAfter
      return next
    })
  }

  const toggleBurnCard = (id: string) => {
    // Downward (Burn) and Retirement (Replace) are single-select.
    // Clicking a new card replaces the current selection instead of
    // adding to it; clicking the already-selected card clears it.
    // Upward (Combine) keeps the multi-select set semantics (2–10
    // cards).
    if (burnMode === "downward" || burnMode === "retirement") {
      setBurnSelected((prev) => (prev.has(id) ? new Set() : new Set([id])))
      return
    }
    const next = new Set(burnSelected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setBurnSelected(next)
  }

  const burnSelectedCards = cards.filter((c) => burnSelected.has(c.id))
  const burnSelectedRank = burnSelectedCards[0]?.player.rank || null

  const canBurn = (): boolean => {
    if (burnMode === "upward") {
      // Cards + tickets (any mix). World-Class cards still blocked
      // (tickets can't be World-Class — there's no Silver+ tier).
      const total = burnSelected.size + ticketsTotal
      if (total < 2 || total > 10) return false
      if (burnSelectedCards.some((c) => c.player.rank === "world-class")) return false
      return true
    }
    if (burnSelected.size === 0) return false
    if (burnMode === "downward") return burnSelected.size === 1 && burnSelectedRank !== "squad-player"
    if (burnMode === "retirement") return burnSelected.size === 1
    return false
  }

  // Filter cards by eligible rank for each mode
  const eligibleCards = cards.filter((c) => {
    if (burnMode === "upward") return c.player.rank !== "world-class"  // Can't combine World Class
    if (burnMode === "downward") return c.player.rank !== "squad-player" // Can't burn down Squad Player
    return true                                                         // Replace: any card
  })

  const handleBurn = async () => {
    if (!userId || !canBurn()) return
    setBurnProcessing(true)
    setBurnError(null)
    setBurnResult(null)
    setBurnConfirm(false)
    try {
      // Tickets only matter for the upward combine; the other two
      // modes ignore the field and the schema rejects it.
      const payload: Record<string, unknown> = {
        action: burnMode,
        userId,
        cardIds: [...burnSelected],
      }
      if (burnMode === "upward" && ticketsTotal > 0) {
        const t: Partial<Record<TicketTier, number>> = {}
        if (ticketsUsed.wood > 0) t.wood = ticketsUsed.wood
        if (ticketsUsed.bronze > 0) t.bronze = ticketsUsed.bronze
        if (ticketsUsed.silver > 0) t.silver = ticketsUsed.silver
        payload.tickets = t
      }
      const res = await authFetch("/api/burn", { method: "POST", body: JSON.stringify(payload) })
      const data = await res.json()
      if (data.success) {
        setBurnResult(data)
        setBurnSelected(new Set())
        setTicketsUsed({ wood: 0, bronze: 0, silver: 0 })
        // Wait a moment for DB to commit, then refresh
        await new Promise((r) => setTimeout(r, 300))
        const fresh = await refreshUserCards(userId)
        useAppStore.setState({ cards: fresh })
        // Pull the latest ticket inventory too — server consumed
        // some on a ticketful combine. Skip when this was an
        // all-card combine to save a roundtrip.
        if (burnMode === "upward" && ticketsTotal > 0) {
          authFetch(`/api/tf/tickets?userId=${encodeURIComponent(userId)}`)
            .then((r) => r.json())
            .then((d: { inventory?: Record<TicketTier, number> }) => {
              if (d?.inventory) setTicketInventory(d.inventory)
            })
            .catch(() => { /* non-fatal */ })
        }
      } else {
        setBurnError(data.error || "Burn failed")
      }
    } catch (err) { setBurnError(String(err)) }
    setBurnProcessing(false)
  }

  return (
    <div className="mb-8">
      {/* Forge mode selector — marketplace-style tab bar with a
          colour-coded underline on the active tab. Mode descriptions
          move below the bar so all three buttons stay the same
          compact height regardless of which is active. Underline
          tints: green = Combine (constructive), red = Burn
          (destructive), slate = Retire (neutral swap).

          All three modes unlock together once the group stage of
          the active tournament (practice T1/T2 or real WC) ends.
          The API enforces this — clicking through pre-MD3 returns
          a 403. The UI lets users browse the modes but warns at
          submit time. Every reward card is drawn from teams still
          in the bracket; the alive-team filter tightens as more
          teams eliminate through R32 / R16 / QF / SF. */}
      {(() => {
        const modes = [
          { key: "upward" as const,    label: "Combine", desc: "Merge 2-10 cards — more cards + higher rank = better odds.",   underline: "bg-green-500", locked: false },
          { key: "downward" as const,  label: "Burn",    desc: "Sacrifice a card for 2-4 lower cards (guaranteed minimums).",  underline: "bg-red-500",   locked: false },
          { key: "retirement" as const, label: "Retire", desc: "Swap a retiring or unsupported player for a same-tier card.", underline: "bg-slate-400", locked: false },
        ]
        const active = modes.find((m) => m.key === burnMode)
        return (
          <>
            <div className="flex border-b border-card-border mb-3">
              {modes.map(({ key, label, underline, locked }) => (
                <button
                  key={key}
                  onClick={() => {
                    if (locked) return
                    setBurnMode(key); setBurnSelected(new Set()); setBurnResult(null); setBurnError(null)
                  }}
                  disabled={locked}
                  aria-disabled={locked}
                  title={locked ? "Available once the World Cup starts" : undefined}
                  className={cn(
                    "flex-1 px-3 py-2.5 text-center text-sm font-semibold transition-colors relative",
                    locked
                      ? "text-muted/40 cursor-not-allowed"
                      : burnMode === key ? "text-foreground" : "text-muted hover:text-foreground",
                  )}
                >
                  {label}
                  {locked && (
                    <span className="ml-1.5 mono uppercase text-[8px] tracking-[0.14em] text-muted/60 align-middle">
                      WC ONLY
                    </span>
                  )}
                  {burnMode === key && !locked && (
                    <span
                      className={cn("absolute left-0 right-0 -bottom-px h-0.5 rounded-t", underline)}
                      aria-hidden
                    />
                  )}
                </button>
              ))}
            </div>
            {active?.locked ? (
              <p className="text-muted text-xs mb-4">
                Retire unlocks once the World Cup starts on June 11. Until then, use Combine or Burn.
              </p>
            ) : (
              active && <p className="text-muted text-xs mb-4">{active.desc}</p>
            )}
          </>
        )
      })()}

      {/* Result */}
      {burnResult && (
        <div className="bg-gradient-to-r from-primary/10 to-accent/10 border border-primary/30 rounded-lg p-4 mb-4 text-center">
          <p className="text-foreground font-bold">Forge Complete!</p>
          {burnResult.result && <p className="text-primary">{burnResult.result.playerName} — {RANK_LABELS[burnResult.result.rank as PlayerRank]}</p>}
          {burnResult.results && burnResult.results.map((r, i) => (
            <p key={i} className="text-primary">{r.playerName} — {RANK_LABELS[r.rank as PlayerRank]}</p>
          ))}
        </div>
      )}
      {burnError && <div className="bg-state-danger/10 border border-state-danger/20 rounded-xl p-3 mb-4 text-center"><p className="text-state-danger text-sm">{burnError}</p></div>}

      {/* Forge tickets — only meaningful in upward combine. Inventory
          is fetched on mount; the picker lets the user dial in
          ticket counts that count toward the 2-10 input cap and
          add to total weight (Wood=1 / Bronze=3 / Silver=8). Tickets
          are TF-purchased substitutes for owned cards — combine
          outcome remains chance-based regardless of whether the
          inputs are cards, tickets, or a mix. */}
      {burnMode === "upward" && (
        <div className="mb-4 bg-card border border-card-border rounded-lg p-4">
          <div className="flex items-center justify-between mb-3">
            <div>
              <p className="mono uppercase text-[10px] tracking-[0.14em] text-primary font-semibold inline-flex items-center gap-1.5">
                <Flame className="w-3 h-3" strokeWidth={2.4} aria-hidden />
                Forge tickets
              </p>
              <p className="text-muted text-[11px] mt-0.5">
                Optional combine inputs — TF-purchased substitutes for cards
              </p>
            </div>
            <Link
              href="/shop"
              className="mono uppercase text-[10px] tracking-[0.14em] text-primary hover:text-brand-emphasis"
            >
              Buy in Shop →
            </Link>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(["wood", "bronze", "silver"] as TicketTier[]).map((tier) => {
              const owned = ticketInventory[tier] ?? 0
              const used = ticketsUsed[tier]
              const headroomFromCap = 10 - burnSelected.size - ticketsTotal
              const canIncrement = used < owned && headroomFromCap > 0
              return (
                <div
                  key={tier}
                  className={cn(
                    "flex flex-col items-center gap-2 p-2 rounded-md border",
                    used > 0 ? "border-primary/50 bg-primary/5" : "border-card-border",
                  )}
                >
                  <TicketArt tier={tier} className="w-12" />
                  <div className="text-center">
                    <p className="mono uppercase text-[9px] tracking-[0.14em] text-muted">
                      Weight {TICKET_WEIGHT[tier]}
                    </p>
                    <p className="mono tab text-[11px] text-foreground/90">
                      {used} / {owned}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={used === 0}
                      onClick={() => adjustTicketUsage(tier, -1)}
                      className={cn(
                        "w-6 h-6 rounded text-sm font-bold transition-colors",
                        used === 0
                          ? "bg-card-border/40 text-muted/40 cursor-not-allowed"
                          : "bg-card-border text-foreground hover:bg-card-border/80",
                      )}
                      aria-label={`Remove one ${tier} ticket`}
                    >
                      −
                    </button>
                    <button
                      type="button"
                      disabled={!canIncrement}
                      onClick={() => adjustTicketUsage(tier, 1)}
                      className={cn(
                        "w-6 h-6 rounded text-sm font-bold transition-colors",
                        canIncrement
                          ? "bg-primary text-primary-foreground hover:bg-brand-emphasis"
                          : "bg-card-border/40 text-muted/40 cursor-not-allowed",
                      )}
                      aria-label={`Add one ${tier} ticket`}
                    >
                      +
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          {ticketInventory.wood + ticketInventory.bronze + ticketInventory.silver === 0 && (
            <p className="text-muted text-[11px] mt-3 text-center">
              You don&rsquo;t own any tickets yet. Earn $TF and pick some up in the{" "}
              <Link href="/shop" className="underline decoration-dotted hover:text-foreground">
                Shop
              </Link>
              .
            </p>
          )}
        </div>
      )}

      {/* Confirmation modal */}
      {burnConfirm && (
        <div className="bg-state-danger/10 border border-state-danger/30 rounded-lg p-5 mb-4">
          <h4 className="text-state-danger font-bold mb-2">Confirm burn</h4>
          <p className="text-muted text-sm mb-4">
            This is <strong className="text-foreground">permanent</strong>. {burnSelected.size} card{burnSelected.size > 1 ? "s" : ""} will be destroyed forever.
            {burnMode === "upward" && " You will receive 1 card. Higher total weight = better odds at a higher rank."}
            {burnMode === "downward" && burnSelectedRank === "world-class" && " You will receive 2-4 cards (guaranteed at least 1 Elite)."}
            {burnMode === "downward" && burnSelectedRank === "elite" && " You will receive 2-3 cards (guaranteed at least 1 First Team)."}
            {burnMode === "downward" && burnSelectedRank === "first-team" && " You will receive 2 Squad Player cards."}
            {burnMode === "retirement" && " You will receive 1 card of the same rank."}
          </p>
          <div className="flex gap-3 justify-center">
            <Button variant="outline" size="sm" onClick={() => setBurnConfirm(false)}>Cancel</Button>
            <Button size="sm" onClick={handleBurn} disabled={burnProcessing} className="bg-red-600 hover:bg-red-700">
              {burnProcessing ? "Forging..." : "Confirm Burn"}
            </Button>
          </div>
        </div>
      )}

      {/* Card selection counter — bold X/N reads as a status, not as
          instructions. Combine caps at 10, Burn / Retire at 1.
          Restrictions (no World Class for Combine, no Squad Player
          for Burn-down) are already enforced by card-eligibility
          filtering and the action button copy below — they don't
          need to be spelled out here. */}
      <p className="flex items-baseline gap-2 mb-3">
        <span className={cn(
          "font-display tab text-3xl leading-none",
          burnSelected.size + (burnMode === "upward" ? ticketsTotal : 0) > 0 ? "text-primary" : "text-foreground/85",
        )}>
          {burnSelected.size + (burnMode === "upward" ? ticketsTotal : 0)}
        </span>
        <span className="font-display tab text-3xl leading-none text-muted/40">
          /{burnMode === "upward" ? 10 : 1}
        </span>
        <span className="mono uppercase text-[10px] text-muted tracking-widest">
          {burnMode === "upward" ? "inputs" : "selected"}
        </span>
      </p>
      <div className="flex flex-wrap gap-3 mb-4">
        {eligibleCards.map((card) => (
          <div key={card.id} className="relative">
            <PlayerCardComponent
              player={card.player}
              card={card}
              size="sm"
              selected={burnSelected.has(card.id)}
              onClick={() => toggleBurnCard(card.id)}
            />
            {burnSelected.has(card.id) && (
              <div className="absolute inset-0 bg-state-danger/20 rounded-xl border-2 border-state-danger flex items-center justify-center pointer-events-none">
                <span className="text-xl">&#128293;</span>
              </div>
            )}
          </div>
        ))}
      </div>

      {burnSelected.size > 0 && !burnConfirm && (
        <div className="text-center">
          <Button onClick={() => setBurnConfirm(true)} disabled={!canBurn()} className={cn(canBurn() ? "bg-red-600 hover:bg-red-700" : "opacity-50")}>
            {canBurn()
              ? burnMode === "upward" ? `Combine ${burnSelected.size} Cards` : burnMode === "downward" ? "Burn Card" : "Retire Card"
              : burnMode === "upward" ? `Select 2-10 cards (no World Class)` : "Select a card"}
          </Button>
        </div>
      )}
    </div>
  )
}
