"use client"

// /fixtures — tournament hub.
//
// Layout (top to bottom):
//   1. Tournament header strip — name + dates + phase chip
//   2. Tab toggle: Matches | Standings | Bracket | News
//   3. Tab body — MatchesTab, StandingsTab, KnockoutBracket, or NewsTab
//
// All data comes from /api/tournament in a single fetch (small payload).
// Live polling lives inside MatchesTab so the rest of the page doesn't
// re-render on score ticks. NewsTab pulls /api/news?all=1 on its own
// (independent of the tournament bundle).

import { useState } from "react"
import { useTournament } from "./use-tournament"
import { MatchesTab } from "./matches-tab"
import { StandingsTab } from "./standings-tab"
import { KnockoutBracket } from "./knockout-bracket"
import { NewsTab } from "./news-tab"
import { cn } from "@/lib/utils"

type Tab = "matches" | "standings" | "bracket" | "news"

export function FixturesPage() {
  const { data, loading, error } = useTournament()
  const [tab, setTab] = useState<Tab>("matches")

  if (error) {
    return (
      <div className="px-4 py-8 text-center">
        <div className="eyebrow eyebrow-acid mb-2">Tournament unavailable</div>
        <p className="text-sm text-muted">{error.message}</p>
      </div>
    )
  }

  if (loading || !data) {
    return (
      <div className="px-4 py-8">
        <div className="h-12 bg-surface-elevated rounded-md animate-pulse mb-4" />
        <div className="h-8 bg-surface-elevated rounded-md animate-pulse mb-6 w-1/2" />
        <div className="space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-14 bg-surface-elevated rounded-md animate-pulse" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="pb-24 md:pb-8">
      {/* Tournament header — sticky on scroll so the comp identity stays
          visible while the user scrubs through matchdays. */}
      <header
        className={cn(
          "sticky top-[52px] md:top-0 z-20",
          "bg-surface-base/85 backdrop-blur-md border-b border-border-subtle",
        )}
      >
        <div className="px-4 pt-4 pb-3">
          <div className="eyebrow text-[9px] mb-1">Tournament</div>
          <h1 className="font-display text-2xl md:text-3xl tracking-tight uppercase leading-none">
            {data.tournament.shortName}
          </h1>
          <div className="mt-2 flex items-center gap-2 flex-wrap">
            <span className="mono text-[10px] uppercase tracking-[0.14em] text-muted">
              {formatRange(data.tournament.startDate, data.tournament.endDate)}
            </span>
            <PhaseChip phase={data.tournament.phase} />
          </div>
        </div>

        {/* Tabs — thick acid underline on active, matches the rest of
            the app's tab vocabulary. */}
        <div className="px-4 flex gap-6 border-t border-border-subtle/40 overflow-x-auto">
          <TabButton label="Matches"   active={tab === "matches"}   onClick={() => setTab("matches")} />
          <TabButton label="Standings" active={tab === "standings"} onClick={() => setTab("standings")} />
          <TabButton label="Bracket"   active={tab === "bracket"}   onClick={() => setTab("bracket")} />
          <TabButton label="News"      active={tab === "news"}      onClick={() => setTab("news")} />
        </div>
      </header>

      <div className="px-4 pt-4">
        {tab === "matches" && <MatchesTab data={data} />}
        {tab === "standings" && <StandingsTab data={data} />}
        {tab === "bracket" && <KnockoutBracket data={data} />}
        {tab === "news" && <NewsTab />}
      </div>
    </div>
  )
}

function TabButton({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "py-3 mono uppercase text-[11px] tracking-[0.14em] font-semibold transition-colors",
        "border-b-2",
        active ? "text-text-primary border-primary" : "text-text-quaternary border-transparent hover:text-text-secondary",
      )}
      aria-pressed={active}
    >
      {label}
    </button>
  )
}

function PhaseChip({ phase }: { phase: string }) {
  const label = (
    phase === "pre" ? "PRE-TOURNAMENT" :
    phase === "group" ? "GROUP STAGE" :
    phase === "knockout" ? "KNOCKOUTS" :
    "COMPLETE"
  )
  const tone = phase === "complete" ? "text-muted border-border-subtle" : "text-primary border-primary/40"
  return (
    <span className={cn("mono uppercase text-[9px] tracking-[0.14em] px-1.5 py-0.5 rounded border", tone)}>
      {label}
    </span>
  )
}

function formatRange(start: string, end: string): string {
  const s = new Date(start)
  const e = new Date(end)
  const sameMonth = s.getUTCMonth() === e.getUTCMonth() && s.getUTCFullYear() === e.getUTCFullYear()
  const fmt = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).toUpperCase()
  if (sameMonth) {
    return `${fmt(s)} – ${e.getUTCDate()}, ${e.getUTCFullYear()}`
  }
  return `${fmt(s)} – ${fmt(e)} ${e.getUTCFullYear()}`
}
