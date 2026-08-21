"use client"

// /fixtures — the season's gameweeks.
//
// This page used to be a World Cup hub: a tournament header with a
// phase chip, a matchday strip numbered 1 to 8, group standings and a
// knockout bracket. All of it has gone, along with the practice
// tournament that was the only thing ever feeding it.
//
// A five-league club season is a different shape. There is no bracket
// and nothing to stand in a group, so what's left is the gameweek
// picker and the fixtures inside the selected one.
//
// ── Why the gameweek numbers have gaps in the calendar ──
//
// A gameweek is a week in which all five leagues play a league
// matchday. Weeks where they don't line up — an FA Cup weekend, the
// Bundesliga's winter break, a midweek round only England has — are
// skipped rather than scored lopsided, so a 38-matchday season yields
// roughly 20-25 gameweeks. See src/lib/gameweeks.ts.
//
// The gameweek numbers themselves stay contiguous (GW1, GW2, GW3…);
// it's the dates between them that jump. The strip shows each
// gameweek's date so a two-week gap reads as the schedule rather than
// as missing data.

import { useMemo, useState } from "react"
import { useFixtures } from "./use-fixtures"
import { GameweekTab } from "./gameweek-tab"
import { NewsTab } from "./news-tab"
import { cn } from "@/lib/utils"

type Tab = "fixtures" | "news"

export function FixturesPage() {
  const { data, loading, error, gameweek, setGameweek } = useFixtures()
  const [tab, setTab] = useState<Tab>("fixtures")

  const summary = useMemo(
    () => data?.gameweeks.find((g) => g.number === gameweek) ?? null,
    [data, gameweek],
  )

  if (error && !data) {
    return (
      <div className="px-4 py-8 text-center">
        <div className="eyebrow eyebrow-acid mb-2">Fixtures unavailable</div>
        <p className="text-sm text-muted">{error.message}</p>
      </div>
    )
  }

  if (loading && !data) {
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

  // No calendar at all means the season hasn't been seeded. Saying so
  // beats an empty list that looks like every match was cancelled.
  const noSeason = !data || data.gameweeks.length === 0

  return (
    <div className="pb-24 md:pb-8">
      <header className="sticky top-0 z-20 bg-surface/95 backdrop-blur border-b border-hairline px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <div>
            <div className="eyebrow eyebrow-acid">Top 5 leagues · UCL</div>
            <h1 className="text-xl font-bold">{data?.seasonLabel ?? "Season"}</h1>
          </div>
          {gameweek !== null && (
            <span className="text-sm font-bold tabular-nums">GW{gameweek}</span>
          )}
        </div>

        <nav className="mt-3 flex gap-1" aria-label="Fixtures sections">
          {(["fixtures", "news"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn(
                "px-3 py-1.5 rounded-md text-xs font-bold uppercase tracking-wide transition",
                tab === t
                  ? "bg-surface-elevated text-foreground"
                  : "text-muted hover:text-foreground",
              )}
            >
              {t}
            </button>
          ))}
        </nav>
      </header>

      {tab === "news" ? (
        <NewsTab />
      ) : noSeason ? (
        <div className="px-4 py-10 text-center">
          <div className="eyebrow eyebrow-acid mb-2">No season yet</div>
          <p className="text-sm text-muted max-w-sm mx-auto">
            The gameweek calendar hasn&apos;t been built. Once the season&apos;s fixtures are in,
            this is where they&apos;ll be.
          </p>
        </div>
      ) : (
        <>
          <GameweekStrip
            gameweeks={data!.gameweeks}
            selected={gameweek}
            current={data!.currentGameweek}
            onSelect={setGameweek}
          />
          <GameweekTab fixtures={data!.fixtures} summary={summary} />
        </>
      )}
    </div>
  )
}

/** Horizontal gameweek picker. Each chip carries its date, because the
 *  gaps between gameweeks are the visible half of equalization and a
 *  bare number strip would hide them. */
function GameweekStrip({
  gameweeks,
  selected,
  current,
  onSelect,
}: {
  gameweeks: { number: number; firstKickoffUtc: string }[]
  selected: number | null
  current: number | null
  onSelect: (gw: number) => void
}) {
  return (
    <div className="overflow-x-auto border-b border-hairline">
      <div className="flex gap-1 px-4 py-2 min-w-max">
        {gameweeks.map((gw) => {
          const isSelected = gw.number === selected
          return (
            <button
              key={gw.number}
              onClick={() => onSelect(gw.number)}
              aria-current={isSelected ? "true" : undefined}
              className={cn(
                "flex flex-col items-center px-3 py-1.5 rounded-md text-xs transition shrink-0",
                isSelected
                  ? "bg-surface-elevated text-foreground"
                  : "text-muted hover:text-foreground",
              )}
            >
              <span className={cn("font-bold", gw.number === current && !isSelected && "text-rank-worldclass")}>
                GW{gw.number}
              </span>
              <span className="text-[10px] opacity-70">
                {new Date(gw.firstKickoffUtc).toLocaleDateString(undefined, {
                  day: "numeric",
                  month: "short",
                })}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
