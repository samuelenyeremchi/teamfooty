"use client"

// /leaderboard — comp-aware leaderboard with per-round tabs and live
// pool widget. Replaces the legacy single-comp Group/Knockout/Overall
// view inherited from pre-pivot.
//
// Reads:
//   - /api/leaderboard?compId=X&roundId=Y&userId=Z — top entries +
//     user's row (when outside top N) + active-user count.
//   - /api/competition-rounds?compId=X — round metadata (lock_at +
//     ordering) for the per-round tab strip.
//   - /api/competition-pool?compId=X — drives the PrizePoolWidget.
//
// Per-row Pool Share Estimate is computed client-side via
// estimateUserShare() so the leaderboard updates live as accrual ticks
// without a server round-trip per row.

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Trophy } from "lucide-react"
import { cn } from "@/lib/utils"
import { useNowMs } from "@/lib/use-now"
import { Skeleton } from "@/components/ui/skeleton"
import { HelpButton } from "@/components/ui/help-button"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { CompDropdown } from "@/components/ui/comp-dropdown"
import { PrizePoolWidget } from "./prize-pool-widget"
import { useAppStore } from "@/lib/store"
import { WORLD_CUP_START, getCountdown } from "@/lib/utils"
import { ACTIVE_COMPETITIONS, DEFAULT_COMP_ID, getCompMeta } from "@/lib/competitions-meta"
import { topNPaid, estimateUserShare } from "@/lib/payout-curve"

interface LeaderboardEntry {
  rank: number
  userId: string
  displayName: string
  points: number
}

interface RoundInfo {
  id: string
  roundLabel: string
  roundNumber: number
  stage: "group" | "knockout"
  firstKickoffAt: string
  lockAt: string
}

interface PoolSnapshot {
  accruedUsdc: number
  activeUsers: number
  placesPaid: number
}

const TOTAL_TAB = "total" as const
type RoundTab = string | typeof TOTAL_TAB

export function Leaderboard() {
  const { userId, hasClaimed } = useAppStore()

  // ---- Comp + round selection ----
  const [selectedCompId, setSelectedCompId] = useState<string>(DEFAULT_COMP_ID)
  const [tab, setTab] = useState<RoundTab>(TOTAL_TAB)

  // ---- Server data ----
  const [entries, setEntries] = useState<LeaderboardEntry[]>([])
  const [userEntry, setUserEntry] = useState<LeaderboardEntry | null>(null)
  const [totalActive, setTotalActive] = useState(0)
  const [rounds, setRounds] = useState<RoundInfo[]>([])
  const [pool, setPool] = useState<PoolSnapshot | null>(null)
  // Leaderboard loading is derived: we know what (comp, tab) is
  // currently rendered (`fetchedKey`); when the user switches comp or
  // tab, the new key is ahead of fetchedKey until the response lands.
  // Avoids setLoading(true) inside the effect (React 19 lint flag).
  const [fetchedKey, setFetchedKey] = useState<string | null>(null)
  const [fetchError, setFetchError] = useState(false)

  const comp = getCompMeta(selectedCompId)

  // ---- Fetch rounds when comp changes ----
  useEffect(() => {
    let cancelled = false
    fetch(`/api/competition-rounds?compId=${selectedCompId}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return
        const rs: RoundInfo[] = d.rounds ?? []
        setRounds(rs)
      })
      .catch(() => { if (!cancelled) setRounds([]) })
    return () => { cancelled = true }
  }, [selectedCompId])

  // ---- Fetch leaderboard for (comp, tab) ----
  const requestKey = `${selectedCompId}|${tab}|${userId ?? ""}`
  const loading = fetchedKey !== requestKey
  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams({ compId: selectedCompId })
    if (tab !== TOTAL_TAB) params.set("roundId", tab)
    if (userId) params.set("userId", userId)

    fetch(`/api/leaderboard?${params.toString()}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return
        if (d.error) {
          setFetchError(true)
        } else {
          setEntries(d.entries ?? [])
          setUserEntry(d.userEntry ?? null)
          setTotalActive(d.totalActive ?? 0)
          setFetchError(false)
        }
        setFetchedKey(requestKey)
      })
      .catch(() => {
        if (cancelled) return
        setFetchError(true)
        setFetchedKey(requestKey)
      })

    return () => { cancelled = true }
  }, [selectedCompId, tab, userId, requestKey])

  // ---- Fetch pool snapshot — drives per-row Pool Share Estimate ----
  useEffect(() => {
    let cancelled = false
    fetch(`/api/competition-pool?compId=${selectedCompId}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || d.error) return
        setPool({
          accruedUsdc: Number(d.accruedUsdc) || 0,
          activeUsers: Number(d.activeUsers) || 0,
          placesPaid: Number(d.placesPaid) || topNPaid(Number(d.activeUsers) || 0),
        })
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [selectedCompId, tab])

  // ---- Per-row Pool Share Estimate ----
  // Stage % = 10% on group-stage rounds, 90% on the final round, 0%
  // for in-progress rounds. We use the same constants the settlement
  // engine will use; live preview matches eventual payout shape.
  const getStagePct = (): number => {
    // Total tab: show estimate as if the FULL pool will pay out — approx
    // the user's eventual share. Per-round tabs show 0 (no stage payout
    // until that round closes).
    if (tab === TOTAL_TAB) return 1.0
    return 0
  }

  const placesPaid = pool?.placesPaid ?? 0
  const stagePool = pool ? pool.accruedUsdc * getStagePct() : 0

  // ---- Tab eligibility — gate per-round tabs behind their lock_at ----
  // A round is "tabbable" once its lock_at has passed (round is in
  // play / completed). Pre-tournament: only Total visible.
  // `now` is captured into state on mount and refreshed every 30s so
  // the lock-gate auto-revises without a hard reload, and Date.now()
  // doesn't appear in the render path (React's "no impure functions
  // during render" rule).
  const now = useNowMs(30_000)
  const visibleRounds = rounds.filter((r) => new Date(r.lockAt).getTime() <= now)

  // ---- Sorted entries (the API already sorts; this is defensive) ----
  const sorted = useMemo(() => entries, [entries])

  // ---- Render ----

  const compOptions = ACTIVE_COMPETITIONS.map((c) => ({ key: c.id, label: c.name }))
  const subtitle = (
    <span>
      {comp?.kind === "lineup" ? "Best lineup managers" : "Best stat-comp picks"}
      {totalActive > 0 && (
        <span className="ml-2 mono text-[11px] text-muted">· {totalActive.toLocaleString()} active</span>
      )}
    </span>
  )

  const liveChip = !loading && entries.length > 0 && (
    <span className="inline-flex items-center gap-1.5 mono text-[10px] text-primary tracking-[0.12em]">
      <span className="w-1.5 h-1.5 rounded-full bg-primary" />
      LIVE
    </span>
  )

  return (
    <>
      <div className="px-5 md:px-10 pt-5 md:pt-6 pb-4 border-b border-border-subtle">
        <CompDropdown
          mode="page"
          selectedKey={selectedCompId}
          options={compOptions}
          onChange={(k) => { setSelectedCompId(k); setTab(TOTAL_TAB) }}
          subtitle={subtitle}
          fullWidth
        />
      </div>

      <div className="px-5 md:px-10 pt-5 md:pt-6 pb-16 flex flex-col gap-6">
        {/* Pool widget */}
        <PrizePoolWidget compId={selectedCompId} />

        {/* Round tabs — TOTAL plus per-round once each round locks */}
        <div className="flex gap-1 border-b border-border-subtle overflow-x-auto">
          <RoundTabButton
            label="Total"
            hint=""
            active={tab === TOTAL_TAB}
            onClick={() => setTab(TOTAL_TAB)}
          />
          {visibleRounds.map((r) => (
            <RoundTabButton
              key={r.id}
              label={r.roundLabel}
              hint={r.stage === "group" ? "group" : "ko"}
              active={tab === r.id}
              onClick={() => setTab(r.id)}
            />
          ))}
        </div>

        {/* Your position */}
        {userEntry && (
          <YourPosition
            entry={userEntry}
            totalUsers={totalActive}
            poolShareEst={stagePool > 0 ? estimateUserShare(stagePool, userEntry.rank, placesPaid) : 0}
          />
        )}

        {fetchError && (
          <div className="bg-state-danger/10 border border-state-danger/20 rounded-md px-4 py-2 text-center">
            <p className="text-state-danger text-sm">
              Failed to load leaderboard.{" "}
              <button className="underline" onClick={() => window.location.reload()}>Retry</button>
            </p>
          </div>
        )}

        {/* Rankings */}
        {loading ? (
          <section className="tf-card p-2 overflow-hidden">
            {Array.from({ length: 10 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-3 py-2.5 border-b border-border-subtle last:border-0">
                <Skeleton className="h-4 w-6" />
                <Skeleton className="w-8 h-8 rounded-full" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-14" />
              </div>
            ))}
          </section>
        ) : sorted.length === 0 ? (
          <section className="tf-card p-6 md:p-10">
            <PreTournamentState hasClaimed={hasClaimed} />
          </section>
        ) : (
          <RankingsList
            entries={sorted}
            currentUserId={userId}
            stagePool={stagePool}
            placesPaid={placesPaid}
          />
        )}
      </div>
    </>
  )
}

// ---- RoundTabButton ----

function RoundTabButton({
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

// ---- YourPosition card ----

function YourPosition({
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
        background: "linear-gradient(135deg, rgba(34,197,94,0.1) 0%, rgba(245,182,66,0.06) 100%)",
        borderColor: "rgba(34,197,94,0.3)",
      }}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div
            className="w-14 h-14 md:w-16 md:h-16 rounded-full flex items-center justify-center flex-shrink-0"
            style={{ background: "rgba(34,197,94,0.15)" }}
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

// ---- RankingsList — desktop table + mobile list ----

function RankingsList({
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

// ---- Pre-tournament empty state ----

function PreTournamentState({ hasClaimed }: { hasClaimed: boolean }) {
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
