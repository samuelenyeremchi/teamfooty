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
//   4. Tournament Stats section — full SofaScore-style stat dictionary
//      (Matches/Attacking/Passes/Defending/Other/Cards for outfield,
//      Matches/Goalkeeping/Cards for GKs).
//   5. Performance log bar graph — horizontal scroll, tap-to-popup
//      relevant match events.

import { useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { ChevronLeft, X as XIcon } from "lucide-react"
import type { Player, PlayerRank } from "@/types"
import { RANK_COLORS, RANK_LABELS } from "@/types"
import { getBio } from "@/data/player-bios"
import { getPlayerMeta } from "@/data/player-meta"
import { cn } from "@/lib/utils"

interface MatchLogRow {
  matchId: string
  matchday: number
  opponentTla: string | null
  opponentName: string | null
  goals: number
  assists: number
  minutesPlayed: number
  cleanSheet: boolean
  manOfTheMatch: boolean
  yellowCards: number
  redCards: number
  totalPoints: number
  chancesCreated: number
  keyPasses: number
  passCompletionPct: number | null
  saves: number
  goalsConceded: number
  tacklesWon: number
  interceptions: number
  blocks: number
  clearances: number
}

function matchdayLabel(md: number): string {
  switch (md) {
    case 4: return "R32"
    case 5: return "R16"
    case 6: return "QF"
    case 7: return "SF"
    case 8: return "F"
    default: return `MD${md}`
  }
}

function ageFromDob(iso?: string): number | null {
  if (!iso) return null
  const dob = new Date(iso)
  if (Number.isNaN(dob.getTime())) return null
  const ms = Date.now() - dob.getTime()
  return Math.floor(ms / (365.25 * 24 * 60 * 60 * 1000))
}

export function PlayerDetail({ player }: { player: Player }) {
  const router = useRouter()
  const rank = RANK_COLORS[player.rank]
  const isGK = player.position === "GK"

  const [matchLog, setMatchLog] = useState<MatchLogRow[]>([])
  // What player id we last loaded into matchLog. Drives the `loading`
  // derivation below — if the prop's player.id is ahead of the
  // fetched id, we're loading. Avoids a setLoading(true) inside the
  // effect, which the React 19 lint rule blocks.
  const [fetchedPlayerId, setFetchedPlayerId] = useState<string | null>(null)
  const [selectedMatch, setSelectedMatch] = useState<MatchLogRow | null>(null)
  const loading = fetchedPlayerId !== player.id

  useEffect(() => {
    let cancelled = false
    fetch(`/api/match-log?playerId=${player.id}`)
      .then((r) => r.json())
      .catch(() => null)
      .then((data) => {
        if (cancelled) return
        const events = (data?.events ?? []) as MatchLogRow[]
        setMatchLog(events.sort((a, b) => a.matchday - b.matchday))
        setFetchedPlayerId(player.id)
      })
    return () => { cancelled = true }
  }, [player.id])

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
              {player.nationality}
              {player.club && <> · {player.club}</>}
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

        {/* Tournament Stats. WC ships with no comp dropdown — the
            section header reads "Tournament Stats" outright; post-WC
            we'll add the league + UCL dropdown above this block. */}
        <section>
          <p className="mono uppercase text-[10px] text-muted tracking-[0.18em] mb-3">
            Tournament Stats
          </p>
          {loading ? (
            <p className="text-muted text-sm py-6 text-center bg-card border border-card-border rounded-md">
              Loading…
            </p>
          ) : matchLog.length === 0 ? (
            <p className="text-muted text-sm py-6 text-center bg-card border border-card-border rounded-md">
              No matches played yet — stats fill in after kickoff.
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
              Loading…
            </p>
          ) : matchLog.length === 0 ? (
            <p className="text-muted text-sm py-6 text-center bg-card border border-card-border rounded-md">
              Log lights up after Matchday 1.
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
          isGK={isGK}
          onClose={() => setSelectedMatch(null)}
        />
      )}
    </div>
  )
}

// ----------------------------------------------------------------
// Pieces
// ----------------------------------------------------------------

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
  return f === "both" ? "Both" : f === "left" ? "Left" : "Right"
}

// ----------------------------------------------------------------
// Attribute hexagon
// ----------------------------------------------------------------
//
// 6 stats arranged at 60° increments around a centre point. Player
// values render as a filled polygon over a hexagonal grid; corner
// labels show the stat code + value chip (FIFA-style).

function AttributeHexagon({ player, rank }: { player: Player; rank: PlayerRank }) {
  const rankColor = RANK_COLORS[rank]
  const isGK = player.position === "GK"

  // Outfield labels: PAC SHO PAS DRI DEF PHY
  // GK labels:       DIV HAN KIC REF SPE POS
  // Both share the underlying stat field order.
  const stats = isGK
    ? [
        { code: "DIV", value: player.stats.pace },
        { code: "HAN", value: player.stats.shooting },
        { code: "KIC", value: player.stats.passing },
        { code: "REF", value: player.stats.dribbling },
        { code: "SPE", value: player.stats.defending },
        { code: "POS", value: player.stats.physical },
      ]
    : [
        { code: "PAC", value: player.stats.pace },
        { code: "SHO", value: player.stats.shooting },
        { code: "PAS", value: player.stats.passing },
        { code: "DRI", value: player.stats.dribbling },
        { code: "DEF", value: player.stats.defending },
        { code: "PHY", value: player.stats.physical },
      ]

  // Hexagon geometry — points at 60° increments starting from the
  // top (index 0 = up). Layout in a 220×220 viewBox with centre at
  // (110, 110) and radius 70 for the outer ring.
  const cx = 110
  const cy = 110
  const r = 70

  const vertex = (i: number, scale: number) => {
    const angle = (Math.PI / 3) * i - Math.PI / 2  // start at top, rotate clockwise
    return {
      x: cx + r * scale * Math.cos(angle),
      y: cy + r * scale * Math.sin(angle),
    }
  }
  // Label positions sit slightly outside the outer ring.
  const labelPos = (i: number) => vertex(i, 1.28)

  // Player polygon — each stat scaled 0..99 → 0..1.
  const playerPath = stats
    .map((s, i) => {
      const v = Math.max(0, Math.min(99, s.value)) / 99
      const p = vertex(i, v)
      return `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`
    })
    .join(" ") + " Z"

  // Background grid — concentric hexagons at 25/50/75/100%.
  const grid = [0.25, 0.5, 0.75, 1].map((scale) =>
    Array.from({ length: 6 }, (_, i) => {
      const p = vertex(i, scale)
      return `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`
    }).join(" ") + " Z"
  )

  return (
    <div className="relative max-w-[280px] mx-auto">
      <svg viewBox="0 0 220 220" className="w-full h-auto">
        {/* Concentric grid */}
        {grid.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="color-mix(in srgb, var(--foreground) 12%, transparent)"
            strokeWidth="0.7"
          />
        ))}
        {/* Spokes */}
        {Array.from({ length: 6 }, (_, i) => {
          const p = vertex(i, 1)
          return (
            <line
              key={i}
              x1={cx} y1={cy}
              x2={p.x} y2={p.y}
              stroke="color-mix(in srgb, var(--foreground) 9%, transparent)"
              strokeWidth="0.5"
            />
          )
        })}
        {/* Player polygon */}
        <path
          d={playerPath}
          fill={`color-mix(in srgb, var(--rank-${rank.replace(/-/g, "")}) 22%, transparent)`}
          stroke={`var(--rank-${rank.replace(/-/g, "")})`}
          strokeWidth="1.6"
        />
      </svg>
      {/* Labels — absolutely positioned over the SVG so they read
          as crisp text instead of SVG <text> (which loses kerning at
          this scale). */}
      <div className="absolute inset-0 pointer-events-none">
        {stats.map((s, i) => {
          const p = labelPos(i)
          return (
            <div
              key={s.code}
              className="absolute -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5"
              style={{
                left: `${(p.x / 220) * 100}%`,
                top:  `${(p.y / 220) * 100}%`,
              }}
            >
              <span className="mono uppercase text-[10px] text-muted tracking-[0.04em]">
                {s.code}
              </span>
              <span
                className={cn("mono tab text-[10px] font-bold px-1.5 py-0.5 rounded", rankColor.text)}
                style={{
                  background: `color-mix(in srgb, var(--rank-${rank.replace(/-/g, "")}) 18%, transparent)`,
                }}
              >
                {s.value}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ----------------------------------------------------------------
// Stat dictionary
// ----------------------------------------------------------------
//
// Aggregates the per-fixture match log into per-section totals/
// per-game averages. SofaScore-style: section headers + label/value
// rows. Outfield gets Matches/Attacking/Passes/Defending/Other/Cards;
// GKs get Matches/Goalkeeping/Cards (the others would all be zero
// and add visual noise).

interface AggregatedStats {
  totalPlayed: number
  started: number
  minutesTotal: number
  minutesPerGame: number
  motm: number
  goals: number
  goalsPerGame: number
  assists: number
  shotsOnTargetTotal: number
  chancesCreatedTotal: number
  keyPassesTotal: number
  passPctAvg: number | null
  tacklesTotal: number
  interceptionsTotal: number
  blocksTotal: number
  clearancesTotal: number
  saves: number
  savesPerGame: number
  goalsConceded: number
  goalsConcededPerGame: number
  cleanSheets: number
  yellowCards: number
  redCards: number
}

function aggregateLog(events: MatchLogRow[]): AggregatedStats {
  const played = events.filter((e) => e.minutesPlayed > 0)
  const totalPlayed = played.length
  const minutesTotal = sum(played, (e) => e.minutesPlayed)
  const passPctValues = played.map((e) => e.passCompletionPct).filter((v): v is number => v != null && v > 0)
  return {
    totalPlayed,
    started: played.filter((e) => e.minutesPlayed >= 60).length,
    minutesTotal,
    minutesPerGame: totalPlayed > 0 ? Math.round(minutesTotal / totalPlayed) : 0,
    motm: played.filter((e) => e.manOfTheMatch).length,
    goals: sum(played, (e) => e.goals),
    goalsPerGame: totalPlayed > 0 ? round1(sum(played, (e) => e.goals) / totalPlayed) : 0,
    assists: sum(played, (e) => e.assists),
    shotsOnTargetTotal: 0,                   // populated when api/match-log exposes it
    chancesCreatedTotal: sum(played, (e) => e.chancesCreated),
    keyPassesTotal: sum(played, (e) => e.keyPasses),
    passPctAvg: passPctValues.length > 0
      ? round1(passPctValues.reduce((s, v) => s + v, 0) / passPctValues.length)
      : null,
    tacklesTotal: sum(played, (e) => e.tacklesWon),
    interceptionsTotal: sum(played, (e) => e.interceptions),
    blocksTotal: sum(played, (e) => e.blocks),
    clearancesTotal: sum(played, (e) => e.clearances),
    saves: sum(played, (e) => e.saves),
    savesPerGame: totalPlayed > 0 ? round1(sum(played, (e) => e.saves) / totalPlayed) : 0,
    goalsConceded: sum(played, (e) => e.goalsConceded),
    goalsConcededPerGame: totalPlayed > 0 ? round1(sum(played, (e) => e.goalsConceded) / totalPlayed) : 0,
    cleanSheets: played.filter((e) => e.cleanSheet).length,
    yellowCards: sum(played, (e) => e.yellowCards),
    redCards: sum(played, (e) => e.redCards),
  }
}

function sum<T>(arr: T[], pick: (t: T) => number): number {
  return arr.reduce((s, t) => s + pick(t), 0)
}
function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function StatDictionary({ agg, matches, isGK }: { agg: AggregatedStats; matches: number; isGK: boolean }) {
  void matches
  return (
    <div className="space-y-3">
      <StatSection title="Matches">
        <StatRow label="Total played"       value={agg.totalPlayed} />
        <StatRow label="Started"            value={agg.started} />
        <StatRow label="Minutes per game"   value={agg.minutesPerGame} />
        <StatRow label="Total minutes played" value={agg.minutesTotal} />
        <StatRow label="Man of the Match"   value={agg.motm} />
      </StatSection>

      {isGK ? (
        <StatSection title="Goalkeeping">
          <StatRow label="Goals conceded"          value={agg.goalsConceded} />
          <StatRow label="Goals conceded per game" value={agg.goalsConcededPerGame} />
          <StatRow label="Saves"                   value={agg.saves} />
          <StatRow label="Saves per game"          value={agg.savesPerGame} />
          <StatRow label="Clean sheets"            value={agg.cleanSheets} />
        </StatSection>
      ) : (
        <>
          <StatSection title="Attacking">
            <StatRow label="Goals"          value={agg.goals} />
            <StatRow label="Goals per game" value={agg.goalsPerGame} />
            <StatRow label="Shots on target" value={agg.shotsOnTargetTotal} />
          </StatSection>

          <StatSection title="Passes">
            <StatRow label="Assists"          value={agg.assists} />
            <StatRow label="Key passes"       value={agg.keyPassesTotal} />
            <StatRow label="Chances created"  value={agg.chancesCreatedTotal} />
            <StatRow label="Pass completion"  value={agg.passPctAvg != null ? `${agg.passPctAvg}%` : "—"} />
          </StatSection>

          <StatSection title="Defending">
            <StatRow label="Tackles"        value={agg.tacklesTotal} />
            <StatRow label="Interceptions"  value={agg.interceptionsTotal} />
            <StatRow label="Blocks"         value={agg.blocksTotal} />
            <StatRow label="Clearances"     value={agg.clearancesTotal} />
          </StatSection>
        </>
      )}

      <StatSection title="Cards">
        <StatRow label="Yellow"  value={agg.yellowCards} />
        <StatRow label="Red"     value={agg.redCards} />
      </StatSection>
    </div>
  )
}

function StatSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-card border border-card-border rounded-md overflow-hidden">
      <div className="px-4 py-2.5 border-b border-card-border/60 bg-surface-raised/30">
        <p className="text-foreground font-semibold text-sm">{title}</p>
      </div>
      <div className="px-4 py-2.5 divide-y divide-card-border/40">
        {children}
      </div>
    </div>
  )
}

function StatRow({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="flex items-baseline justify-between py-2 first:pt-1 last:pb-1">
      <span className="text-foreground/85 text-sm">{label}</span>
      <span className="serif tab text-foreground text-sm">{value}</span>
    </div>
  )
}

// ----------------------------------------------------------------
// Performance log — bar graph + tap-to-popup
// ----------------------------------------------------------------

function PerformanceLogBars({
  events, rank, onTap,
}: {
  events: MatchLogRow[]
  rank: PlayerRank
  onTap: (e: MatchLogRow) => void
}) {
  const sorted = [...events].sort((a, b) => a.matchday - b.matchday)
  // Bars scale to the absolute max — gives negative bars (own goal,
  // red, errors-leading-to-goal) visible space below the zero line.
  const maxAbs = Math.max(1, ...sorted.map((e) => Math.abs(e.totalPoints)))
  const colorVar = `var(--rank-${rank.replace(/-/g, "")})`

  return (
    <div className="bg-card border border-card-border rounded-md p-4">
      <div className="overflow-x-auto -mx-4 px-4 pb-1">
        <div className="flex gap-2 items-stretch min-w-max h-44">
          {sorted.map((e) => {
            const pct = (Math.abs(e.totalPoints) / maxAbs) * 100
            const isNeg = e.totalPoints < 0
            return (
              <button
                key={e.matchId}
                type="button"
                onClick={() => onTap(e)}
                className="flex flex-col items-center gap-1.5 w-12 shrink-0 group"
              >
                <p className={cn(
                  "serif tab text-xs leading-none transition-colors",
                  isNeg ? "text-state-danger" : "text-foreground/85 group-hover:text-foreground",
                )}>
                  {e.totalPoints > 0 ? "+" : ""}{e.totalPoints.toFixed(1)}
                </p>
                <div className="relative w-full flex-1 flex items-end">
                  <div
                    className="w-full rounded-sm transition-opacity group-hover:opacity-80"
                    style={{
                      height: `${pct}%`,
                      background: isNeg
                        ? "color-mix(in srgb, var(--state-danger) 70%, transparent)"
                        : `color-mix(in srgb, ${colorVar} 65%, transparent)`,
                      minHeight: 2,
                    }}
                  />
                </div>
                <p className="mono uppercase text-[9px] text-muted tracking-[0.06em] truncate w-full text-center">
                  {matchdayLabel(e.matchday)}
                </p>
                {e.opponentTla && (
                  <p className="mono uppercase text-[8px] text-muted/60 tracking-[0.06em] truncate w-full text-center">
                    vs {e.opponentTla}
                  </p>
                )}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ----------------------------------------------------------------
// Match peek popup — relevant events for one fixture
// ----------------------------------------------------------------
//
// Cap: ~6 rows. Each row is a counted event (goal × N, assist × N,
// yellow × 1, MOTM badge, clean sheet, etc.) — only relevant rows
// for the player's role and the actual event count. Position
// determines which optional rows show up (e.g. clean sheet for
// GKs/DEFs, shots on target for outfielders).

function MatchPeek({
  event, isGK, onClose,
}: {
  event: MatchLogRow
  isGK: boolean
  onClose: () => void
}) {
  const rows: { label: string; count?: number; suffix?: string; tone?: "good" | "bad" }[] = []
  if (event.minutesPlayed === 0) {
    rows.push({ label: "Did not play", tone: "bad" })
  } else {
    if (event.goals > 0)             rows.push({ label: "Goal",          count: event.goals, tone: "good" })
    if (event.assists > 0)           rows.push({ label: "Assist",        count: event.assists, tone: "good" })
    if (event.manOfTheMatch)         rows.push({ label: "Man of the Match", tone: "good" })
    if (isGK || event.cleanSheet) {
      if (event.cleanSheet)          rows.push({ label: "Clean sheet",   tone: "good" })
    }
    if (isGK && event.saves > 0)     rows.push({ label: "Save",          count: event.saves, tone: "good" })
    if (event.chancesCreated > 0 && rows.length < 5) {
      rows.push({ label: "Chance created", count: event.chancesCreated })
    }
    if (event.keyPasses > 0 && rows.length < 5) {
      rows.push({ label: "Key pass", count: event.keyPasses })
    }
    if (event.tacklesWon > 0 && rows.length < 5 && !isGK) {
      rows.push({ label: "Tackle", count: event.tacklesWon })
    }
    if (event.yellowCards > 0)       rows.push({ label: "Yellow card",   count: event.yellowCards, tone: "bad" })
    if (event.redCards > 0)          rows.push({ label: "Red card",      count: event.redCards, tone: "bad" })
    if (event.goalsConceded > 0 && isGK) {
      rows.push({ label: "Goal conceded", count: event.goalsConceded, tone: "bad" })
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="bg-card border border-card-border rounded-md max-w-sm w-full overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-card-border flex items-center justify-between">
          <div>
            <p className="mono uppercase text-[10px] text-muted tracking-[0.14em]">
              {matchdayLabel(event.matchday)}
              {event.opponentTla && ` · vs ${event.opponentTla}`}
            </p>
            <p className="font-display text-lg text-foreground mt-0.5">
              {event.totalPoints > 0 ? "+" : ""}{event.totalPoints.toFixed(1)} pts
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-muted hover:text-foreground transition-colors p-1 -mr-1"
          >
            <XIcon className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>
        <div className="px-4 py-3">
          {rows.length === 0 ? (
            <p className="text-muted text-sm py-2 text-center">
              Played {event.minutesPlayed}&apos;. No standout events.
            </p>
          ) : (
            <ul className="space-y-2">
              {rows.slice(0, 6).map((r, i) => (
                <li key={i} className="flex items-center justify-between gap-3">
                  <span className={cn(
                    "text-sm",
                    r.tone === "good" ? "text-foreground" : r.tone === "bad" ? "text-state-danger" : "text-foreground/85",
                  )}>
                    {r.label}
                  </span>
                  {r.count != null && (
                    <span className={cn(
                      "serif tab text-base",
                      r.tone === "good" ? "text-primary" : r.tone === "bad" ? "text-state-danger" : "text-foreground",
                    )}>
                      × {r.count}{r.suffix ? r.suffix : ""}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
