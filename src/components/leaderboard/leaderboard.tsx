"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { Trophy } from "lucide-react"
import { cn } from "@/lib/utils"
import { Skeleton } from "@/components/ui/skeleton"
import { HelpButton } from "@/components/ui/help-button"
import { ShareCard } from "@/components/ui/share-card"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { PageHeader } from "@/components/ui/page-header"
import { supabase, isDemoMode } from "@/lib/supabase"
import { useAppStore } from "@/lib/store"
import { WORLD_CUP_START, getCountdown } from "@/lib/utils"

interface LeaderboardEntry {
  rank: number
  displayName: string
  totalPoints: number
  groupStagePoints: number
  knockoutPoints: number
  weightedScore: number
  userId: string
}

type Tab = "overall" | "group" | "knockout"

export function Leaderboard() {
  const [tab, setTab] = useState<Tab>("overall")
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([])
  const [isLive, setIsLive] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [fetchError, setFetchError] = useState(false)
  const [highlightedRank, setHighlightedRank] = useState<number | null>(null)
  const [showShareCard, setShowShareCard] = useState(false)
  const { userId, hasClaimed } = useAppStore()

  // Fetch real leaderboard from Supabase
  useEffect(() => {
    if (isDemoMode() || !supabase) {
      setIsLoading(false)
      return
    }

    async function fetchLeaderboard() {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data } = await (supabase!.from("users") as any)
          .select("id, display_name, total_points, group_stage_points, knockout_points, weighted_score")
          .order("weighted_score", { ascending: false })
          .limit(100)

        if (data && data.length > 0) {
          setIsLive(true)
          setLeaderboard(
            data.map((row: { id: string; display_name: string; total_points: number; group_stage_points: number; knockout_points: number; weighted_score: number }, i: number) => ({
              rank: i + 1,
              userId: row.id,
              displayName: row.display_name,
              totalPoints: row.total_points,
              groupStagePoints: row.group_stage_points,
              knockoutPoints: row.knockout_points,
              weightedScore: row.weighted_score,
            }))
          )
        }
      } catch {
        setFetchError(true)
      } finally {
        setIsLoading(false)
      }
    }

    fetchLeaderboard()

    // Subscribe to realtime updates
    const channel = supabase!
      .channel("leaderboard")
      .on(
        "postgres_changes" as never,
        { event: "UPDATE", schema: "public", table: "users" } as never,
        () => { fetchLeaderboard() }
      )
      .subscribe()

    return () => { supabase!.removeChannel(channel) }
  }, [])

  const yourEntry = leaderboard.find((e) => e.userId === userId)
  const yourRank = yourEntry?.rank

  const getSortedData = () => {
    const data = [...leaderboard]
    switch (tab) {
      case "group": return data.sort((a, b) => b.groupStagePoints - a.groupStagePoints)
      case "knockout": return data.sort((a, b) => b.knockoutPoints - a.knockoutPoints)
      default: return data.sort((a, b) => b.weightedScore - a.weightedScore)
    }
  }

  const getPointsDisplay = (entry: LeaderboardEntry) => {
    switch (tab) {
      case "group": return entry.groupStagePoints
      case "knockout": return entry.knockoutPoints
      default: return entry.weightedScore
    }
  }

  const sorted = getSortedData()
  const liveChip = isLive && (
    <span className="inline-flex items-center gap-1.5 mono text-[10px] text-primary tracking-[0.12em]">
      <span className="w-1.5 h-1.5 rounded-full bg-primary" />
      LIVE
    </span>
  )

  return (
    <>
      <PageHeader
        breadcrumb="Global standings"
        title={
          <span className="flex items-baseline gap-3">
            Ranks
            <HelpButton name="leaderboard" size="sm" />
          </span>
        }
        subtitle={
          <span>
            Top performers win exclusive packs + Elite cards. Weighted score blends group-stage (35%) and knockout (65%).
            {isLive ? <span className="ml-2">{liveChip}</span> : null}
          </span>
        }
      />

      <div className="px-5 md:px-10 pt-5 md:pt-6 pb-16 flex flex-col gap-6">
        {/* ---- Your position card ---------------------------------------- */}
        {yourEntry && yourRank && (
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
                  <span className="serif tab text-lg md:text-xl text-primary">#{yourRank}</span>
                </div>
                <div className="min-w-0">
                  <div className="eyebrow" style={{ color: "var(--brand)" }}>Your position</div>
                  <div className="text-[13px] text-muted mt-1 mono">
                    Top {Math.round(((yourRank) / Math.max(1, leaderboard.length)) * 100)}% · {leaderboard.length.toLocaleString()} players
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-4 flex-shrink-0">
                <div className="text-right">
                  <div className="eyebrow text-[9px]">Weighted</div>
                  <div className="serif tab text-2xl md:text-[32px] leading-none mt-1 text-text-primary">
                    {yourEntry.weightedScore.toLocaleString()}
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => setShowShareCard((s) => !s)}>
                  {showShareCard ? "Hide" : "Share"}
                </Button>
              </div>
            </div>
            {showShareCard && (
              <div className="mt-4">
                <ShareCard
                  type="rank"
                  displayName={yourEntry.displayName}
                  rank={yourRank}
                  totalPoints={yourEntry.totalPoints}
                  totalUsers={leaderboard.length}
                />
              </div>
            )}
          </section>
        )}

        {/* ---- Tabs — underline style, matches marketplace --------------- */}
        <div className="flex gap-1 border-b border-border-subtle overflow-x-auto">
          {([
            { key: "overall", label: "Overall", hint: "weighted" },
            { key: "group", label: "Group stage", hint: "35%" },
            { key: "knockout", label: "Knockout", hint: "65%" },
          ] as const).map(({ key, label, hint }) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={cn(
                "px-4 py-2.5 text-[13px] font-medium transition-colors whitespace-nowrap -mb-px border-b-2",
                tab === key
                  ? "text-text-primary border-primary"
                  : "text-muted border-transparent hover:text-text-primary",
              )}
            >
              {label}
              <span className={cn(
                "mono tab text-[10px] ml-1.5",
                tab === key ? "text-primary" : "text-muted",
              )}>
                {hint}
              </span>
            </button>
          ))}
        </div>

        {/* ---- Prize tier mosaic ----------------------------------------- */}
        <div>
          <div className="eyebrow mb-3">Prize tiers</div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-border-subtle border border-border-subtle rounded-lg overflow-hidden">
            {[
              { tier: "Top 10%", reward: "Elite bundle", tone: "wc" as const },
              { tier: "Next 5%", reward: "Elite card", tone: "el" as const },
              { tier: "Next 15%", reward: "Free pack", tone: "ft" as const },
              { tier: "All players", reward: "Starter pack", tone: null },
            ].map(({ tier, reward, tone }) => {
              const color = tone === "wc" ? "var(--rank-worldclass)"
                : tone === "el" ? "var(--rank-elite)"
                : tone === "ft" ? "var(--rank-firstteam)"
                : "var(--text-primary)"
              return (
                <div key={tier} className="bg-surface-raised px-4 py-4">
                  <div className="eyebrow text-[9px]" style={{ color }}>{tier}</div>
                  <div className="serif text-[18px] md:text-[22px] leading-tight mt-1.5 text-text-primary">
                    {reward}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {fetchError && (
          <div className="bg-state-danger/10 border border-state-danger/20 rounded-md px-4 py-2 text-center">
            <p className="text-state-danger text-sm">
              Failed to load rankings.{" "}
              <button className="underline" onClick={() => window.location.reload()}>Retry</button>
            </p>
          </div>
        )}

        {/* ---- Rankings -------------------------------------------------- */}
        {isLoading ? (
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
          <>
            {/* Desktop table (md-up) */}
            <section className="hidden md:block tf-card overflow-hidden">
              <div
                className="grid gap-3 px-5 py-2.5 bg-surface-elevated border-b border-border-subtle"
                style={{ gridTemplateColumns: "40px 1fr 96px 96px 96px" }}
              >
                {["#", "Player", "Group", "KO", "Total"].map((h, i) => (
                  <div
                    key={i}
                    className={cn("eyebrow text-[9px]", i > 1 && "text-right")}
                  >
                    {h}
                  </div>
                ))}
              </div>
              {sorted.map((entry, i) => {
                const isYou = entry.userId === userId
                const rankColor = i === 0 ? "var(--rank-worldclass)"
                  : i === 1 ? "var(--rank-squad)"
                  : i === 2 ? "#c68456"
                  : "var(--text-muted)"
                return (
                  <div
                    key={entry.userId}
                    onMouseEnter={() => setHighlightedRank(entry.rank)}
                    onMouseLeave={() => setHighlightedRank(null)}
                    className={cn(
                      "grid gap-3 px-5 py-3 items-center border-b border-border-subtle last:border-0 transition-colors",
                      isYou && "bg-primary/5",
                      highlightedRank === entry.rank && !isYou && "bg-surface-elevated",
                    )}
                    style={{ gridTemplateColumns: "40px 1fr 96px 96px 96px" }}
                  >
                    <span
                      className="serif tab text-[18px] leading-none"
                      style={{ color: rankColor }}
                    >
                      {i + 1}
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
                    <span className="mono tab text-[13px] text-text-secondary text-right">
                      {entry.groupStagePoints.toLocaleString()}
                    </span>
                    <span className="mono tab text-[13px] text-text-secondary text-right">
                      {entry.knockoutPoints.toLocaleString()}
                    </span>
                    <span className={cn(
                      "serif tab text-[18px] text-right leading-none",
                      i < 3 ? "text-text-primary" : "text-text-secondary",
                    )}>
                      {getPointsDisplay(entry).toLocaleString()}
                    </span>
                  </div>
                )
              })}
            </section>

            {/* Mobile list view (md-down) — compact rows, no Group/KO
                columns (those details sit in the composite share-card
                at tap). Rank uses the same medal colours desktop does. */}
            <section className="md:hidden -mx-5 border-y border-border-subtle divide-y divide-border-subtle bg-surface-base">
              {sorted.map((entry, i) => {
                const isYou = entry.userId === userId
                const rankColor = i === 0 ? "var(--rank-worldclass)"
                  : i === 1 ? "var(--rank-squad)"
                  : i === 2 ? "#c68456"
                  : "var(--text-muted)"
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
                      {i + 1}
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
                        G · {entry.groupStagePoints.toLocaleString()}
                        <span className="mx-1.5">·</span>
                        KO · {entry.knockoutPoints.toLocaleString()}
                      </div>
                    </div>
                    <div className="serif tab text-[18px] leading-none text-text-primary flex-shrink-0">
                      {getPointsDisplay(entry).toLocaleString()}
                    </div>
                  </div>
                )
              })}
            </section>
          </>
        )}
      </div>
    </>
  )
}

// ---- Pre-tournament state -------------------------------------------------
// Shown when no scores exist yet (pre-WC). Podium placeholders + days-to-
// kickoff copy instead of a blank list so the page has visual weight.

function PreTournamentState({ hasClaimed }: { hasClaimed: boolean }) {
  const { days, hours } = getCountdown(WORLD_CUP_START)

  return (
    <div>
      <EmptyState
        icon={<Trophy />}
        title="Leaderboard opens at kickoff"
        description={
          days > 0
            ? `${days} day${days === 1 ? "" : "s"} to go. Claim your pack now — your first match-day points land here on day 1.`
            : `${hours} hour${hours === 1 ? "" : "s"} to kickoff. Your first match-day points land here on day 1.`
        }
        action={
          hasClaimed ? (
            <Link href="/team">
              <Button variant="outline" size="sm">Check your squad</Button>
            </Link>
          ) : (
            <Link href="/profile">
              <Button size="sm">Claim your pack</Button>
            </Link>
          )
        }
      />

      {/* Placeholder podium — reserves the top 3 slots visually. */}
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
