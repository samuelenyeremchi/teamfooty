"use client"

// Pitch slot components — extracted from team-builder.tsx so the
// main TeamBuilder file can stay focused on state + layout.
//
// Three pieces here:
//   PitchSlot         — desktop (md+) full-card pitch slot. Renders
//                       a PlayerCardComponent or a dashed empty
//                       outline; the captain toggle + remove buttons
//                       hang below the card.
//   MobilePitchSlot   — portrait pitch jersey-shaped slot. SVG kit
//                       silhouette filled with the player's nation
//                       gradient and stroked in the rank color.
//   PitchMetricToggle — small two-segment pill that flips the giant
//                       readout between "rating" (FIFA card overall)
//                       and "avg pts" (sum / matches played). Lives
//                       on both pitch views.

import { Plus, X as XIcon } from "lucide-react"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { cn } from "@/lib/utils"
import { getNationGradient } from "@/lib/nation-colors"
import type { PlayerCard, Position } from "@/types"

export interface Slot {
  key: string
  position: Position
  label: string
  row: number
  col: number
  totalInRow: number
}

// --------------------------------------------------------------------------
// PitchSlot — one desktop pitch position (role label, card or empty
// slot, captain & remove buttons).

interface PitchSlotProps {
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
}

export function PitchSlot({
  slot, card, isSelected, isCaptain, displayValue,
  onSlotClick, onCardTap, onSetCaptain, onRemove,
}: PitchSlotProps) {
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

// --------------------------------------------------------------------------
// PitchMetricToggle — two-segment pill that flips the giant readout
// between "rating" (FIFA card overall) and "avg pts" (sum / matches
// played). Pre-tournament every card shows "—" in avg-pts mode,
// which is the honest empty state (no data yet).

export function PitchMetricToggle({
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

// --------------------------------------------------------------------------
// MobilePitchSlot — portrait-pitch jersey-shaped slot. SVG kit
// silhouette (sleeves + V-neck body) filled with the player's nation
// gradient and stroked in the rank color. Empty slots render the same
// outline dashed with a plus + role label inside. Absolute-positioned
// by percentage so the layout scales with device width.

// Jersey path (60×60 viewBox). Drawn from a hand sketch — smooth
// quadratic curves throughout, no straight shoulder/sleeve seams.
// Trace, clockwise from the left side of the crew-neck collar:
//   neck-base → shoulder curve → sleeve cap → sleeve outer-drop →
//   rounded sleeve hem → armpit → body L → CONCAVE hem (the "smile"
//   that gives the kit its silhouette) → body R → armpit → mirror
//   right sleeve → shoulder → crew-neck arc back to start.
const JERSEY_PATH =
  "M 24 8 Q 18 8 13 10 Q 8 11 5 16 Q 3 22 4 26 Q 5 28 10 27 Q 14 26 14 22 L 14 54 Q 30 60 46 54 L 46 22 Q 46 26 50 27 Q 55 28 56 26 Q 57 22 55 16 Q 52 11 47 10 Q 42 8 36 8 Q 30 13 24 8 Z"

interface MobilePitchSlotProps {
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
}

export function MobilePitchSlot({
  slot, x, y, card, isCaptain, isSelected, displayValue,
  onSlotClick, onCardTap, onSetCaptain, onRemove,
}: MobilePitchSlotProps) {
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
        {/* Kit number + position chip stacked over the jersey body.
            The kit number is the per-player squad number from the
            roster (Player.jerseyNumber). Replaces the rating/avg-pts
            readout that lived here pre-redesign — the metric chip
            below the jersey now carries that role. font-display
            (Anton) keeps the broadcast feel without dragging a serif
            into the pitch view. Falls back to "—" when the roster
            scrape didn't provide a number. */}
        <div className="relative flex flex-col items-center pt-3.5 pointer-events-none">
          <span
            className="font-display tab text-white"
            style={{
              fontSize: 20,
              lineHeight: 0.9,
              textShadow: "0 1px 2px rgba(0,0,0,0.55)",
            }}
          >
            {card.player.jerseyNumber ?? "—"}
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

      {/* Name + metric chip row — sits below the jersey. The metric
          chip flips between rating and avg-pts via the parent's
          PitchMetricToggle (the displayValue prop). Pre-tournament
          and avg-pts mode renders "—" honestly. Decimal avg-pts
          values render with one decimal so 8.4 reads cleanly next to
          the integer 92. */}
      <div className="flex items-center gap-1 max-w-[100px]">
        <div
          className="px-1.5 py-0.5 rounded-[4px] text-[10px] font-semibold text-white truncate min-w-0"
          style={{
            background: "rgba(10,12,15,0.85)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          {card.player.shortName.split(" ").slice(-1)[0]}
        </div>
        <div
          className="px-1 py-0.5 rounded-[4px] mono tab text-[10px] font-bold text-white shrink-0"
          style={{
            background: "rgba(10,12,15,0.85)",
            border: `1px solid ${rankColor}55`,
            color: rankColor,
          }}
        >
          {displayValue === undefined
            ? card.player.rating
            : displayValue === null
              ? "—"
              : Number.isInteger(displayValue)
                ? displayValue
                : displayValue.toFixed(1)}
        </div>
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
