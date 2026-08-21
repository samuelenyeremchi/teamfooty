"use client"

// ActivityFeed — marketplace "Activity" tab.
//
// Pulls real trade history from /api/activity. Two filter axes:
//   scope:  All  ↔  Mine     (Mine includes trades you bought OR sold)
//   since:  24h  ↔  7d  ↔  All
// One list of trade rows. Each row clicks through to a marketplace
// search for that player so users can navigate from "X just sold for
// $Y" → that player's current listings in one tap.

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Store } from "lucide-react"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { cn, formatUsdg } from "@/lib/utils"
import { PlayerRank, Position, RANK_TIER } from "@/types"

type ActivityScope = "all" | "mine"
type ActivitySince = "24h" | "7d" | "all"

interface ActivityRow {
  id: string
  cardId: string
  playerId: string | null
  playerName: string
  rating: number
  rank: PlayerRank
  position: Position | null
  nationalityCode: string | null
  price: number
  buyerId: string
  buyerName: string
  sellerId: string
  sellerName: string
  tradedAt: string
  mintNumber: number | null
}

function relTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  if (ms < 60_000)             return "just now"
  if (ms < 3600_000)           return `${Math.floor(ms / 60_000)}m ago`
  if (ms < 86_400_000)         return `${Math.floor(ms / 3600_000)}h ago`
  return `${Math.floor(ms / 86_400_000)}d ago`
}

export function ActivityFeed() {
  const { isAuthenticated, login } = useAuth()
  const { userId } = useAppStore()
  const authFetch = useAuthFetch()
  const router = useRouter()

  const [scope, setScope] = useState<ActivityScope>("all")
  const [since, setSince] = useState<ActivitySince>("all")
  const [trades, setTrades] = useState<ActivityRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      setLoading(true)
      setError(null)
      const params = new URLSearchParams({ scope, since, limit: "50" })
      try {
        // `mine` requires auth — use authFetch so the JWT rides along.
        const res = scope === "mine"
          ? await authFetch(`/api/activity?${params}`)
          : await fetch(`/api/activity?${params}`)
        const data = await res.json()
        if (cancelled) return
        if (!res.ok) {
          setError(typeof data.error === "string" ? data.error : `HTTP ${res.status}`)
          setTrades([])
        } else {
          setTrades(data.trades || [])
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err))
          setTrades([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    run()
    return () => { cancelled = true }
  }, [scope, since, authFetch])

  // "Mine" without auth: prompt sign-in.
  if (scope === "mine" && !isAuthenticated) {
    return (
      <div className="text-center py-12">
        <p className="text-muted text-sm mb-4">Sign in to see your own activity.</p>
        <Button onClick={login}>Sign in</Button>
      </div>
    )
  }

  return (
    <div>
      {/* Filter row — scope toggle + since chips. Mono-uppercase
          paper-on-ink active state, matching the Browse filter row. */}
      <div className="flex flex-wrap gap-2 mb-4">
        {(["all", "mine"] as const).map((s) => {
          const active = scope === s
          return (
            <button
              key={s}
              onClick={() => setScope(s)}
              className={cn(
                "mono uppercase text-[11px] tracking-[0.12em] font-bold px-3 py-1.5 border transition-colors",
                active ? "bg-paper border-paper" : "border-border-soft text-muted hover:text-foreground",
              )}
              style={active ? { color: "var(--ink)" } : undefined}
            >
              {s === "all" ? "All" : "Mine"}
            </button>
          )
        })}
        <span className="w-px h-4 bg-border-soft self-center mx-1" aria-hidden />
        {(["24h", "7d", "all"] as const).map((s) => {
          const active = since === s
          return (
            <button
              key={s}
              onClick={() => setSince(s)}
              className={cn(
                "mono uppercase text-[11px] tracking-[0.12em] font-bold px-3 py-1.5 border transition-colors",
                active ? "bg-paper border-paper" : "border-border-soft text-muted hover:text-foreground",
              )}
              style={active ? { color: "var(--ink)" } : undefined}
            >
              {s === "all" ? "All time" : s === "24h" ? "24h" : "7 days"}
            </button>
          )
        })}
      </div>

      {/* Status line — count or loading state. */}
      <p className="mono uppercase text-[11px] text-muted tracking-[0.14em] mb-3">
        {loading ? "Loading…" : trades ? `${trades.length} trade${trades.length === 1 ? "" : "s"}` : ""}
      </p>

      {error && (
        <div className="bg-state-danger/10 border border-state-danger/30 rounded-md px-4 py-3 mb-4 text-sm text-state-danger">
          {error}
        </div>
      )}

      {!loading && trades && trades.length === 0 && !error && (
        <EmptyState
          icon={<Store />}
          title="No trades yet"
          description={scope === "mine"
            ? "You haven't bought or sold anything in this window."
            : "No trades match these filters."}
          size="sm"
        />
      )}

      {/* Trade list. Each row: class-tier chip · player+meta · price+rel-time.
          Buyer / seller surfaced beneath the player line so the row reads
          as a one-line story. */}
      {trades && trades.length > 0 && (
        <div className="border border-border-subtle bg-surface-base divide-y divide-border-subtle">
          {trades.map((t) => {
            const youBought = userId && t.buyerId === userId
            const youSold   = userId && t.sellerId === userId
            const sideTag   = youBought ? "BOUGHT" : youSold ? "SOLD" : null
            const rankColor =
              t.rank === "world-class"  ? "var(--rank-worldclass)" :
              t.rank === "elite"        ? "var(--rank-elite)" :
              t.rank === "first-team"   ? "var(--rank-firstteam)" :
                                          "var(--rank-squad)"
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  if (t.playerId) router.push(`/marketplace?q=${encodeURIComponent(t.playerName)}`)
                }}
                className="hover-lift w-full grid grid-cols-[44px_1fr_auto] gap-3 px-4 py-3 items-center text-left"
              >
                <div
                  className="w-11 h-11 mono tab font-display flex items-center justify-center text-[16px] font-bold"
                  style={{ color: rankColor, border: `1.25px solid ${rankColor}`, background: "var(--surface-raised)" }}
                >
                  {RANK_TIER[t.rank]}
                </div>
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[13px] text-foreground font-semibold truncate">{t.playerName}</span>
                    {sideTag && (
                      <span className="mono uppercase text-[9px] tracking-[0.12em] font-bold text-primary">
                        {sideTag}
                      </span>
                    )}
                  </div>
                  <div className="mono uppercase text-[11px] text-muted tracking-[0.08em] mt-0.5 truncate">
                    {t.sellerName} → {t.buyerName} · {relTime(t.tradedAt)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="serif tab text-[18px] leading-none text-foreground">{formatUsdg(t.price)}</div>
                  {t.mintNumber != null && (
                    <div className="mono text-[9px] text-muted mt-1 tracking-[0.06em]">№ {String(t.mintNumber).padStart(4, "0")}</div>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
