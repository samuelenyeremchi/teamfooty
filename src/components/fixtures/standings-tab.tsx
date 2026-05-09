"use client"

// Standings tab — stage toggle + group tables / knockout bracket.
//
// Group Stage: one mini-table per group, top-2 rows tagged "Q" for the
// knockout slot they earned. Columns: Pos / Team / P W D L GD PTS —
// mono-tab digits, hard scoreboard chrome, no glass.
//
// Knockouts: delegated to KnockoutBracket (vertical ladder).

import { useMemo, useState } from "react"
import { cn } from "@/lib/utils"
import { flagFromFifa } from "@/lib/fifa-codes"
import type {
  GroupStanding,
  Group,
  KnockoutNode,
  MatchFixture,
  TeamRef,
  Tournament,
} from "@/types/fixtures"
import { KnockoutBracket } from "./knockout-bracket"

type Stage = "group" | "knockout"

interface StandingsTabProps {
  data: {
    tournament: Tournament
    teams: TeamRef[]
    groups: Group[]
    matches: MatchFixture[]
    bracket: KnockoutNode[]
    standings: GroupStanding[]
  }
}

export function StandingsTab({ data }: StandingsTabProps) {
  const [stage, setStage] = useState<Stage>("group")
  const standingsByGroup = useMemo(() => groupStandings(data.standings), [data.standings])
  const teamMap = useMemo(() => new Map(data.teams.map((t) => [t.code, t])), [data.teams])

  return (
    <div>
      {/* Stage toggle — group vs knockout. Two-button segmented control. */}
      <div className="inline-flex rounded-md border border-border-subtle p-0.5 mb-5 bg-surface-elevated">
        <StageToggle label="Group Stage" active={stage === "group"}    onClick={() => setStage("group")} />
        <StageToggle label="Knockouts"   active={stage === "knockout"} onClick={() => setStage("knockout")} />
      </div>

      {stage === "group" ? (
        <div className="space-y-5">
          {data.groups.map((g) => (
            <GroupTable
              key={g.id}
              groupId={g.id}
              rows={standingsByGroup.get(g.id) ?? []}
              teamMap={teamMap}
            />
          ))}
        </div>
      ) : (
        <KnockoutBracket data={data} />
      )}
    </div>
  )
}

// ---- toggle ----

function StageToggle({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "px-3.5 py-1.5 rounded mono uppercase text-[10px] tracking-[0.14em] font-semibold transition-colors",
        active ? "bg-primary text-brand-foreground" : "text-text-secondary hover:text-text-primary",
      )}
    >
      {label}
    </button>
  )
}

// ---- table ----

function GroupTable({
  groupId, rows, teamMap,
}: {
  groupId: string
  rows: GroupStanding[]
  teamMap: Map<string, TeamRef>
}) {
  return (
    <section aria-labelledby={`group-${groupId}`}>
      <header className="flex items-baseline justify-between mb-2">
        <h3
          id={`group-${groupId}`}
          className="font-display uppercase tracking-tight text-base leading-none"
        >
          Group {groupId}
        </h3>
        <span className="mono uppercase text-[9px] tracking-[0.18em] text-text-quaternary">
          Top 2 → Knockouts
        </span>
      </header>

      <div className="rounded-md border border-border-subtle bg-surface-elevated overflow-hidden">
        <div
          className={cn(
            "grid grid-cols-[18px_minmax(0,1fr)_18px_18px_18px_18px_28px_30px]",
            "items-center gap-x-2 px-3 py-2 mono uppercase text-[8.5px] tracking-[0.14em] text-text-quaternary",
            "border-b border-border-subtle/60 bg-surface-base/40",
          )}
        >
          <span>#</span>
          <span>Team</span>
          <span className="text-right">P</span>
          <span className="text-right">W</span>
          <span className="text-right">D</span>
          <span className="text-right">L</span>
          <span className="text-right">GD</span>
          <span className="text-right">PTS</span>
        </div>
        {rows.map((r, i) => {
          const qualifies = i < 2
          const team = teamMap.get(r.teamCode)
          return (
            <div
              key={r.teamCode}
              className={cn(
                "grid grid-cols-[18px_minmax(0,1fr)_18px_18px_18px_18px_28px_30px]",
                "items-center gap-x-2 px-3 py-2.5 border-b border-border-subtle/40 last:border-b-0",
                qualifies && "bg-primary/5",
              )}
            >
              <span
                className={cn(
                  "mono tab text-[11px] font-semibold",
                  qualifies ? "text-primary" : "text-text-quaternary",
                )}
              >
                {i + 1}
              </span>
              <span className="flex items-center gap-2 min-w-0">
                <span className="text-base leading-none shrink-0" aria-hidden>{flagFromFifa(r.teamCode)}</span>
                <span className="truncate text-sm">
                  <span className="font-semibold text-text-primary">{team?.name ?? r.teamCode}</span>
                </span>
              </span>
              <span className="mono tab text-right text-[11px] text-text-secondary">{r.played}</span>
              <span className="mono tab text-right text-[11px] text-text-secondary">{r.won}</span>
              <span className="mono tab text-right text-[11px] text-text-secondary">{r.drawn}</span>
              <span className="mono tab text-right text-[11px] text-text-secondary">{r.lost}</span>
              <span
                className={cn(
                  "mono tab text-right text-[11px]",
                  r.goalDiff > 0 ? "text-text-primary" : r.goalDiff < 0 ? "text-text-quaternary" : "text-text-secondary",
                )}
              >
                {r.goalDiff > 0 ? `+${r.goalDiff}` : r.goalDiff}
              </span>
              <span className="mono tab text-right text-[12px] font-semibold text-text-primary">
                {r.points}
              </span>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function groupStandings(rows: GroupStanding[]): Map<string, GroupStanding[]> {
  const out = new Map<string, GroupStanding[]>()
  for (const r of rows) {
    if (!out.has(r.group)) out.set(r.group, [])
    out.get(r.group)!.push(r)
  }
  return out
}
