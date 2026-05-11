"use client"

// PlayerOverlayProvider — global context that resolves a card overlay
// (INJURED / SUSPENDED) for any playerId at render time.
//
// Mounts once at the (app) layout level. Fetches /api/player-status
// at boot, caches the rows in memory for the session. PlayerCardComponent
// reads from this context as a fallback when no explicit `state` prop
// is passed, so every card render across the app gets the overlay
// automatically without each surface having to plumb status data.
//
// When the provider isn't mounted (e.g., /dev/preview's standalone
// card-overlay screen passes explicit state), the default selector
// returns null and PlayerCardComponent renders unchanged.

import { createContext, useContext, useEffect, useState, type ReactNode } from "react"

/** Overlay shape that PlayerCardComponent's `state` prop accepts. */
export type CardOverlay =
  | { kind: "injured" | "suspended"; detail?: string }
  | null

interface StatusRow {
  player_id: string
  status: "out" | "doubtful" | "suspended"
  reason: string | null
  returns_at: string | null
  matches_out: number | null
  updated_at: string
}

type Selector = (playerId: string) => CardOverlay

const PlayerOverlayContext = createContext<Selector>(() => null)

export function PlayerOverlayProvider({ children }: { children: ReactNode }) {
  const [rows, setRows] = useState<StatusRow[] | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch("/api/player-status")
      .then((r) => r.json())
      .then((d: { items?: StatusRow[] }) => {
        if (!cancelled && Array.isArray(d?.items)) setRows(d.items)
      })
      .catch(() => {
        // Silent — overlay falls back to "no overlay" if the fetch
        // fails. Better to render cards without status indicators
        // than crash the whole tree.
      })
    return () => { cancelled = true }
  }, [])

  // Selector closes over the latest rows. Looking up by playerId is
  // O(N) on every call; the active-status table is small (dozens of
  // rows at most across the whole tournament) so a linear scan is
  // fine and avoids a Map rebuild on every render.
  const get: Selector = (playerId) => {
    if (!rows) return null
    const row = rows.find((r) => r.player_id === playerId)
    if (!row) return null
    return overlayFromRow(row)
  }

  return (
    <PlayerOverlayContext.Provider value={get}>
      {children}
    </PlayerOverlayContext.Provider>
  )
}

/**
 * Read the overlay for a single player. Returns null when:
 *   - The provider isn't mounted (e.g., standalone preview)
 *   - The /api/player-status fetch hasn't resolved yet
 *   - The player has no active status row
 */
export function usePlayerOverlay(playerId: string): CardOverlay {
  const selector = useContext(PlayerOverlayContext)
  return selector(playerId)
}

/**
 * Map a player_status row to the overlay shape PlayerCardComponent
 * accepts. Sub-line detail prefers the most-specific source:
 *   - Suspension with matches_out → '1 MATCH' / '2 MATCHES'
 *   - Injury with reason → the reason text uppercased
 *   - Doubtful → 'DOUBTFUL'
 *   - Otherwise → 'OUT'
 *
 * Day-counting from returns_at intentionally NOT computed here —
 * Date.now() in a render-body call would trip React 19's purity
 * lint. The cron writes matches_out for suspensions and the
 * reason text for injuries; both are stable strings.
 */
function overlayFromRow(row: StatusRow): CardOverlay {
  if (row.status === "suspended") {
    const detail = row.matches_out != null
      ? `${row.matches_out} ${row.matches_out === 1 ? "MATCH" : "MATCHES"}`
      : (row.reason ? row.reason.toUpperCase() : "SUSPENDED")
    return { kind: "suspended", detail }
  }
  if (row.status === "doubtful") {
    return { kind: "injured", detail: "DOUBTFUL" }
  }
  // status === "out"
  const detail = row.reason ? row.reason.toUpperCase() : "OUT"
  return { kind: "injured", detail }
}
