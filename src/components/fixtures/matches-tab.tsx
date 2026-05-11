"use client"

// Matches tab — matchday slider on top, dated match groups below.
//
// Slider chips: one per matchday (1..N). Group-stage matchdays render
// as "MD 1 / MD 2 / MD 3", knockout rounds render as "R16 / QF / SF /
// 3RD / FINAL". Active chip is the brutalist hard-shadow primary
// (matches the rest of the app's chip vocabulary).
//
// Match list: filtered by selected matchday, grouped by date, then
// sorted by kickoff. Each match row carries a soft highlight when its
// status is "live" or "ht" — those statuses are re-fetched every 30s
// via useLiveFixtures and merged onto the base bundle by fixture id.

import { useMemo, useRef, useState, useEffect } from "react"
import { cn } from "@/lib/utils"
import { Flag } from "@/components/ui/flag"
import { fifaToIso } from "@/lib/fifa-codes"
import { useLiveFixtures, type LiveFixtureDelta } from "./use-live-fixtures"
import type {
  KnockoutNode,
  MatchFixture,
  MatchStage,
  TeamRef,
  Tournament,
} from "@/types/fixtures"

interface MatchesTabProps {
  data: {
    tournament: Tournament
    teams: TeamRef[]
    matches: MatchFixture[]
    bracket: KnockoutNode[]
  }
}

export function MatchesTab({ data }: MatchesTabProps) {
  const teamMap = useMemo(() => buildTeamMap(data.teams), [data.teams])

  // Live deltas — empty Map until the first poll resolves, refreshes
  // every 30s. Merge by fixture id; base bundle wins for anything
  // the delta doesn't override (date/group/stage/etc.).
  const liveById = useLiveFixtures()
  const matches = useMemo(
    () => mergeLiveDeltas(data.matches, liveById),
    [data.matches, liveById],
  )

  const matchdays = useMemo(() => deriveMatchdayList(matches), [matches])

  // Pick the matchday that contains today, or the first/last one if
  // the tournament hasn't started / has ended.
  const initialMatchday = useMemo(
    () => pickDefaultMatchday(matches, data.tournament),
    [matches, data.tournament],
  )
  const [activeMd, setActiveMd] = useState<number>(initialMatchday)

  // Auto-scroll the slider so the active chip is visible on first
  // render. Subsequent navigation is user-driven.
  const sliderRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = sliderRef.current?.querySelector<HTMLButtonElement>(
      `[data-md="${activeMd}"]`,
    )
    if (el && sliderRef.current) {
      const left = el.offsetLeft - sliderRef.current.clientWidth / 2 + el.clientWidth / 2
      sliderRef.current.scrollTo({ left, behavior: "smooth" })
    }
    // intentional — only run after slider mounts. Following selections
    // shouldn't slam the slider around since the user just clicked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const matchesForMd = useMemo(
    () => matches.filter((m) => m.matchday === activeMd),
    [matches, activeMd],
  )
  const groupedByDate = useMemo(() => groupByDate(matchesForMd), [matchesForMd])

  return (
    <div>
      <div
        ref={sliderRef}
        role="tablist"
        aria-label="Matchday"
        className={cn(
          "flex gap-2 overflow-x-auto -mx-4 px-4 pb-3 scroll-smooth",
          "snap-x snap-mandatory [-ms-overflow-style:none] [scrollbar-width:none]",
          "[&::-webkit-scrollbar]:hidden",
        )}
      >
        {matchdays.map(({ md, label }) => (
          <MatchdayChip
            key={md}
            md={md}
            label={label}
            active={activeMd === md}
            onClick={() => setActiveMd(md)}
          />
        ))}
      </div>

      {groupedByDate.length === 0 ? (
        <div className="py-10 text-center">
          <p className="mono uppercase text-[10px] tracking-[0.14em] text-muted">No matches</p>
        </div>
      ) : (
        <div className="mt-3 space-y-6">
          {groupedByDate.map(({ date, matches }) => (
            <section key={date} aria-labelledby={`date-${date}`}>
              <h3
                id={`date-${date}`}
                className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary mb-2.5"
              >
                {formatDate(date)}
              </h3>
              <div className="space-y-2">
                {matches.map((m) => (
                  <MatchRow key={m.id} match={m} teamMap={teamMap} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

// ---- chip ----

function MatchdayChip({
  md, label, active, onClick,
}: {
  md: number
  label: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      data-md={md}
      onClick={onClick}
      className={cn(
        "shrink-0 snap-center px-3.5 py-2 rounded-md border transition-all",
        "mono uppercase text-[10px] tracking-[0.14em] font-semibold",
        active
          ? "bg-primary text-brand-foreground border-primary tf-shadow-offset-sm"
          : "bg-surface-elevated text-text-secondary border-border-subtle hover:text-text-primary",
      )}
    >
      {label}
    </button>
  )
}

// ---- row ----

function MatchRow({ match, teamMap }: { match: MatchFixture; teamMap: Map<string, TeamRef> }) {
  const home = teamMap.get(match.homeCode.toUpperCase())
  const away = teamMap.get(match.awayCode.toUpperCase())
  const isLive = match.status === "live" || match.status === "ht"
  const isFinal = match.status === "ft"
  const hasShootout =
    match.homeShootoutScore !== null &&
    match.homeShootoutScore !== undefined &&
    match.awayShootoutScore !== null &&
    match.awayShootoutScore !== undefined

  return (
    <div
      className={cn(
        "grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 py-3 rounded-md border",
        "bg-surface-elevated",
        isLive ? "border-primary/60 ring-1 ring-primary/30" : "border-border-subtle",
      )}
    >
      {/* Home */}
      <div className="flex items-center gap-2 min-w-0">
        <Flag fifaCode={match.homeCode} alt={home?.name ?? match.homeCode} width={28} />
        <span className="font-semibold text-sm text-text-primary truncate">
          {home?.name ?? match.homeCode}
        </span>
      </div>

      {/* Centre — score / kickoff / live minute */}
      <div className="flex flex-col items-center px-2 min-w-[64px]">
        {isLive ? (
          <>
            <span className="font-display text-xl tab leading-none text-text-primary">
              {match.homeScore ?? 0}
              <span className="px-1 text-text-quaternary">·</span>
              {match.awayScore ?? 0}
            </span>
            <span className="mono text-[9px] uppercase tracking-[0.14em] text-primary mt-1 flex items-center gap-1">
              <span className="w-1 h-1 rounded-full bg-primary tf-pulse" />
              {match.status === "ht" ? "HT" : `${match.minute ?? 0}'`}
            </span>
          </>
        ) : isFinal ? (
          <>
            <span className="font-display text-xl tab leading-none text-text-primary">
              {match.homeScore}
              <span className="px-1 text-text-quaternary">·</span>
              {match.awayScore}
            </span>
            {hasShootout && (
              <span className="mono text-[9px] uppercase tracking-[0.14em] text-text-quaternary mt-1">
                ({match.homeShootoutScore}–{match.awayShootoutScore} pens)
              </span>
            )}
            {!hasShootout && (
              <span className="mono text-[9px] uppercase tracking-[0.14em] text-text-quaternary mt-1">
                FT
              </span>
            )}
          </>
        ) : (
          <>
            <span className="font-display text-base tab leading-none text-text-primary">
              {formatKickoff(match.kickoffUtc)}
            </span>
            <span className="mono text-[9px] uppercase tracking-[0.14em] text-text-quaternary mt-1">
              {match.group ? `GROUP ${match.group}` : stageLabel(match.stage)}
            </span>
          </>
        )}
      </div>

      {/* Away */}
      <div className="flex items-center gap-2 min-w-0 justify-end">
        <span className="font-semibold text-sm text-text-primary truncate">
          {away?.name ?? match.awayCode}
        </span>
        <Flag fifaCode={match.awayCode} alt={away?.name ?? match.awayCode} width={28} />
      </div>
    </div>
  )
}

// ---- helpers ----

function buildTeamMap(teams: TeamRef[]): Map<string, TeamRef> {
  // Index every team by its FIFA TLA AND its ISO 3166-1 alpha-2
  // counterpart so consumers can resolve either format. Necessary
  // because some data rows (notably older practice_matches inserts)
  // carry 2-letter codes while wc26-practice-reference.ts keys teams
  // by 3-letter FIFA TLA. Without the ISO alias, lookups for "BE"
  // fail and the UI falls back to rendering the raw code.
  const map = new Map<string, TeamRef>()
  for (const t of teams) {
    const upper = t.code.toUpperCase()
    map.set(upper, t)
    const iso = fifaToIso(upper)
    if (iso) map.set(iso.toUpperCase(), t)
  }
  return map
}

// Overlay live deltas onto the base fixture list. Returns a new
// array — preserves base-bundle ordering + every non-live field.
// Falls back to FIFA-TLA pair matching when the fixture id doesn't
// resolve (different data sources occasionally drift on ids).
function mergeLiveDeltas(
  base: MatchFixture[],
  liveById: Map<string, LiveFixtureDelta>,
): MatchFixture[] {
  if (liveById.size === 0) return base
  const byPair = new Map<string, LiveFixtureDelta>()
  for (const d of liveById.values()) {
    byPair.set(`${d.homeTeamCode}|${d.awayTeamCode}`, d)
  }
  return base.map((m) => {
    const delta = liveById.get(m.id) ?? byPair.get(`${m.homeCode}|${m.awayCode}`)
    if (!delta) return m
    return {
      ...m,
      status: delta.status,
      minute: delta.minute ?? undefined,
      homeScore: delta.homeScore,
      awayScore: delta.awayScore,
    }
  })
}

function deriveMatchdayList(
  matches: MatchFixture[],
): { md: number; label: string }[] {
  const byMd = new Map<number, MatchStage>()
  for (const m of matches) {
    if (!byMd.has(m.matchday)) byMd.set(m.matchday, m.stage)
  }
  return Array.from(byMd.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([md, stage]) => ({
      md,
      label: stage === "group" ? `MD ${md}` : stageLabel(stage),
    }))
}

function stageLabel(stage: MatchStage): string {
  switch (stage) {
    case "group": return "GROUP"
    case "r32":   return "R32"
    case "r16":   return "R16"
    case "qf":    return "QF"
    case "sf":    return "SF"
    case "3rd":   return "3RD"
    case "final": return "FINAL"
  }
}

function pickDefaultMatchday(matches: MatchFixture[], tournament: Tournament): number {
  const today = new Date().toISOString().slice(0, 10)
  const last = matches.reduce((acc, m) => Math.max(acc, m.matchday), 1)

  // Pre-WC: the bundle's matches[] is hydrated from practice_matches by
  // /api/tournament, all of which are status="ft". Default to the most
  // recent completed matchday so the slider lands where the user is
  // most likely to look (latest results), with the next-round chip
  // visible to the right.
  if (today < tournament.startDate) {
    return matches.length > 0 ? last : 1
  }

  if (today > tournament.endDate) return last
  const onToday = matches.find((m) => m.date === today)
  if (onToday) return onToday.matchday
  const next = matches
    .filter((m) => m.date > today)
    .sort((a, b) => a.date.localeCompare(b.date))[0]
  return next?.matchday ?? 1
}

function groupByDate(matches: MatchFixture[]): { date: string; matches: MatchFixture[] }[] {
  const byDate = new Map<string, MatchFixture[]>()
  for (const m of matches) {
    if (!byDate.has(m.date)) byDate.set(m.date, [])
    byDate.get(m.date)!.push(m)
  }
  for (const list of byDate.values()) {
    list.sort((a, b) => a.kickoffUtc.localeCompare(b.kickoffUtc))
  }
  return Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, matches]) => ({ date, matches }))
}

function formatDate(iso: string): string {
  return new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).toUpperCase()
}

function formatKickoff(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: false,
  })
}
