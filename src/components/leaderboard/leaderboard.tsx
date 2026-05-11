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
import { useNowMs } from "@/lib/use-now"
import { Skeleton } from "@/components/ui/skeleton"
import { CompDropdown } from "@/components/ui/comp-dropdown"
import { PrizePoolWidget, type PrizePoolWidgetData } from "./prize-pool-widget"
import { useAppStore } from "@/lib/store"
import { ACTIVE_COMPETITIONS, DEFAULT_COMP_ID, getCompMeta } from "@/lib/competitions-meta"
import { topNPaid, estimateUserShare } from "@/lib/payout-curve"
import {
  RoundTabButton,
  YourPosition,
  RankingsList,
  PreTournamentState,
  type LeaderboardEntry,
} from "./leaderboard-pieces"
import { LeaderboardDistroLegend } from "./leaderboard-distro-legend"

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

// Two tabs only: cumulative across the whole comp ("Overall") and
// the most recent locked round ("Last Round"). The per-round tab
// strip we used to render is gone — drilling into a specific round
// is a future feature, not the leaderboard's primary axis.
const TOTAL_TAB = "total" as const
const LAST_ROUND_TAB = "last-round" as const
type RoundTab = typeof TOTAL_TAB | typeof LAST_ROUND_TAB

/**
 * Synchronous resolver that /dev/preview hands in to drive the
 * Leaderboard against deterministic mock data. Called whenever the
 * user switches comp via the in-component dropdown so the entire
 * surface (rankings, your-position, pool widget, last-round tab gate)
 * refreshes coherently against the picked comp's mock numbers.
 */
export interface LeaderboardPreviewData {
  entries: LeaderboardEntry[]
  userEntry: LeaderboardEntry | null
  totalActive: number
  rounds: RoundInfo[]
  pool: PoolSnapshot | null
  prizePoolData: PrizePoolWidgetData
}

interface LeaderboardProps {
  /**
   * Preview-mode hook. When supplied the component skips every
   * /api/* fetch and resolves all data via this callback whenever
   * the comp changes. Production callers omit it and the component
   * fetches normally.
   */
  previewDataProvider?: (compId: string) => LeaderboardPreviewData
  /** Initial comp id (preview only — production reads DEFAULT_COMP_ID). */
  initialCompId?: string
  /** Substitute for useAppStore().userId — /dev/preview has an empty store. */
  userIdOverride?: string | null
  /** Substitute for useAppStore().hasClaimed — same reason. */
  hasClaimedOverride?: boolean
}

export function Leaderboard({
  previewDataProvider,
  initialCompId,
  userIdOverride,
  hasClaimedOverride,
}: LeaderboardProps = {}) {
  const store = useAppStore()
  // Override hooks read first; fall back to the store. The override
  // path is only used by /dev/preview — production callers omit
  // these props and inherit the auth store as before.
  const userId = userIdOverride !== undefined ? userIdOverride : store.userId
  const hasClaimed = hasClaimedOverride !== undefined ? hasClaimedOverride : store.hasClaimed
  const usePreviewData = previewDataProvider !== undefined

  // ---- Comp + round selection ----
  const [selectedCompId, setSelectedCompId] = useState<string>(initialCompId ?? DEFAULT_COMP_ID)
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

  // ---- Preview-mode derived data ----
  // When previewDataProvider is set we resolve all data synchronously
  // per-comp via useMemo and use it in place of the fetched state
  // below. No setState in effect — the picker drives the chart by
  // re-running the memo (the React 19 lint blocks setState inside an
  // effect that fires every render).
  const previewData = useMemo(
    () => (previewDataProvider ? previewDataProvider(selectedCompId) : null),
    [previewDataProvider, selectedCompId],
  )
  const effEntries     = previewData?.entries     ?? entries
  const effUserEntry   = previewData?.userEntry   ?? userEntry
  const effTotalActive = previewData?.totalActive ?? totalActive
  const effRounds      = previewData?.rounds      ?? rounds
  const effPool        = previewData?.pool        ?? pool
  const effPrizePoolData = previewData?.prizePoolData

  const comp = getCompMeta(selectedCompId)

  // ---- Fetch rounds when comp changes ----
  useEffect(() => {
    if (usePreviewData) return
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
  }, [selectedCompId, usePreviewData])

  // ---- Tab eligibility — gate per-round tabs behind their lock_at ----
  // A round is "tabbable" once its lock_at has passed (round is in
  // play / completed). Pre-tournament: only Overall is visible.
  // `now` is captured into state on mount and refreshed every 30s so
  // the lock-gate auto-revises without a hard reload, and Date.now()
  // doesn't appear in the render path (React's "no impure functions
  // during render" rule).
  const now = useNowMs(30_000)
  const visibleRounds = useMemo(
    () => effRounds.filter((r) => new Date(r.lockAt).getTime() <= now),
    [effRounds, now],
  )
  // The most-recent locked round drives the Last Round tab. When a
  // new round locks (visibleRounds extends), this id flips to the
  // newer round and the in-flight fetch + requestKey re-key, so
  // staying on Last Round always shows the latest data.
  const lastRoundId = visibleRounds.length > 0
    ? visibleRounds[visibleRounds.length - 1].id
    : null
  const lastRound = visibleRounds[visibleRounds.length - 1] ?? null
  const showLastRoundTab = lastRoundId !== null

  // ---- Fetch leaderboard for (comp, tab) ----
  // Bake the resolved roundId into the request key so a new lock
  // tick refires the fetch even if the tab state hasn't changed.
  const activeRoundId = tab === LAST_ROUND_TAB ? lastRoundId : null
  const requestKey = `${selectedCompId}|${tab}|${activeRoundId ?? ""}|${userId ?? ""}`
  // In preview mode loading stays false — the surface boots already
  // settled against the preloaded data (no fetch to wait on).
  const loading = !usePreviewData && fetchedKey !== requestKey
  useEffect(() => {
    if (usePreviewData) return
    let cancelled = false
    const params = new URLSearchParams({ compId: selectedCompId })
    if (activeRoundId) params.set("roundId", activeRoundId)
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
  }, [selectedCompId, activeRoundId, userId, requestKey, usePreviewData])

  // ---- Fetch pool snapshot — drives per-row Pool Share Estimate ----
  useEffect(() => {
    if (usePreviewData) return
    let cancelled = false
    fetch(`/api/competition-pool?compId=${selectedCompId}`)
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return
        if (d.error) {
          // Server returned an error envelope — clear pool so stale
          // numbers from a previous comp don't bleed into per-row
          // payout estimates after a comp switch.
          setPool(null)
          return
        }
        setPool({
          accruedUsdc: Number(d.accruedUsdc) || 0,
          activeUsers: Number(d.activeUsers) || 0,
          placesPaid: Number(d.placesPaid) || topNPaid(Number(d.activeUsers) || 0),
        })
      })
      .catch(() => {
        // Network error / non-JSON response. Same reasoning — drop
        // any prior pool so stale data doesn't render against the
        // newly-selected comp.
        if (!cancelled) setPool(null)
      })
    return () => { cancelled = true }
  }, [selectedCompId, tab, usePreviewData])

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

  const placesPaid = effPool?.placesPaid ?? 0
  const stagePool = effPool ? effPool.accruedUsdc * getStagePct() : 0

  // ---- Sorted entries (the API already sorts; this is defensive) ----
  const sorted = useMemo(() => effEntries, [effEntries])

  // ---- Render ----

  const compOptions = ACTIVE_COMPETITIONS.map((c) => ({ key: c.id, label: c.name }))
  const subtitle = (
    <span>
      {comp?.kind === "lineup" ? "Best lineup managers" : "Best stat-comp picks"}
      {effTotalActive > 0 && (
        <span className="ml-2 mono text-[11px] text-muted">· {effTotalActive.toLocaleString()} active</span>
      )}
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
          titlePrefix="RANK"
          fullWidth
        />
      </div>

      <div className="px-5 md:px-10 pt-5 md:pt-6 pb-16 flex flex-col gap-6">
        {/* Pool widget */}
        <PrizePoolWidget compId={selectedCompId} initialData={effPrizePoolData} />

        {/* Two-tab strip — cumulative vs most-recent locked round.
            Last Round only appears once at least one round has locked;
            its hint surfaces the round label (e.g. "QF") so users can
            see which round it currently maps to without opening it. */}
        <div className="flex gap-1 border-b border-border-subtle">
          <RoundTabButton
            label="Overall"
            hint=""
            active={tab === TOTAL_TAB}
            onClick={() => setTab(TOTAL_TAB)}
          />
          {showLastRoundTab && (
            <RoundTabButton
              label="Last Round"
              hint={lastRound?.roundLabel ?? ""}
              active={tab === LAST_ROUND_TAB}
              onClick={() => setTab(LAST_ROUND_TAB)}
            />
          )}
        </div>

        {/* Your position */}
        {effUserEntry && (
          <YourPosition
            entry={effUserEntry}
            poolShareEst={stagePool > 0 ? estimateUserShare(stagePool, effUserEntry.rank, placesPaid) : 0}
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

        {/* Prize-distribution legend — canonical 5-tier card split from
            rewards-tiers.ts (Winner · Podium · Top 10 · Top 1% · Top
            10%). Highlights the user's projected tier when their rank
            + the comp's active-user count are both known. Overall tab
            only — per-round tabs aren't settlement targets. */}
        {tab === TOTAL_TAB && effTotalActive > 0 && (
          <LeaderboardDistroLegend
            currentUserRank={effUserEntry?.rank ?? null}
            totalManagers={effTotalActive}
          />
        )}
      </div>
    </>
  )
}

// RoundTabButton, YourPosition, RankingsList, and PreTournamentState
// moved to ./leaderboard-pieces.tsx — they're prop-driven presentational
// components with no shared hooks.

