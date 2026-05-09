"use client"

// Rewards tab on the Profile page.
//
// Replaces the legacy Trade tab. Trade's offer/barter notifications
// are already covered by the navbar bell (see notification-bell.tsx —
// COMP_TYPES + MARKET_TYPES); this tab is now the home for
// post-tournament reward packs the user has earned.
//
// Empty state is the default surface — there are no real WC rewards
// in the DB until distribute-prizes runs after the WC final. The
// CTA in that state nudges users back to /leaderboard so they can
// see the prize-tier map under the table.

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { WalletRewards } from "@/components/rewards/wallet-rewards"
import type { UiReward } from "@/types/rewards"

interface RewardsResponse {
  rewards: UiReward[]
  unlocksAt: string
}

export function RewardsTab() {
  const { userId } = useAppStore()
  const authFetch = useAuthFetch()
  const [rewards, setRewards] = useState<UiReward[] | null>(null)
  const [unlocksAt, setUnlocksAt] = useState<string | undefined>(undefined)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    // Loading + error reset live inside the async IIFE so they run as
    // microtasks rather than synchronously during effect commit — the
    // react-hooks/set-state-in-effect rule flags the synchronous
    // pattern as a cascading-render risk.
    ;(async () => {
      setLoading(true)
      setError(null)
      try {
        const res = await authFetch(`/api/rewards/list?userId=${encodeURIComponent(userId)}`)
        if (!res.ok) {
          if (cancelled) return
          setError("Couldn't load rewards. Try again in a moment.")
          setLoading(false)
          return
        }
        const json = (await res.json()) as RewardsResponse
        if (cancelled) return
        setRewards(json.rewards ?? [])
        setUnlocksAt(json.unlocksAt)
        setLoading(false)
      } catch {
        if (cancelled) return
        setError("Network error loading rewards.")
        setLoading(false)
      }
    })()
    return () => { cancelled = true }
  }, [authFetch, userId])

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="rounded-lg border border-border-subtle bg-surface-base p-5">
          <p className="mono uppercase text-[10px] tracking-[0.18em] text-text-quaternary">
            Loading rewards…
          </p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-lg border border-state-danger/40 bg-state-danger/5 p-5">
        <p className="mono uppercase text-[10px] tracking-[0.18em] text-state-danger">
          {error}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <WalletRewards
        rewards={rewards ?? []}
        tournamentShortName="WC '26"
        unlocksAt={unlocksAt}
      />

      {/* Tier-map deep link — shown only when wallet is empty so we
          nudge users to see what they're playing for. Hidden once
          they have packs to look at. */}
      {(rewards?.length ?? 0) === 0 && (
        <Link
          href="/leaderboard"
          className="flex items-center justify-between rounded-md border border-border-subtle bg-surface-elevated px-4 py-3 hover:border-primary/40 transition-colors"
        >
          <span className="mono uppercase text-[10px] tracking-[0.18em] text-text-secondary">
            See the prize tiers on the leaderboard
          </span>
          <ArrowRight className="w-4 h-4 text-text-quaternary" strokeWidth={2.4} />
        </Link>
      )}
    </div>
  )
}
