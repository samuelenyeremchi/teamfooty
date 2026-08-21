"use client"

// One gameweek's fixtures, grouped by day.
//
// The old Matches tab was built around a World Cup: a matchday strip
// numbered 1 to 8, group letters, three-letter FIFA codes, a knockout
// bracket. None of that survives a five-league club season.
//
// What replaces it is flatter and, if anything, easier to read. A
// gameweek is a set of fixtures across five leagues on three or four
// days, so the useful grouping is the day, with the league as a chip
// on each row.
//
// ── The thing worth explaining on screen ──
//
// A gameweek is NOT a matchday. Gameweek 7 might be La Liga's MD9 and
// the Bundesliga's MD8, and there are weekends in the season that are
// no gameweek at all — the weeks where the five leagues don't line up
// get skipped rather than scored lopsided. That is deliberate and it
// looks like a bug unless the page says so, which is what the header
// line and the per-row matchday chip are for.

import { useEffect, useState } from "react"
import type { SeasonFixture, GameweekSummary } from "@/types/fixtures"
import { getLeague } from "@/data/leagues"
import { cn } from "@/lib/utils"

/**
 * The current time, re-read once a minute.
 *
 * Reading `Date.now()` during render is both a lint error and a real
 * bug: whether a gameweek is locked would then only change when
 * something else happened to re-render the component, so a page left
 * open through a lock would keep showing "Picks lock in…" indefinitely.
 */
function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}

interface GameweekTabProps {
  fixtures: SeasonFixture[]
  summary: GameweekSummary | null
}

/** Fixtures bucketed by their local calendar day, in kickoff order. */
function byDay(fixtures: SeasonFixture[]): Array<[string, SeasonFixture[]]> {
  const buckets = new Map<string, SeasonFixture[]>()
  for (const f of [...fixtures].sort((a, b) => a.kickoffUtc.localeCompare(b.kickoffUtc))) {
    const day = new Date(f.kickoffUtc).toLocaleDateString(undefined, {
      weekday: "long",
      day: "numeric",
      month: "short",
    })
    const list = buckets.get(day)
    if (list) list.push(f)
    else buckets.set(day, [f])
  }
  return [...buckets.entries()]
}

function kickoffTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
}

export function GameweekTab({ fixtures, summary }: GameweekTabProps) {
  if (fixtures.length === 0) {
    return (
      <div className="px-4 py-10 text-center">
        <div className="eyebrow eyebrow-acid mb-2">No fixtures</div>
        <p className="text-sm text-muted">
          This gameweek hasn&apos;t been seeded yet.
        </p>
      </div>
    )
  }

  const days = byDay(fixtures)

  return (
    <div className="px-4 pt-2">
      {summary && <MatchdayLine summary={summary} />}

      {days.map(([day, dayFixtures]) => (
        <section key={day} className="mb-6">
          <h3 className="eyebrow mb-2">{day}</h3>
          <ul className="flex flex-col gap-1.5">
            {dayFixtures.map((f) => (
              <FixtureRow key={f.id} fixture={f} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

/** Which matchday each league is contributing. This is the equalization
 *  made visible — without it, a gameweek where the Bundesliga is two
 *  matchdays behind the Premier League reads as a data error. */
function MatchdayLine({ summary }: { summary: GameweekSummary }) {
  const now = useNow()
  if (Object.keys(summary.leagueMatchdays).length === 0) return null

  const locked = Date.parse(summary.lockAt) <= now

  return (
    <div className="mb-4 text-[11px] text-muted flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className={cn("font-bold", locked ? "text-muted" : "text-rank-worldclass")}>
        {locked ? "Picks locked" : `Picks lock ${new Date(summary.lockAt).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" })}`}
      </span>
      <span className="opacity-60 flex flex-wrap gap-x-2 gap-y-0.5">
        {Object.entries(summary.leagueMatchdays)
          .map(([id, md]) => ({
            short: getLeague(Number(id))?.shortName ?? id,
            md,
          }))
          .sort((a, b) => a.short.localeCompare(b.short))
          .map(({ short, md }) => (
            <span key={short} className="whitespace-nowrap">
              {short} MD{md}
            </span>
          ))}
      </span>
    </div>
  )
}

function FixtureRow({ fixture: f }: { fixture: SeasonFixture }) {
  const played = f.status === "ft"
  const live = f.status === "live" || f.status === "ht"
  const off = f.status === "postponed" || f.status === "cancelled"

  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-md bg-surface-elevated px-3 py-2.5 text-sm",
        off && "opacity-50",
      )}
    >
      <span className="w-14 shrink-0 text-[10px] font-bold uppercase tracking-wide text-muted">
        {f.leagueName}
      </span>

      <span className="flex-1 min-w-0 flex items-center justify-between gap-2">
        <span className="truncate text-right flex-1">{f.home.name}</span>
        <Score fixture={f} />
        <span className="truncate flex-1">{f.away.name}</span>
      </span>

      <span className="w-16 shrink-0 text-right text-[11px] tabular-nums">
        {live ? (
          <span className="text-rank-worldclass font-bold">
            {f.minute ? `${f.minute}'` : f.status === "ht" ? "HT" : "LIVE"}
          </span>
        ) : off ? (
          <span className="uppercase">{f.status === "postponed" ? "P–P" : "Off"}</span>
        ) : played ? (
          <span className="text-muted">FT</span>
        ) : (
          <span className="text-muted">{kickoffTime(f.kickoffUtc)}</span>
        )}
      </span>
    </li>
  )
}

function Score({ fixture: f }: { fixture: SeasonFixture }) {
  // A fixture with no goals recorded hasn't been played, whatever its
  // status says — showing "0–0" for an unplayed match is the kind of
  // thing people screenshot.
  if (f.homeGoals === null || f.awayGoals === null) {
    return <span className="px-2 text-muted text-xs">v</span>
  }
  return (
    <span className="px-2 font-bold tabular-nums">
      {f.homeGoals}–{f.awayGoals}
    </span>
  )
}
