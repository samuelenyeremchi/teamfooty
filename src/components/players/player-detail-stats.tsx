"use client"

// Tournament Stats section for the player profile — SofaScore-style
// dictionary that aggregates the per-fixture match log into per-section
// totals + per-game averages.
//
//   MatchLogRow      — server contract for /api/match-log events; also
//                      consumed by the Performance Log piece, so this
//                      file owns the canonical type.
//   AggregatedStats  — output of aggregateLog; the shape StatDictionary
//                      reads from.
//   aggregateLog     — collapses an array of MatchLogRow into the
//                      aggregate shape (filtering DNPs out of averages).
//   StatDictionary   — section-headed table. Outfield gets Matches /
//                      Attacking / Passes / Defending / Cards; GKs get
//                      Matches / Goalkeeping / Cards (other sections
//                      would all be zero and add visual noise).

import type React from "react"

export interface MatchLogRow {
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

export interface AggregatedStats {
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

export function aggregateLog(events: MatchLogRow[]): AggregatedStats {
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

export function StatDictionary({ agg, matches, isGK }: { agg: AggregatedStats; matches: number; isGK: boolean }) {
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
