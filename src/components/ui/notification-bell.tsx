"use client"

// Self-contained notifications bell + dropdown. Used by both the
// mobile-only Navbar and the desktop Sidebar in v2. Each mount owns its
// own polling; at any screen size only one bell renders at a time
// (mobile navbar vs. desktop sidebar are media-query exclusive) so the
// 30s poll isn't doubled up.

import { useRouter } from "next/navigation"
import { useCallback, useEffect, useState } from "react"
import { Bell } from "lucide-react"
import { cn } from "@/lib/utils"
import { EmptyState } from "./empty-state"
import { CompositeCardModal } from "./composite-card-modal"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import type { PlayerCard } from "@/types"

interface Notification {
  id: string
  type: string
  title: string
  message: string
  read: boolean
  created_at: string
  /** Structured context set by the notification creators — used by the
   *  click handler to deep-link into the composite modal. */
  data?: {
    cardId?: string
    playerId?: string
    playerName?: string
    price?: number
    amount?: number
  } | null
}

/** Which composite-modal slide each notification type should land on. */
function slideForType(type: string): "face" | "stats" | "market" | "barter" {
  if (type === "offer_received") return "market"
  if (type === "offer_accepted") return "market"
  if (type === "barter_update") return "barter"
  return "face"
}

interface NotificationBellProps {
  /** Visual variant: `icon` = just the bell (mobile nav chrome),
   *  `chip` = bell + unread count inside a bordered button (sidebar). */
  variant?: "icon" | "chip"
  className?: string
}

export function NotificationBell({ variant = "icon", className }: NotificationBellProps) {
  const router = useRouter()
  const { userId, cards } = useAppStore()
  const authFetch = useAuthFetch()
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [open, setOpen] = useState(false)
  const [notifCard, setNotifCard] = useState<{ card: PlayerCard; slide: "face" | "stats" | "market" | "barter" } | null>(null)

  const unreadCount = notifications.filter((n) => !n.read).length

  useEffect(() => {
    if (!userId) return
    let cancelled = false

    async function fetchNotifs() {
      try {
        const res = await authFetch(`/api/notifications?userId=${userId}`)
        const data = await res.json()
        if (!cancelled) setNotifications(data.notifications || [])
      } catch {
        // Notifications are non-critical; user sees stale data on failure.
      }
    }

    fetchNotifs()
    const interval = setInterval(fetchNotifs, 30000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [userId, authFetch])

  const markAllRead = useCallback(async () => {
    if (!userId) return
    // Must use authFetch — plain fetch drops the Authorization header
    // and the server returns 401, so the DB never updates and the UI
    // reverts on the next poll.
    const res = await authFetch("/api/notifications", {
      method: "POST",
      body: JSON.stringify({ action: "mark-all-read", userId }),
    })
    if (res.ok) {
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
    }
  }, [authFetch, userId])

  const handleClick = useCallback(async (n: Notification) => {
    setOpen(false)
    if (!n.read) {
      setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)))
      authFetch("/api/notifications", {
        method: "POST",
        body: JSON.stringify({ action: "mark-read", notificationId: n.id, userId }),
      }).catch(() => {})
    }
    if (n.data?.cardId) {
      const match = cards.find((c) => c.id === n.data?.cardId)
      if (match) {
        setNotifCard({ card: match, slide: slideForType(n.type) })
        return
      }
    }
    if (n.data?.playerName) {
      router.push(`/marketplace?q=${encodeURIComponent(n.data.playerName)}`)
      return
    }
    if (n.type === "barter_update") router.push("/marketplace?tab=barter")
  }, [authFetch, cards, router, userId])

  const badge = unreadCount > 0 && (
    <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-state-danger rounded-full text-[9px] font-semibold text-white flex items-center justify-center tab">
      {unreadCount > 9 ? "9+" : unreadCount}
    </span>
  )

  const triggerClass = variant === "icon"
    ? "relative w-9 h-9 flex items-center justify-center rounded-lg hover:bg-foreground/5 transition-colors"
    : "relative flex items-center gap-2 px-3 h-9 rounded-md border border-border-subtle hover:border-border-soft hover:bg-surface-elevated transition-colors text-sm"

  return (
    <div className={cn("relative", className)}>
      <button
        onClick={() => setOpen(!open)}
        aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
        className={triggerClass}
      >
        <Bell className="w-5 h-5 text-muted" strokeWidth={1.75} />
        {variant === "chip" && unreadCount > 0 && (
          <span className="mono tab text-xs text-text-primary">{unreadCount}</span>
        )}
        {variant === "icon" && badge}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-12 w-[calc(100vw-2rem)] sm:w-80 max-w-80 bg-card border border-card-border rounded-lg shadow-2xl z-50 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-card-border">
              <h3 className="text-foreground font-bold text-sm">Notifications</h3>
              {unreadCount > 0 && (
                <button onClick={markAllRead} className="text-primary text-xs font-medium hover:underline">
                  Mark all read
                </button>
              )}
            </div>
            <div className="max-h-80 overflow-y-auto">
              {notifications.length === 0 ? (
                <EmptyState
                  icon={<Bell />}
                  title="All caught up"
                  description="We'll ping you when your captain scores, an offer lands, or a barter moves."
                  size="sm"
                />
              ) : (
                notifications.slice(0, 20).map((notif) => (
                  <button
                    key={notif.id}
                    onClick={() => handleClick(notif)}
                    className={cn(
                      "w-full text-left px-4 py-3 border-b border-card-border/50 hover:bg-foreground/5 transition-colors",
                      !notif.read && "bg-primary/5",
                    )}
                  >
                    <div className="flex items-start gap-2">
                      {!notif.read && <span className="w-1.5 h-1.5 bg-primary rounded-full mt-1.5 flex-shrink-0" />}
                      <div className="flex-1 min-w-0">
                        <p className="text-foreground text-sm font-medium">{notif.title}</p>
                        <p className="text-muted text-xs truncate">{notif.message}</p>
                        <p className="text-muted text-[10px] mt-0.5">
                          {new Date(notif.created_at).toLocaleDateString()}
                        </p>
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {notifCard && (
        <CompositeCardModal
          card={notifCard.card}
          initialSlide={notifCard.slide}
          onClose={() => setNotifCard(null)}
        />
      )}
    </div>
  )
}
