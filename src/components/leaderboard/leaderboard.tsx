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
        const { data, error } = await (supabase!.from("users") as any)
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

  // Find current user's position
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

  return (
    <div className="max-w-4xl mx-auto p-4">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <h2 className="text-3xl font-black text-foreground">Leaderboard</h2>
          <HelpButton name="leaderboard" size="sm" />
        </div>
        <p className="text-muted">
          Top performers earn exclusive packs + Elite cards
          {isLive && <span className="text-primary ml-2">Live</span>}
        </p>
      </div>

      {/* Your position card */}
      {yourEntry && (
        <div className="bg-gradient-to-r from-primary/10 to-primary/5 border border-primary/30 rounded-2xl p-4 mb-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 bg-primary/20 rounded-full flex items-center justify-center">
                <span className="text-primary font-black text-lg">#{yourRank}</span>
              </div>
              <div>
                <p className="text-foreground font-bold">Your Position</p>
                <p className="text-muted text-sm">Top {Math.round(((yourRank || 50) / leaderboard.length) * 100)}%</p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-right">
                <p className="text-foreground font-black text-2xl">{yourEntry.weightedScore}</p>
                <p className="text-muted text-xs">weighted pts</p>
              </div>
              <button
                type="button"
                onClick={() => setShowShareCard((s) => !s)}
                className="text-xs text-muted hover:text-foreground transition-colors"
                aria-label="Share your rank"
              >
                {showShareCard ? "Hide" : "Share"}
              </button>
            </div>
          </div>
          {showShareCard && yourRank && (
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
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 bg-card border border-card-border rounded-xl p-1 mb-6">
        {([
          { key: "overall", label: "Overall" },
          { key: "group", label: "Group Stage (35%)" },
          { key: "knockout", label: "Knockout (65%)" },
        ] as const).map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cn(
              "flex-1 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all",
              tab === key ? "bg-primary text-foreground" : "text-muted hover:text-foreground"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Prize tiers */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-6">
        {[
          { tier: "Top 10%", reward: "Elite Bundle", color: "text-yellow-400", bg: "bg-yellow-500/10", border: "border-yellow-500/20" },
          { tier: "Next 5%", reward: "Elite Card", color: "text-purple-400", bg: "bg-purple-500/10", border: "border-purple-500/20" },
          { tier: "Next 15%", reward: "Free Pack", color: "text-blue-400", bg: "bg-blue-500/10", border: "border-blue-500/20" },
          { tier: "All Players", reward: "Starter Pack", color: "text-muted", bg: "bg-foreground/5", border: "border-foreground/10" },
        ].map(({ tier, reward, color, bg, border }) => (
          <div key={tier} className={cn("rounded-xl p-3 text-center border", bg, border)}>
            <p className={cn("text-xs font-bold", color)}>{tier}</p>
            <p className="text-[10px] text-muted mt-0.5">{reward}</p>
          </div>
        ))}
      </div>

      {fetchError && (
        <div className="bg-state-danger/10 border border-state-danger/20 rounded-xl p-3 mb-4 text-center">
          <p className="text-state-danger text-sm">Failed to load leaderboard. <button className="underline" onClick={() => window.location.reload()}>Retry</button></p>
        </div>
      )}

      {/* Table */}
      <div className="bg-card border border-card-border rounded-2xl overflow-hidden">
        <div className="grid grid-cols-12 gap-2 px-4 py-3 bg-foreground/5 text-xs text-muted font-semibold uppercase tracking-wider">
          <div className="col-span-1">#</div>
          <div className="col-span-5 sm:col-span-5">Player</div>
          <div className="col-span-3 sm:col-span-2 text-right hidden sm:block">Group</div>
          <div className="col-span-3 sm:col-span-2 text-right hidden sm:block">KO</div>
          <div className="col-span-6 sm:col-span-2 text-right">Total</div>
        </div>

        {isLoading ? (
          Array.from({ length: 10 }).map((_, i) => (
            <div
              key={i}
              className="grid grid-cols-12 gap-2 px-4 py-3 border-t border-card-border items-center"
            >
              <div className="col-span-1">
                <Skeleton className="h-5 w-5" />
              </div>
              <div className="col-span-5 flex items-center gap-2">
                <Skeleton className="w-8 h-8 rounded-full" />
                <Skeleton className="h-4 w-24" />
              </div>
              <div className="col-span-2 hidden sm:flex justify-end">
                <Skeleton className="h-4 w-12" />
              </div>
              <div className="col-span-2 hidden sm:flex justify-end">
                <Skeleton className="h-4 w-12" />
              </div>
              <div className="col-span-6 sm:col-span-2 flex justify-end">
                <Skeleton className="h-4 w-14" />
              </div>
            </div>
          ))
        ) : sorted.length === 0 ? (
          // Pre-tournament — anticipation rather than "nothing to see".
          // Shows days-to-kickoff + top-3 placeholder stripe so the page
          // still has visual weight before match data lands.
          <PreTournamentState hasClaimed={hasClaimed} />
        ) : sorted.map((entry, i) => {
          const isYou = entry.userId === userId
          const isTop3 = i < 3
          return (
            <div
              key={entry.userId}
              onMouseEnter={() => setHighlightedRank(entry.rank)}
              onMouseLeave={() => setHighlightedRank(null)}
              className={cn(
                "grid grid-cols-12 gap-2 px-4 py-3 border-t border-card-border items-center transition-colors",
                isYou && "bg-primary/5",
                highlightedRank === entry.rank && "bg-foreground/5",
              )}
            >
              <div className="col-span-1">
                {isTop3 ? (
                  <span className={cn(
                    "font-black text-lg",
                    i === 0 ? "text-yellow-400" : i === 1 ? "text-slate-300" : "text-orange-400"
                  )}>
                    {i + 1}
                  </span>
                ) : (
                  <span className="text-muted text-sm">{i + 1}</span>
                )}
              </div>
              <div className="col-span-5 flex items-center gap-2">
                <div className={cn(
                  "w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold",
                  isYou ? "bg-primary text-foreground" : "bg-foreground/5 text-muted"
                )}>
                  {entry.displayName.substring(0, 2).toUpperCase()}
                </div>
                <span className={cn("font-medium text-sm", isYou ? "text-primary" : "text-foreground")}>
                  {entry.displayName}
                  {isYou && <span className="text-primary text-xs ml-1">(You)</span>}
                </span>
              </div>
              <div className="col-span-2 text-right text-sm text-muted hidden sm:block">
                {entry.groupStagePoints}
              </div>
              <div className="col-span-2 text-right text-sm text-muted hidden sm:block">
                {entry.knockoutPoints}
              </div>
              <div className="col-span-6 sm:col-span-2 text-right">
                <span className={cn("font-bold text-sm", isTop3 ? "text-foreground" : "text-muted")}>
                  {getPointsDisplay(entry)}
                </span>
              </div>
            </div>
          )
        })}
      </div>

    </div>
  )
}

// ---- Pre-tournament leaderboard state ---------------------------------
// Shown when no scores exist yet (pre-WC). Rather than a blank "populates
// later" line, we render three podium placeholders + days-to-kickoff so
// the surface has weight and reads as anticipation rather than emptiness.
// CTA routes depend on whether the viewer has claimed their pack.

function PreTournamentState({ hasClaimed }: { hasClaimed: boolean }) {
  const { days, hours } = getCountdown(WORLD_CUP_START)

  return (
    <div className="py-10 sm:py-14">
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

      {/* Placeholder podium — reserves the top 3 slots visually so users
          can imagine themselves in them. Unclaimed numeric chips mirror
          the same look as a real leaderboard row. */}
      <div className="mt-8 max-w-md mx-auto grid grid-cols-3 gap-3">
        {[2, 1, 3].map((rank, i) => {
          const medal = rank === 1 ? "text-amber-500" : rank === 2 ? "text-slate-400" : "text-orange-500"
          const heights = ["h-20", "h-28", "h-16"]
          return (
            <div key={rank} className="flex flex-col items-center gap-2">
              <div className="w-9 h-9 rounded-full bg-surface-elevated border border-border-subtle flex items-center justify-center">
                <span className={cn("font-display text-sm font-bold tabular", medal)}>{rank}</span>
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
