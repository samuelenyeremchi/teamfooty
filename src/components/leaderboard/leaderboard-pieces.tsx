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
  entry, poolShareEst,
}: {
  entry: LeaderboardEntry
  /** Estimated pool share for this user. Drives the right-hand
   *  payout block — pass 0 to hide it (e.g. on the Last Round tab,
   *  where per-round payouts don't apply). */
  poolShareEst: number
}) {
  return (
    <section
      className="rounded-lg border p-5 md:p-6"
      style={{
        background: "linear-gradient(135deg, rgba(34,197,94,0.1) 0%, rgba(245,182,66,0.06) 100%)",
        borderColor: "rgba(34,197,94,0.3)",
      }}
    >
      <div className="flex items-center justify-between gap-4">
        {/* Rank circle. The badge alone communicates 'this is you'
            — every viewer is reading their own card, so the
            'Your position' eyebrow that used to sit beside it was
            just chrome. */}
        <div
          className="w-14 h-14 md:w-16 md:h-16 rounded-full flex items-center justify-center flex-shrink-0"
          style={{ background: "rgba(34,197,94,0.15)" }}
        >
          <span className="serif tab text-lg md:text-xl text-primary">#{entry.rank}</span>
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

// Reward Distribution table — Season Zero (WC '26) pays in exclusive
// packs + Elite cards, NOT cash. The earlier dollar-curve version
// implied a USDC payout that doesn't exist this season. Reward tiers
// here are the canonical card ladder; the per-tier slabs mirror the
// SLAB shape in payout-curve.ts so the curve is consistent with the
// cash split that S26/27 will switch to.
//
// `placesPaid` is the only input — pool size + dollar curve aren't
// referenced because the reward is fixed per tier, not proportional.

interface CardRewardTier {
  /** 1-indexed inclusive bounds on rank. */
  from: number
  to: number
  /** Headline reward label rendered on the right column. */
  reward: string
  /** Optional one-line elaboration shown under the row label. */
  sub?: string
}

// Tier 1 = "Trophy" winner. Tier 7 catches the long tail past 1000 so
// even tail ranks see SOMETHING (a starter pack), keeping competitive
// motivation alive for users who finish mid-pack. Numbers chosen to
// be aspirational without diluting the top-tier scarcity.
const REWARD_LADDER: CardRewardTier[] = [
  { from: 1,    to: 1,    reward: "1-of-1 Limited Elite", sub: "Trophy pack + signed card art" },
  { from: 2,    to: 3,    reward: "3 Elite cards",        sub: "+ Exclusive WC pack" },
  { from: 4,    to: 10,   reward: "1 Elite card",          sub: "+ 2 Exclusive packs" },
  { from: 11,   to: 50,   reward: "3 Exclusive packs" },
  { from: 51,   to: 500,  reward: "1 Exclusive pack" },
  { from: 501,  to: 1000, reward: "1 Standard pack" },
]

export function PrizeDistribution({
  placesPaid,
}: {
  placesPaid: number
}) {
  if (placesPaid <= 0) return null

  // Truncate the ladder to whatever range placesPaid actually pays.
  const tiers = REWARD_LADDER
    .filter((t) => t.from <= placesPaid)
    .map((t) => ({ ...t, to: Math.min(t.to, placesPaid) }))
  if (tiers.length === 0) return null

  return (
    <section className="tf-card overflow-hidden">
      <header className="px-4 py-3 border-b border-border-subtle flex items-baseline justify-between gap-3">
        <div>
          <div className="eyebrow text-[10px] tracking-[0.14em]">Reward Distribution</div>
          <div className="font-display text-base mt-0.5">Season Zero · Cards + Packs</div>
        </div>
        <div className="text-right">
          <div className="mono text-[10px] uppercase tracking-[0.12em] text-text-quaternary">Paid places</div>
          <div className="serif tab text-base text-text-primary mt-0.5">{placesPaid.toLocaleString()}</div>
        </div>
      </header>
      <div className="divide-y divide-border-subtle">
        {tiers.map((t) => {
          const rangeLabel = t.from === t.to
            ? `#${t.from}`
            : `#${t.from}–${t.to.toLocaleString()}`
          const places = t.to - t.from + 1
          return (
            <div key={`${t.from}-${t.to}`} className="flex items-start justify-between gap-3 px-4 py-2.5">
              <div className="flex flex-col min-w-0">
                <div className="flex items-baseline gap-2">
                  <span
                    className={cn(
                      "serif tab text-sm shrink-0",
                      t.from === 1 ? "text-[var(--rank-worldclass)]"
                        : t.from === 2 ? "text-[var(--rank-squad)]"
                        : t.from === 3 ? "text-[#c68456]"
                        : "text-text-secondary",
                    )}
                  >
                    {rangeLabel}
                  </span>
                  {places > 1 && (
                    <span className="mono text-[10px] uppercase tracking-[0.12em] text-text-quaternary">
                      {places} places · each
                    </span>
                  )}
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm text-text-primary font-semibold leading-tight">{t.reward}</div>
                {t.sub && (
                  <div className="mono text-[10px] uppercase tracking-[0.10em] text-text-quaternary mt-0.5">{t.sub}</div>
                )}
              </div>
            </div>
          )
        })}
      </div>
      <footer className="px-4 py-2.5 border-t border-border-subtle">
        <p className="mono text-[10px] uppercase tracking-[0.12em] text-text-quaternary">
          Season Zero · cash payouts begin S26/27
        </p>
      </footer>
    </section>
  )
}
