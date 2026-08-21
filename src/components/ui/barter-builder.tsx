"use client"

import { useMemo, useState } from "react"
import type { Player, PlayerCard, PlayerRank } from "@/types"
import { RANK_LABELS, RANK_COLORS } from "@/types"
import { PlayerCardComponent } from "./player-card"
import { Button } from "./button"
import { cn } from "@/lib/utils"
import { CLASS_POINTS } from "@/lib/packs"

/**
 * Barter builder — the "I want this player, here's what I'll trade"
 * surface. Renders the target card, a grid of the user's own cards
 * with multi-select, a live weight meter that tells the user whether
 * their offer is above/below the target's value, and a suggestions
 * row so casuals don't have to guess the shape of a fair trade.
 *
 * Weight formula mirrors BarterTradeEquation in composite-card-modal.tsx
 * so the meter a proposer sees here matches what the card owner sees
 * on the barter slide when the offer lands.
 *
 * Shared between:
 * - Composite modal slide 4 (inline when a non-owner taps "Propose")
 * - Marketplace barter tab (after selecting a wanted player)
 */
const RANK_WEIGHT_MULT: Record<PlayerRank, number> = {
  "world-class": 1.4,
  "elite": 1.1,
  "first-team": 0.9,
  "squad-player": 0.7,
}
// Barter weight is class-derived. It used to multiply the player's
// rating by a per-rank factor, but ratings no longer appear anywhere in
// the UI — a weight guide computed from a number the user can't see
// would be unexplainable. Class is visible on every card, so the guide
// is now something a user can reason about.
function cardWeight(rank: PlayerRank): number {
  return CLASS_POINTS[rank] * (RANK_WEIGHT_MULT[rank] ?? 1) * 12
}

function rankVarName(rank: PlayerRank): string {
  return ({
    "world-class": "--rank-worldclass",
    "elite": "--rank-elite",
    "first-team": "--rank-firstteam",
    "squad-player": "--rank-squad",
  } as const)[rank]
}

interface BarterBuilderProps {
  /** Player the user wants in the trade. */
  targetPlayer: Player
  /** User's own cards they can offer. Listed cards are eligible
   *  too — listing for sale and offering in a barter are independent
   *  stances; settlement re-checks ownership at acceptance time. */
  userCards: PlayerCard[]
  processing?: boolean
  submitLabel?: string
  onSubmit: (offeredCardIds: string[]) => void | Promise<void>
  onCancel?: () => void
  /** Suppresses the built-in target preview at the top. Used when
   *  a wrapping bottom-sheet provides its own card+stats header. */
  hideTarget?: boolean
}

export function BarterBuilder({
  targetPlayer,
  userCards,
  processing = false,
  submitLabel = "Propose barter",
  onSubmit,
  onCancel,
  hideTarget = false,
}: BarterBuilderProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set())
  // Listed cards stay eligible for barter — listing for cash sale and
  // offering in a barter are independent stances. The settlement
  // layer handles the race (e.g. listing gets bought while a barter
  // is pending) at acceptance time; selection is permissive.
  const eligibleCards = useMemo(() => userCards, [userCards])
  const targetWeight = cardWeight(targetPlayer.rank)

  const offered = useMemo(
    () => eligibleCards.filter((c) => selected.has(c.id)),
    [eligibleCards, selected],
  )
  const bulkFactor = offered.length > 0 ? 1 / Math.pow(offered.length, 0.25) : 0
  const offeredWeight =
    offered.reduce((s, c) => s + cardWeight(c.player.rank), 0) *
    bulkFactor
  const balance =
    offeredWeight > 0 && targetWeight > 0
      ? Math.round((offeredWeight / targetWeight - 1) * 100)
      : -100

  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
  }

  const targetRank = RANK_COLORS[targetPlayer.rank]
  const targetVar = rankVarName(targetPlayer.rank)

  // Suggestions — rough "what shape of trade lands around fair" guide.
  // Derived from the class multipliers so they stay in sync with the
  // meter's underlying formula.
  const suggestions = buildSuggestions(targetPlayer)

  const fairness: "under" | "fair" | "over" =
    balance < -15 ? "under" : balance > 15 ? "over" : "fair"

  return (
    <div className="space-y-4">
      {/* Target — who you're trying to trade for. Hidden when the
          builder is wrapped by a bottom-sheet that provides its own
          card+stats header (avoids double card render). */}
      {!hideTarget && (
        <div className="bg-background rounded-xl p-3 flex items-center gap-3">
          <PlayerCardComponent player={targetPlayer} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="mono text-[9px] text-muted tracking-widest uppercase">You want</p>
            <p className="text-foreground font-semibold text-sm truncate">{targetPlayer.name}</p>
            <p className={cn("mono text-[10px] tracking-widest uppercase mt-0.5", targetRank.text)}>
              {targetPlayer.position} · {RANK_LABELS[targetPlayer.rank]}
            </p>
          </div>
          <div className="text-right">
            <p className="mono text-[9px] text-muted tracking-widest">WEIGHT</p>
            <p className={cn("serif tab text-xl leading-none", targetRank.text)}>
              {Math.round(targetWeight)}
            </p>
          </div>
        </div>
      )}

      {/* Suggestions — cheat sheet for casuals. */}
      {suggestions.length > 0 && (
        <div className="space-y-1.5">
          <p className="mono text-[9px] text-muted tracking-widest uppercase">Fair trade shapes</p>
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((s) => (
              <span
                key={s}
                className="mono text-[10px] tracking-wide text-muted/90 bg-background border border-card-border rounded-full px-2.5 py-1"
              >
                {s}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Card picker — user's eligible cards. */}
      <div>
        <div className="flex items-baseline justify-between mb-2">
          <p className="mono text-[10px] text-muted tracking-widest uppercase">
            Your cards · tap to include
          </p>
          <p className="mono text-[10px] text-muted tracking-widest">
            {selected.size} selected
          </p>
        </div>
        {eligibleCards.length === 0 ? (
          <div className="bg-background rounded-xl p-5 text-center">
            <p className="text-muted text-sm">
              No cards in your collection yet to offer in a barter.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {eligibleCards.map((c) => (
              <button
                type="button"
                key={c.id}
                onClick={() => toggle(c.id)}
                className={cn(
                  "rounded-xl transition-transform",
                  selected.has(c.id) && "scale-[0.97]",
                )}
              >
                <PlayerCardComponent
                  player={c.player}
                  card={c}
                  size="sm"
                  selected={selected.has(c.id)}
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Live weight meter. */}
      {selected.size > 0 && (
        <div className="bg-background rounded-xl p-4 space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="mono text-[10px] text-muted tracking-widest uppercase">Barter weight</span>
            <span
              className={cn("mono tab text-sm font-semibold", {
                "text-emerald-400": fairness === "fair",
                "text-amber-400": fairness === "under",
                "text-rose-400": fairness === "over",
              })}
            >
              {balance >= 0 ? "+" : ""}
              {balance}%
            </span>
          </div>
          <div className="relative h-1.5 rounded-full bg-card-border/60 overflow-hidden">
            <div className="absolute inset-y-0 left-1/2 w-px bg-muted/40" />
            <div
              className="absolute inset-y-0 rounded-full"
              style={{
                left: "50%",
                width: `${Math.min(Math.abs(balance), 50)}%`,
                transform: balance >= 0 ? "translateX(0)" : "translateX(-100%)",
                background:
                  balance >= 0
                    ? `linear-gradient(90deg, color-mix(in srgb, var(${targetVar}) 35%, transparent), var(${targetVar}))`
                    : "linear-gradient(90deg, rgba(244,63,94,0.35), rgba(244,63,94,0.95))",
              }}
            />
          </div>
          <p className="text-muted text-[11px] leading-relaxed">
            {fairness === "fair"
              ? "Looks fair — the card owner is likely to consider this."
              : fairness === "under"
              ? "This offer looks under-weight. The owner may decline — add another card."
              : "This offer looks generous. The owner may accept quickly, but you could save a card."}
          </p>
        </div>
      )}

      {/* Actions. */}
      <div className="flex gap-2">
        {onCancel && (
          <Button
            variant="outline"
            className="flex-1"
            onClick={onCancel}
            disabled={processing}
          >
            Cancel
          </Button>
        )}
        <Button
          className="flex-[1.4]"
          onClick={() => onSubmit([...selected])}
          disabled={processing || selected.size === 0}
        >
          {processing
            ? "Posting…"
            : selected.size > 0
            ? `${submitLabel} · ${selected.size} card${selected.size === 1 ? "" : "s"}`
            : submitLabel}
        </Button>
      </div>
    </div>
  )
}

// Rough class-based suggestions. The multipliers in the weight formula
// produce these baselines for most target weights; we don't need to
// compute against every player, just sketch common shapes. Keeps the
// hint band short (≤ 3 chips) so it stays scannable.
function buildSuggestions(target: Player): string[] {
  const out: string[] = []
  const w = cardWeight(target.rank)
  // Pair weight for each class at mid-rating, rounded.
  const wcOne = cardWeight("world-class") // one World Class
  const eliteTwo = 2 * cardWeight("elite") * (1 / Math.pow(2, 0.25))
  const ftThree = 3 * cardWeight("first-team") * (1 / Math.pow(3, 0.25))
  const sqFour = 4 * cardWeight("squad-player") * (1 / Math.pow(4, 0.25))
  if (wcOne >= w * 0.8) out.push("1× World Class")
  if (eliteTwo >= w * 0.8 && eliteTwo <= w * 1.3) out.push("2× Elite")
  if (ftThree >= w * 0.8 && ftThree <= w * 1.3) out.push("3× First Team")
  if (sqFour >= w * 0.8 && sqFour <= w * 1.3) out.push("4× Squad")
  return out.slice(0, 3)
}
