"use client"

// Knockout bracket — vertical TeamFooty ladder.
//
// SofaScore inspires the tree concept; we ship a denser, mobile-first
// version: rounds stacked top-down, each round a 2-col grid (left
// half / right half of the draw) until SF where the bracket converges.
// Final + 3rd place sit at the bottom with the trophy mark.
//
// No SVG connector lines — the 2-col left/right convention is enough
// to read the tree, and on mobile lines clutter more than they clarify.

import { cn } from "@/lib/utils"
import { flagFromFifa } from "@/lib/fifa-codes"
import type {
  KnockoutNode,
  MatchFixture,
  MatchStage,
  TeamRef,
  Tournament,
} from "@/types/fixtures"

interface KnockoutBracketProps {
  data: {
    tournament: Tournament
    teams: TeamRef[]
    matches: MatchFixture[]
    bracket: KnockoutNode[]
  }
}

const KO_ROUNDS: { stage: MatchStage; label: string; cols: 2 | 1 }[] = [
  { stage: "r32",   label: "Round of 32",  cols: 2 },
  { stage: "r16",   label: "Round of 16",  cols: 2 },
  { stage: "qf",    label: "Quarter-finals", cols: 2 },
  { stage: "sf",    label: "Semi-finals",   cols: 2 },
  { stage: "3rd",   label: "Third place",   cols: 1 },
  { stage: "final", label: "Final",         cols: 1 },
]

export function KnockoutBracket({ data }: KnockoutBracketProps) {
  const matchById = new Map(data.matches.map((m) => [m.id, m]))
  const teamMap = new Map(data.teams.map((t) => [t.code, t]))

  // Filter rounds to ones that exist in the data — keeps the layout
  // honest for tournaments without a 3rd-place playoff or with R32.
  const rounds = KO_ROUNDS.filter((r) =>
    data.matches.some((m) => m.stage === r.stage),
  )

  if (rounds.length === 0) {
    return (
      <div className="py-12 text-center">
        <div className="eyebrow eyebrow-acid mb-1.5">Bracket locked</div>
        <p className="text-sm text-muted">Knockout matches unlock after the group stage.</p>
      </div>
    )
  }

  return (
    <div className="space-y-7">
      {rounds.map((round) => {
        const cells = data.matches
          .filter((m) => m.stage === round.stage)
          .sort((a, b) => a.kickoffUtc.localeCompare(b.kickoffUtc))
          .map((m) => matchById.get(m.id)!)
        const isFinal = round.stage === "final"
        return (
          <section key={round.stage} aria-labelledby={`ko-${round.stage}`}>
            <header className="flex items-baseline justify-between mb-2.5">
              <h3
                id={`ko-${round.stage}`}
                className="font-display uppercase tracking-tight text-base leading-none"
              >
                {round.label}
              </h3>
              <span className="mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary">
                {cells.length} {cells.length === 1 ? "match" : "matches"}
              </span>
            </header>
            <div
              className={cn(
                "grid gap-2.5",
                round.cols === 2 ? "grid-cols-2" : "grid-cols-1 max-w-[260px] mx-auto",
                isFinal && "relative",
              )}
            >
              {isFinal && <TrophyMark />}
              {cells.map((m) => (
                <BracketCell key={m.id} match={m} teamMap={teamMap} highlight={isFinal} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

// ---- cell ----

function BracketCell({
  match, teamMap, highlight,
}: {
  match: MatchFixture
  teamMap: Map<string, TeamRef>
  highlight?: boolean
}) {
  const home = teamMap.get(match.homeCode)
  const away = teamMap.get(match.awayCode)
  const isFt = match.status === "ft"
  const hasShootout =
    match.homeShootoutScore !== null &&
    match.homeShootoutScore !== undefined &&
    match.awayShootoutScore !== null &&
    match.awayShootoutScore !== undefined

  const homeWon =
    isFt &&
    match.homeScore !== null &&
    match.awayScore !== null &&
    (match.homeScore > match.awayScore ||
      (hasShootout && (match.homeShootoutScore ?? 0) > (match.awayShootoutScore ?? 0)))
  const awayWon =
    isFt &&
    match.homeScore !== null &&
    match.awayScore !== null &&
    (match.awayScore > match.homeScore ||
      (hasShootout && (match.awayShootoutScore ?? 0) > (match.homeShootoutScore ?? 0)))

  return (
    <div
      className={cn(
        "rounded-md border bg-surface-elevated px-2.5 py-2 text-[12px]",
        highlight ? "border-primary/60 tf-shadow-offset-sm" : "border-border-subtle",
      )}
    >
      <BracketRow
        code={match.homeCode}
        name={home?.name}
        score={match.homeScore}
        pens={hasShootout ? match.homeShootoutScore : null}
        won={homeWon}
      />
      <BracketRow
        code={match.awayCode}
        name={away?.name}
        score={match.awayScore}
        pens={hasShootout ? match.awayShootoutScore : null}
        won={awayWon}
      />
      {!isFt && (
        <div className="mono uppercase text-[8.5px] tracking-[0.14em] text-text-quaternary mt-1.5 pt-1.5 border-t border-border-subtle/40">
          {formatKickoff(match.kickoffUtc, match.date)}
        </div>
      )}
    </div>
  )
}

function BracketRow({
  code, name, score, pens, won,
}: {
  code: string
  name?: string
  score: number | null
  pens: number | null | undefined
  won: boolean
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-1.5 py-0.5",
        won ? "text-text-primary font-semibold" : "text-text-secondary",
      )}
    >
      <span className="text-sm leading-none shrink-0" aria-hidden>{flagFromFifa(code)}</span>
      <span className="mono uppercase tracking-[0.08em] text-[10px] w-9 shrink-0">{code}</span>
      <span className="truncate flex-1 text-[11px]">{name ?? code}</span>
      <span className="mono tab tabular-nums text-[12px] shrink-0">
        {score ?? "—"}
        {pens !== null && pens !== undefined && (
          <span className="ml-1 text-[9.5px] text-text-quaternary">({pens})</span>
        )}
      </span>
    </div>
  )
}

// ---- trophy ----

function TrophyMark() {
  return (
    <div className="absolute -top-12 left-1/2 -translate-x-1/2 text-3xl" aria-hidden>
      🏆
    </div>
  )
}

// ---- helpers ----

function formatKickoff(iso: string, date: string): string {
  const t = new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: false,
  })
  const d = new Date(date + "T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).toUpperCase()
  return `${d} · ${t}`
}
