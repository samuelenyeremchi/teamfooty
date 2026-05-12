"use client"

// /fixtures — tournament hub.
//
// Layout (top to bottom):
//   1. Tournament header strip — name + dates + phase chip
//   2. Tab toggle: Matches | Standings | News
//   3. Tab body — MatchesTab, StandingsTab, or NewsTab
//
// Bracket lives inside StandingsTab (knockout panel) — it would be
// redundant as its own top-level tab. KnockoutBracket the component
// is still used inside StandingsTab; this file just doesn't surface
// it as a sibling tab.
//
// All data comes from /api/tournament in a single fetch (small payload).
// Live polling lives inside MatchesTab so the rest of the page doesn't
// re-render on score ticks. NewsTab pulls /api/news?all=1 on its own
// (independent of the tournament bundle).

import { useEffect, useState } from "react"
import { useTournament } from "./use-tournament"
import { MatchesTab } from "./matches-tab"
import { StandingsTab } from "./standings-tab"
import { NewsTab } from "./news-tab"
import { cn } from "@/lib/utils"

type Tab = "matches" | "standings" | "news"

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

        {/* Pre-kickoff countdown band. Renders only when the tournament
            hasn't started yet (nextKickoffAt is in the future). During
            practice T1 this anchors at MD1 first kickoff (May 16 12:00 UTC).
            Drops once practice is live and the matches tab carries the
            UX weight instead. */}
        <CountdownBand kickoffIso={data.tournament.nextKickoffAt} />

        {/* Tabs — thick acid underline on active, matches the rest of
            the app's tab vocabulary. */}
        <div className="px-4 flex gap-6 border-t border-border-subtle/40">
          <TabButton label="Matches"   active={tab === "matches"}   onClick={() => setTab("matches")} />
          <TabButton label="Standings" active={tab === "standings"} onClick={() => setTab("standings")} />
          <TabButton label="News"      active={tab === "news"}      onClick={() => setTab("news")} />
        </div>
      </header>

      <div className="px-4 pt-4">
        {tab === "matches" && <MatchesTab data={data} />}
        {tab === "standings" && <StandingsTab data={data} />}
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
  // Two phase vocabularies live in the data — the legacy bundle's
  // coarse "pre" / "group" / "knockout" / "complete" and tournament_state's
  // finer "pre-start" / "group" / "ro32" / "ro16" / "qf" / "sf" /
  // "final" / "complete". Map both to user-facing labels here so the
  // chip stays accurate as the cron advances knockout rounds.
  const label = (
    phase === "pre" || phase === "pre-start" ? "PRE-TOURNAMENT" :
    phase === "group" ? "GROUP STAGE" :
    phase === "ro32" ? "ROUND OF 32" :
    phase === "ro16" ? "ROUND OF 16" :
    phase === "qf" ? "QUARTER FINALS" :
    phase === "sf" ? "SEMI FINALS" :
    phase === "final" ? "FINAL" :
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

/** Countdown band — renders the days/hours/minutes until the next
 *  kickoff anchor (practice T1 MD1 today; real WC MD1 between practice
 *  end and June 11). Refreshes every minute. Returns null when the
 *  anchor is null or in the past so the band disappears once the
 *  tournament is live. */
function CountdownBand({ kickoffIso }: { kickoffIso?: string | null }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])
  if (!kickoffIso) return null
  const kickoff = new Date(kickoffIso).getTime()
  const ms = kickoff - now
  if (ms <= 0) return null
  const days = Math.floor(ms / 86_400_000)
  const hours = Math.floor((ms % 86_400_000) / 3_600_000)
  const mins = Math.floor((ms % 3_600_000) / 60_000)
  // Format kickoff time for the sub-label: "May 16 · 12:00 UTC".
  const kd = new Date(kickoffIso)
  const dateLabel = kd.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })
  const timeLabel = kd.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC", hour12: false })
  return (
    <div className="px-4 pb-3">
      <div className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2">
        <div className="mono uppercase text-[9px] tracking-[0.18em] text-primary">
          MATCHDAY 1 IN
        </div>
        <div className="font-display tab text-xl leading-none mt-1 text-text-primary">
          {days}<span className="text-muted text-base">d</span>{" "}
          {hours}<span className="text-muted text-base">h</span>{" "}
          {mins}<span className="text-muted text-base">m</span>
        </div>
        <div className="mono text-[10px] uppercase tracking-[0.14em] text-muted mt-1">
          Kickoff {dateLabel} · {timeLabel} UTC · picks lock 1h before
        </div>
      </div>
    </div>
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
