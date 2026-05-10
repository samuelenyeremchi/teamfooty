"use client"

// Welcome-back popup. Fires once per session for users returning
// after >7 days idle. Surfaces up to 5 "what changed while you were
// away" line items pulled from the notifications inbox.
//
// Per design spec round 5. Triggered from the (app) layout — mounts
// after the user is authenticated and the userId is resolved. The
// /api/welcome-back endpoint owns the threshold check and the
// last_seen_at bookkeeping.

import { useEffect, useState } from "react"
import Link from "next/link"
import { X as XIcon, Trophy, AlertTriangle, Send, Bell, Check } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface WelcomeBackItem {
  id: string
  type: string
  title: string
  message: string
  glyph: "settlement" | "alert" | "warning" | "trade" | "info"
}

interface FetchResult {
  shouldShow: boolean
  daysAway: number
  items: WelcomeBackItem[]
}

const SESSION_DISMISSED_KEY = "tf-welcome-back-dismissed-this-session"

/**
 * Preview-only override. Skips the live /api/welcome-back fetch +
 * the session-dismiss flag, and renders against the supplied
 * sample. Production callers leave this undefined and the live
 * path runs unchanged.
 */
export type WelcomeBackPreview = FetchResult & { displayName?: string }

export function WelcomeBack({ previewMode }: { previewMode?: WelcomeBackPreview } = {}) {
  const { userId: storeUserId, displayName: storeDisplayName } = useAppStore()
  const authFetch = useAuthFetch()
  const userId = previewMode ? "preview-user" : storeUserId
  const displayName = previewMode?.displayName ?? storeDisplayName
  // Lazy init from previewMode so the popup mounts already-open in
  // the preview without a setState-in-effect (React 19 lint).
  const [data, setData] = useState<FetchResult | null>(() => previewMode ?? null)
  const [open, setOpen] = useState(Boolean(previewMode?.shouldShow))

  useEffect(() => {
    if (previewMode) return  // preview drives state via lazy init
    if (!userId) return
    // Session-scoped dismiss flag. Once dismissed in this tab the
    // popup won't re-fire even if the API still says shouldShow=true
    // (network race / multi-tab).
    if (typeof window !== "undefined" && window.sessionStorage.getItem(SESSION_DISMISSED_KEY)) {
      return
    }
    let cancelled = false
    authFetch(`/api/welcome-back?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: FetchResult) => {
        if (cancelled) return
        setData(d)
        if (d.shouldShow) setOpen(true)
      })
      .catch(() => {
        // Silent — not critical. User just doesn't see the popup this visit.
      })
    return () => { cancelled = true }
  }, [userId, authFetch, previewMode])

  const dismiss = async () => {
    setOpen(false)
    // Preview mode skips both the sessionStorage flag and the
    // server-side dismiss POST so the popup can be re-launched.
    if (previewMode) return
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(SESSION_DISMISSED_KEY, "1")
    }
    if (!userId) return
    try {
      await authFetch("/api/welcome-back", {
        method: "POST",
        body: JSON.stringify({ userId, action: "dismiss" }),
      })
    } catch {
      // Best-effort — last_seen_at will get bumped on next API call regardless.
    }
  }

  if (!open || !data) return null

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
      onClick={dismiss}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome back"
    >
      <div
        className="bg-card border border-card-border rounded-xl max-w-md w-full overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3 border-b border-border-subtle">
          <div>
            <div className="eyebrow eyebrow-acid">Welcome back{displayName ? `, ${displayName}` : ""}</div>
            <h2 className="font-display text-2xl mt-1.5 text-text-primary">
              You&apos;ve been gone {data.daysAway} day{data.daysAway === 1 ? "" : "s"}
            </h2>
            <p className="text-muted text-sm mt-1.5">
              {data.items.length > 0
                ? "Here's what changed:"
                : "Tournament still on — pick up where you left off."}
            </p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            className="text-muted hover:text-text-primary transition-colors -mr-1 -mt-1 p-1"
            aria-label="Close"
          >
            <XIcon className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        {data.items.length > 0 && (
          <div className="divide-y divide-border-subtle">
            {data.items.map((item) => (
              <ItemRow key={item.id} item={item} />
            ))}
          </div>
        )}

        <div className="px-5 py-4 border-t border-border-subtle flex items-center gap-3">
          <Link href="/profile" onClick={dismiss} className="flex-1">
            <Button className="w-full">See what&apos;s new →</Button>
          </Link>
          <button
            type="button"
            onClick={dismiss}
            className="text-muted text-sm hover:text-text-primary transition-colors"
          >
            Skip
          </button>
        </div>
      </div>
    </div>
  )
}

function ItemRow({ item }: { item: WelcomeBackItem }) {
  const Icon = (() => {
    switch (item.glyph) {
      case "settlement": return Trophy
      case "warning":    return AlertTriangle
      case "trade":      return Send
      case "alert":      return Bell
      default:           return Check
    }
  })()
  const tone = (() => {
    switch (item.glyph) {
      case "settlement": return "text-rank-worldclass"
      case "warning":    return "text-state-warning"
      case "trade":      return "text-primary"
      case "alert":      return "text-primary"
      default:           return "text-muted"
    }
  })()
  return (
    <div className="px-5 py-3 flex items-start gap-3">
      <div className={cn("shrink-0 mt-0.5", tone)}>
        <Icon className="w-4 h-4" strokeWidth={2} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-text-primary text-sm font-semibold truncate">{item.title}</p>
        <p className="text-muted text-xs mt-0.5 line-clamp-2">{item.message}</p>
      </div>
    </div>
  )
}
