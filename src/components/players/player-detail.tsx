"use client"

// Dedicated per-player page. Reached from the composite-card-modal's
// "See more" CTA on the key-stats slide. NOT the card surface — the
// card lives in the modal/marketplace; this page is the curated
// player profile (bio + attribute chart + tournament stats +
// performance logs).
//
// Layout:
//   1. Top bar: back chevron + name + nationality/club avatar line
//   2. Bio paragraph + info bar (age, height, foot, kit)
//   3. Attribute hexagon (PAC/SHO/PAS/DRI/DEF/PHY)
//   4. Season Stats section — full SofaScore-style stat dictionary
//      (Matches/Attacking/Passes/Defending/Other/Cards for outfield,
//      Matches/Goalkeeping/Cards for GKs).
//   5. Performance log bar graph — horizontal scroll, tap-to-popup
//      relevant match events.
//
// Heavy pieces (hexagon SVG, stat aggregation + dictionary, performance
// bars + match peek) live in sibling files so this orchestrator stays
// focused on layout + data fetching.

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { ChevronLeft } from "lucide-react"
import type { Player, MatchLogEvent } from "@/types"
import { getBio } from "@/data/player-bios"
import { getPlayerMeta } from "@/data/player-meta"
import { AttributeHexagon } from "./player-detail-hexagon"
import { aggregateLog, StatDictionary } from "./player-detail-stats"
import { PerformanceLogBars, MatchPeek } from "./player-detail-perf"

function ageFromDob(iso?: string): number | null {
  if (!iso) return null
  const dob = new Date(iso)
  if (Number.isNaN(dob.getTime())) return null
  const ms = Date.now() - dob.getTime()
  return Math.floor(ms / (365.25 * 24 * 60 * 60 * 1000))
}

export function PlayerDetail({
  player,
  initialMatchLog,
}: {
  player: Player
  /**
   * Optional preloaded match log. When provided the component skips
   * the live /api/match-log fetch and renders against it directly —
   * used by /dev/preview to drive the surface against deterministic
   * mock data. Production callers (the /players/[playerId] route)
   * leave this undefined and let the fetch run.
   */
  initialMatchLog?: MatchLogEvent[]
}) {
  const router = useRouter()
  const isGK = player.position === "GK"

  const [matchLog, setMatchLog] = useState<MatchLogEvent[]>(initialMatchLog ?? [])
  // What player id we last loaded into matchLog. Drives the `loading`
  // derivation below — if the prop's player.id is ahead of the
  // fetched id, we're loading. Avoids a setLoading(true) inside the
  // effect, which the React 19 lint rule blocks. When initialMatchLog
  // is supplied we mark this player as already-fetched so the loading
  // state never flips on.
  const [fetchedPlayerId, setFetchedPlayerId] = useState<string | null>(
    initialMatchLog ? player.id : null,
  )
  const [selectedMatch, setSelectedMatch] = useState<MatchLogEvent | null>(null)
  const loading = fetchedPlayerId !== player.id

  useEffect(() => {
    // Skip the fetch when the parent supplies a preloaded log — used
    // by /dev/preview to render against mock data without hitting
    // /api/match-log.
    if (initialMatchLog) return
    let cancelled = false
    fetch(`/api/match-log?playerId=${player.id}`)
      .then((r) => r.json())
      .catch(() => null)
      .then((data) => {
        if (cancelled) return
        const events = (data?.events ?? []) as MatchLogEvent[]
        setMatchLog(events.sort((a, b) => a.matchday - b.matchday))
        setFetchedPlayerId(player.id)
      })
    return () => { cancelled = true }
  }, [player.id, initialMatchLog])

  const aggregated = useMemo(() => aggregateLog(matchLog), [matchLog])
  // getPlayerMeta returns curated values for marquee players + a
  // deterministic fallback for everyone else — same source the
  // composite-card-modal bio slide uses, so the data here matches
  // what users saw in the modal before tapping "See more".
  const meta = getPlayerMeta(player)
  const bio = getBio(player)

  return (
    <div className="min-h-screen bg-background">
      {/* Top bar — back chevron + identity. Reads as the page title. */}
      <header className="sticky top-0 z-20 bg-background/95 backdrop-blur border-b border-border-subtle">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label="Back"
            className="-ml-2 p-2 rounded-md text-muted hover:text-foreground hover:bg-foreground/5 transition-colors"
          >
            <ChevronLeft className="w-5 h-5" strokeWidth={2} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-foreground font-semibold text-base leading-tight truncate">
              {player.name}
            </p>
            <p className="text-muted text-xs leading-tight truncate mt-0.5">
              {player.club ?? player.nationality}
              {player.club && player.nationality && <> · {player.nationality}</>}
            </p>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-5 space-y-7">
        {/* Bio paragraph. Falls back to a generic position-aware
            description when no curated bio exists. */}
        {bio && (
          <p className="text-foreground/85 text-sm leading-relaxed">
            {bio}
          </p>
        )}

        {/* 4-cell info bar — age · height · foot · kit. Sourced from
            getPlayerMeta() so it matches the composite-card-modal
            bio slide. Fallback to DOB-derived age + Player fields
            if a meta lookup ever returns blank for some reason. */}
        <div className="grid grid-cols-4 gap-2 bg-card border border-card-border rounded-md py-3">
          <InfoCell label="Age"    value={meta.age != null ? String(meta.age) : (ageFromDob(player.dateOfBirth) != null ? String(ageFromDob(player.dateOfBirth)) : "—")} />
          <InfoCell label="Height" value={meta.height || (player.heightCm != null ? `${player.heightCm}cm` : "—")} />
          <InfoCell label="Foot"   value={meta.foot || (player.preferredFoot ? formatFoot(player.preferredFoot) : "—")} />
          <InfoCell label="Kit"    value={meta.kit != null ? `#${meta.kit}` : (player.jerseyNumber != null ? `#${player.jerseyNumber}` : "—")} />
        </div>

        {/* Attribute hexagon — 6-stat radar (PAC/SHO/PAS/DRI/DEF/PHY).
            Same data as the FIFA-card stat band, just visualised. */}
        <section>
          <p className="mono uppercase text-[10px] text-muted tracking-[0.18em] mb-3">
            Attribute Overview
          </p>
          <div className="bg-card border border-card-border rounded-md p-5">
            <AttributeHexagon player={player} rank={player.rank} />
          </div>
        </section>

        {/* Season Stats. WC ships with no comp dropdown — the
            section header reads "Season Stats" outright; post-WC
            we'll add the league + UCL dropdown above this block. */}
        <section>
          <p className="mono uppercase text-[10px] text-muted tracking-[0.18em] mb-3">
            Season Stats
          </p>
          {loading ? (
            <p className="text-muted text-sm py-6 text-center bg-card border border-card-border rounded-md">
              Loading season stats…
            </p>
          ) : matchLog.length === 0 ? (
            <p className="text-muted text-sm py-6 text-center bg-card border border-card-border rounded-md">
              No matches played yet — stats fill in after the first match
            </p>
          ) : (
            <StatDictionary agg={aggregated} matches={matchLog.length} isGK={isGK} />
          )}
        </section>

        {/* Performance log — bar chart. Tap any bar to peek the
            match's relevant events in a popup. */}
        <section>
          <p className="mono uppercase text-[10px] text-muted tracking-[0.18em] mb-3">
            Performance Log
          </p>
          {loading ? (
            <p className="text-muted text-sm py-6 text-center bg-card border border-card-border rounded-md">
              Loading performance log…
            </p>
          ) : matchLog.length === 0 ? (
            <p className="text-muted text-sm py-6 text-center bg-card border border-card-border rounded-md">
              No matches played yet — log fills in after the first match
            </p>
          ) : (
            <PerformanceLogBars
              events={matchLog}
              rank={player.rank}
              onTap={setSelectedMatch}
            />
          )}
        </section>
      </main>

      {selectedMatch && (
        <MatchPeek
          event={selectedMatch}
          position={player.position}
          onClose={() => setSelectedMatch(null)}
        />
      )}
    </div>
  )
}

function InfoCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-center min-w-0">
      <div className="mono uppercase text-[9px] text-muted tracking-[0.1em] truncate">
        {label}
      </div>
      <div className="serif tab text-base text-foreground mt-1 truncate">
        {value}
      </div>
    </div>
  )
}

function formatFoot(f: "left" | "right" | "both"): string {
  switch (f) {
    case "left":  return "Left"
    case "right": return "Right"
    case "both":  return "Both"
  }
}
