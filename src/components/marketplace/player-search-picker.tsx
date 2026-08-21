"use client"

// Player search + result dropdown — used by the open-offers and barter
// tabs to let the buyer pick a target player by name. Both tabs had
// near-identical inline pickers (search input + filtered ALL_PLAYERS
// dropdown with position chip + name + nationality); abstracted here.
//
// Differences across the two callers:
//   - max results visible (8 vs 10)
//   - whether to show a rank label on the right
//   - selection callback (each tab fetches different listing data on
//     pick, so the parent owns the side effect)
//
// The picker stays uncontrolled-with-confirmation: it shows results
// only when search.length >= 2 AND nothing is selected yet. Selecting
// a player closes the dropdown by setting `selectedPlayerId`; the
// parent clears it (sets to null) to reopen.

import { ALL_PLAYERS } from "@/data/players"
import { RANK_LABELS } from "@/types"
import { cn, matchesSearch } from "@/lib/utils"

interface PlayerSearchPickerProps {
  search: string
  onSearchChange: (s: string) => void
  selectedPlayerId: string | null
  onSelect: (playerId: string, shortName: string) => void
  /** Optional <label> + htmlFor for screen readers / form alignment.
   *  Both consumers don't always render a label, hence optional. */
  inputId?: string
  labelText?: string
  placeholder?: string
  /** Cap the dropdown — barter uses 8, open-offers uses 10. */
  maxResults?: number
  /** Open-offers shows a rank chip; barter does not. */
  showRankChip?: boolean
}

export function PlayerSearchPicker({
  search,
  onSearchChange,
  selectedPlayerId,
  onSelect,
  inputId,
  labelText,
  placeholder = "Search player name...",
  maxResults = 10,
  showRankChip = false,
}: PlayerSearchPickerProps) {
  const hasResults = search.length >= 2 && !selectedPlayerId

  return (
    <div>
      {labelText && inputId && (
        <label htmlFor={inputId} className="text-muted text-xs block mb-1">{labelText}</label>
      )}
      <input
        id={inputId}
        type="text"
        placeholder={placeholder}
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        className="w-full bg-background border border-card-border rounded-md px-4 py-2.5 text-foreground text-sm placeholder:text-muted focus:outline-none focus:border-primary"
      />
      {hasResults && (
        <div className="mt-2 bg-background border border-card-border rounded-md max-h-48 overflow-y-auto">
          {ALL_PLAYERS
            .filter((p) =>
              matchesSearch(p.name, search) ||
              matchesSearch(p.shortName, search) ||
              matchesSearch(p.nationality, search) ||
              // Club too — the first thing anyone types in a club game.
              matchesSearch(p.club ?? "", search),
            )
            .slice(0, maxResults)
            .map((p) => (
              <button
                key={p.id}
                onClick={() => onSelect(p.id, p.shortName)}
                className="w-full text-left px-4 py-2 hover:bg-foreground/5 flex items-center gap-3 text-sm"
              >
                <span className={cn(
                  "text-[10px] font-bold px-1.5 py-0.5 rounded text-foreground",
                  p.position === "GK" ? "bg-yellow-500"
                    : p.position === "DEF" ? "bg-blue-500"
                    : p.position === "MID" ? "bg-green-500"
                    : "bg-red-500",
                )}>
                  {p.position}
                </span>
                <span className="text-foreground">{p.shortName}</span>
                <span className="text-muted text-xs">{p.club ?? p.nationality}</span>
                {showRankChip && (
                  <span className={cn(
                    "text-xs ml-auto",
                    p.rank === "world-class" ? "text-yellow-400"
                      : p.rank === "elite" ? "text-purple-400"
                      : p.rank === "first-team" ? "text-blue-400"
                      : "text-slate-400",
                  )}>
                    {RANK_LABELS[p.rank]}
                  </span>
                )}
              </button>
            ))}
        </div>
      )}
    </div>
  )
}
