"use client"

import { useCallback, useEffect, useState } from "react"
import { useAuthFetch } from "@/lib/auth-fetch"

interface ReferralState {
  refCode: string
  totalReferrals: number
  currentTier: string | null
  nextTier: { label: string; count: number } | null
  tiers: ReadonlyArray<{ count: number; label: string }>
}

export function ReferralPanel({ userId }: { userId: string | null }) {
  const authFetch = useAuthFetch()
  const [state, setState] = useState<ReferralState | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const fetchState = useCallback(
    (signal?: { cancelled: boolean }) => {
      if (!userId) return
      authFetch(`/api/referrals?userId=${userId}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!signal?.cancelled && data && data.refCode) setState(data)
        })
        .catch(() => {})
    },
    [userId, authFetch],
  )

  // Initial fetch + refresh when the tab regains focus. Without the
  // visibilitychange listener, counts go stale between sessions — a user
  // returning after friends joined sees yesterday's number until they
  // hard-refresh. Cheap GET, auth-gated server-side.
  useEffect(() => {
    if (!userId) return
    const signal = { cancelled: false }
    fetchState(signal)
    const onVisible = () => {
      if (document.visibilityState === "visible") fetchState()
    }
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("focus", onVisible)
    return () => {
      signal.cancelled = true
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("focus", onVisible)
    }
  }, [userId, fetchState])

  if (!userId || !state) return null

  const url = typeof window !== "undefined"
    ? `${window.location.origin}/?ref=${state.refCode}`
    : `/?ref=${state.refCode}`

  const handleShare = async () => {
    const nav = navigator as Navigator & {
      share?: (data: { title: string; text: string; url: string }) => Promise<void>
    }
    const shareData = {
      title: "Play TeamFooty with me",
      text: "Fantasy football with cards you actually own — grab a pack, build a squad, climb the leaderboard.",
      url,
    }
    if (typeof nav.share === "function") {
      try { await nav.share(shareData); return } catch { return }
    }
    try {
      await nav.clipboard.writeText(url)
      setToast("Invite link copied")
    } catch {
      setToast("Couldn't copy — long-press the URL to share manually")
    }
    setTimeout(() => setToast(null), 2500)
  }

  // Tier badges, ordered ascending so progress reads left-to-right.
  const orderedTiers = [...state.tiers].sort((a, b) => a.count - b.count)
  const earned = (t: { count: number }) => state.totalReferrals >= t.count

  return (
    <div className="bg-card border border-card-border rounded-xl p-4 mb-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <p className="text-foreground text-sm font-semibold">Invite friends</p>
          <p className="text-muted text-[11px] leading-tight">
            Bring football-brained friends in. Tier up as your invites join.
          </p>
        </div>
        <button
          type="button"
          onClick={handleShare}
          className="shrink-0 bg-primary/90 hover:bg-primary text-primary-foreground text-xs font-semibold px-3 py-1.5 rounded-lg"
        >
          Share
        </button>
      </div>

      {/* Copyable URL */}
      <div className="bg-background rounded-lg p-2.5 mb-3 flex items-center gap-2">
        <code className="text-muted text-[11px] truncate flex-1 min-w-0">{url}</code>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url)
              setToast("Copied")
            } catch {
              setToast("Copy failed")
            }
            setTimeout(() => setToast(null), 2000)
          }}
          className="shrink-0 text-muted hover:text-foreground text-[11px] transition-colors"
          aria-label="Copy invite link"
        >
          Copy
        </button>
      </div>

      {/* Count + next tier */}
      <div className="flex items-baseline gap-3 mb-2">
        <span className="text-foreground font-black text-xl">{state.totalReferrals}</span>
        <span className="text-muted text-[11px]">
          {state.totalReferrals === 1 ? "friend joined" : "friends joined"}
        </span>
        {state.nextTier && (
          <span className="text-muted text-[11px] ml-auto">
            {state.nextTier.count - state.totalReferrals} more → {state.nextTier.label}
          </span>
        )}
      </div>

      {/* Tier badges */}
      <div className="flex gap-1.5">
        {orderedTiers.map((t) => {
          const got = earned(t)
          return (
            <div
              key={t.label}
              className={
                "flex-1 text-center rounded-md py-1.5 px-1 border text-[10px] font-semibold " +
                (got
                  ? "bg-primary/15 border-primary/40 text-primary"
                  : "bg-background border-card-border/60 text-muted/70")
              }
              title={`${t.count}+ referrals — ${t.label}`}
            >
              <div>{t.label}</div>
              <div className="text-[9px] font-normal opacity-80">{t.count}+</div>
            </div>
          )
        })}
      </div>

      {toast && (
        <p className="text-primary text-[11px] mt-2" role="status">{toast}</p>
      )}
    </div>
  )
}
