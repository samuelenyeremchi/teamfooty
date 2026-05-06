"use client"

// Presentational pieces for the leaderboard surface.
//
//   RoundTabButton     — one cell of the per-round tab strip. Active
//                        state pegged to the live tab + lock-state hint
//                        chip ("LOCKED" / countdown / round number).
//
//   YourPosition       — gradient hero card surfacing the current
//                        user's rank, points, and estimated payout.
//                        Pool share comes pre-computed from the parent
//                        (via estimateUserShare).
//
//   RankingsList       — desktop table + mobile list rendering the
//                        leaderboard rows. Both views call
//                        estimateUserShare per row so payouts update
//                        live as the pool accrues, without a server
//                        round-trip.
//
//   PreTournamentState — empty state shown before kickoff. CTA
//                        depends on whether the user has claimed their
//                        starter pack: "Claim your pack" → /profile,
//                        else "Customize your picks" → /team.
//
// All four are prop-driven; no shared hooks. They live next to the
// orchestrator so the leaderboard.tsx file can stay focused on data
// fetching, comp/round selection, and layout.

import Link from "next/link"
import { Trophy } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { WORLD_CUP_START, getCountdown } from "@/lib/utils"
import { estimateUserShare } from "@/lib/payout-curve"

export interface LeaderboardEntry {
  rank: number
  userId: string
  displayName: string
  points: number
}

export function RoundTabButton({
  label, hint, active, onClick,
}: {
  label: string
  hint: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "px-4 py-2.5 text-[14px] font-medium transition-colors whitespace-nowrap -mb-px border-b-2",
        active
          ? "text-text-primary border-primary"
          : "text-muted border-transparent hover:text-text-primary",
      )}
    >
      {label}
      {hint && (
        <span className={cn(
          "mono tab text-[10px] ml-1.5 uppercase",
          active ? "text-primary" : "text-muted",
        )}>
          {hint}
        </span>
      )}
    </button>
  )
}

export function YourPosition({
  entry, totalUsers, poolShareEst,
}: {
  entry: LeaderboardEntry
  totalUsers: number
  poolShareEst: number
}) {
  return (
    <section
      className="rounded-lg border p-5 md:p-6"
      style={{
        background: "linear-gradient(135deg, rgba(77,124,255,0.10) 0%, rgba(245,182,66,0.06) 100%)",
        borderColor: "rgba(77,124,255,0.30)",
      }}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div
            className="w-14 h-14 md:w-16 md:h-16 rounded-full flex items-center justify-center flex-shrink-0"
            style={{ background: "rgba(77,124,255,0.15)" }}
          >
            <span className="serif tab text-lg md:text-xl text-primary">#{entry.rank}</span>
          </div>
          <div className="min-w-0">
            <div className="eyebrow" style={{ color: "var(--brand)" }}>Your position</div>
            <div className="text-[14px] text-muted mt-1 mono">
              {totalUsers > 0 && `Top ${Math.round((entry.rank / Math.max(1, totalUsers)) * 100)}%`}
              {totalUsers > 0 && " · "}
              {totalUsers.toLocaleString()} active
            </div>
          </div>
        </div>
        <div className="flex items-center gap-4 flex-shrink-0">
          <div className="text-right">
            <div className="eyebrow text-[9px]">Points</div>
            <div className="serif tab text-2xl md:text-[32px] leading-none mt-1 text-text-primary">
              {entry.points.toLocaleString()}
            </div>
          </div>
          {poolShareEst > 0 && (
            <div className="text-right border-l border-border-subtle pl-4">
              <div className="eyebrow text-[9px]">Est. payout</div>
              <div className="serif tab text-xl md:text-2xl leading-none mt-1 text-primary">
                ${poolShareEst.toFixed(2)}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

export function RankingsList({
  entries, currentUserId, stagePool, placesPaid,
}: {
  entries: LeaderboardEntry[]
  currentUserId: string | null
  stagePool: number
  placesPaid: number
}) {
  return (
    <>
      {/* Desktop table */}
      <section className="hidden md:block tf-card overflow-hidden">
        <div
          className="grid gap-3 px-5 py-2.5 bg-surface-elevated border-b border-border-subtle"
          style={{ gridTemplateColumns: "40px 1fr 110px 120px" }}
        >
          {["#", "Player", "Points", "Est. payout"].map((h, i) => (
            <div
              key={i}
              className={cn("eyebrow text-[9px]", i > 1 && "text-right")}
            >
              {h}
            </div>
          ))}
        </div>
        {entries.map((entry) => {
          const isYou = entry.userId === currentUserId
          const rankColor = entry.rank === 1 ? "var(--rank-worldclass)"
            : entry.rank === 2 ? "var(--rank-squad)"
            : entry.rank === 3 ? "#c68456"
            : "var(--text-muted)"
          const share = stagePool > 0 ? estimateUserShare(stagePool, entry.rank, placesPaid) : 0
          return (
            <div
              key={entry.userId}
              className={cn(
                "grid gap-3 px-5 py-3 items-center border-b border-border-subtle last:border-0 transition-colors",
                isYou && "bg-primary/5",
              )}
              style={{ gridTemplateColumns: "40px 1fr 110px 120px" }}
            >
              <span
                className="serif tab text-[18px] leading-none"
                style={{ color: rankColor }}
              >
                {entry.rank}
              </span>
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={cn(
                    "w-8 h-8 rounded-full flex items-center justify-center text-xs font-semibold flex-shrink-0",
                    isYou ? "bg-primary text-brand-foreground" : "bg-surface-elevated text-muted",
                  )}
                >
                  {entry.displayName.substring(0, 2).toUpperCase()}
                </div>
                <span className={cn(
                  "truncate text-sm font-medium",
                  isYou ? "text-primary" : "text-text-primary",
                )}>
                  {entry.displayName}
                  {isYou && <span className="mono text-[10px] ml-2 text-primary">YOU</span>}
                </span>
              </div>
              <span className="mono tab text-[14px] text-text-secondary text-right">
                {entry.points.toLocaleString()}
              </span>
              <span className={cn(
                "serif tab text-[14px] text-right",
                share > 0 ? "text-primary" : "text-muted/50",
              )}>
                {share > 0 ? `$${share.toFixed(2)}` : "—"}
              </span>
            </div>
          )
        })}
      </section>

      {/* Mobile list */}
      <section className="md:hidden -mx-5 border-y border-border-subtle divide-y divide-border-subtle bg-surface-base">
        {entries.map((entry) => {
          const isYou = entry.userId === currentUserId
          const rankColor = entry.rank === 1 ? "var(--rank-worldclass)"
            : entry.rank === 2 ? "var(--rank-squad)"
            : entry.rank === 3 ? "#c68456"
            : "var(--text-muted)"
          const share = stagePool > 0 ? estimateUserShare(stagePool, entry.rank, placesPaid) : 0
          return (
            <div
              key={entry.userId}
              className={cn(
                "flex items-center gap-3 px-4 py-2.5",
                isYou && "bg-primary/5",
              )}
            >
              <span
                className="serif tab text-[18px] leading-none w-7 text-center flex-shrink-0"
                style={{ color: rankColor }}
              >
                {entry.rank}
              </span>
              <div
                className={cn(
                  "w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-semibold flex-shrink-0",
                  isYou ? "bg-primary text-brand-foreground" : "bg-surface-elevated text-muted",
                )}
              >
                {entry.displayName.substring(0, 2).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className={cn(
                  "truncate text-[14px] font-medium",
                  isYou ? "text-primary" : "text-text-primary",
                )}>
                  {entry.displayName}
                </div>
                <div className="mono text-[10px] text-muted tracking-[0.06em] mt-0.5">
                  {entry.points.toLocaleString()} pts
                  {share > 0 && (
                    <>
                      <span className="mx-1.5">·</span>
                      <span className="text-primary">${share.toFixed(2)}</span>
                    </>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </section>
    </>
  )
}

export function PreTournamentState({ hasClaimed }: { hasClaimed: boolean }) {
  const { days, hours } = getCountdown(WORLD_CUP_START)

  return (
    <div>
      <EmptyState
        icon={<Trophy />}
        title="Leaderboard opens at kickoff"
        description={
          days > 0
            ? `${days} day${days === 1 ? "" : "s"} to go. Submit your picks before MD1 to compete.`
            : `${hours} hour${hours === 1 ? "" : "s"} to kickoff. Submit your picks now.`
        }
        action={
          hasClaimed ? (
            <Link href="/team">
              <Button variant="outline" size="sm">Customize your picks</Button>
            </Link>
          ) : (
            <Link href="/profile">
              <Button size="sm">Claim your pack</Button>
            </Link>
          )
        }
      />
      <div className="mt-8 max-w-md mx-auto grid grid-cols-3 gap-3">
        {[2, 1, 3].map((rank, i) => {
          const medal = rank === 1 ? "var(--rank-worldclass)"
            : rank === 2 ? "var(--rank-squad)"
            : "#c68456"
          const heights = ["h-20", "h-28", "h-16"]
          return (
            <div key={rank} className="flex flex-col items-center gap-2">
              <div className="w-9 h-9 rounded-full bg-surface-elevated border border-border-subtle flex items-center justify-center">
                <span className="serif tab text-base" style={{ color: medal }}>{rank}</span>
              </div>
              <div
                className={cn(
                  "w-full rounded-t-md bg-gradient-to-b from-surface-elevated to-surface-raised border border-b-0 border-border-subtle",
                  heights[i],
                )}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
