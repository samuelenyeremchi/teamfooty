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
import { useNowMs } from "@/lib/use-now"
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

/** Notification types that should deep-link to the marketplace instead
 *  of opening the composite modal. The composite is an "inspect this
 *  card" surface; transactional moments (offer received, barter, etc.)
 *  need the marketplace's full action UI. Routing them through the
 *  modal added 3+ taps to the highest-value flows. */
const TRANSACTIONAL_TYPES = new Set([
  "offer_received",
  "offer_accepted",
  "offer_countered",
  "offer_expiring_soon",
  "barter_offer_received",
  "barter_counter_received",
  "barter_update",
])

/** Marketplace tab to land on per transactional notification type. */
function marketplaceTabForType(type: string): "offers" | "barter" {
  return type.startsWith("barter") ? "barter" : "offers"
}

/** Which composite-modal slide each non-transactional notification type
 *  should land on. The modal is now a 4-slide read-only surface
 *  (face / bio / stats / log) — earlier "market" and "barter" slides
 *  are gone, those flows live on /marketplace. */
function slideForType(type: string): "face" | "bio" | "positions" | "key-stats" {
  if (type === "captain_scored" || type === "scoring_update") return "key-stats"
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
  const [notifCard, setNotifCard] = useState<{ card: PlayerCard; slide: "face" | "bio" | "positions" | "key-stats" } | null>(null)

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
    // Transactional notifications skip the modal entirely — the marketplace
    // is where offers / barters get acted on. Routing them through the
    // composite modal added 3+ taps to the highest-value flows.
    if (TRANSACTIONAL_TYPES.has(n.type)) {
      const tab = marketplaceTabForType(n.type)
      const playerQuery = n.data?.playerName
        ? `&q=${encodeURIComponent(n.data.playerName)}`
        : ""
      router.push(`/marketplace?tab=${tab}${playerQuery}`)
      return
    }
    // Reward-queued notifications land on the Rewards tab in Profile,
    // where the user's sealed packs live. The composite modal is for
    // inspecting cards; reward packs aren't cards yet (they're still
    // sealed) so the modal would render nothing useful.
    if (n.type === "reward_queued") {
      router.push("/profile?tab=rewards")
      return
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
    }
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
          {/* Mobile: fixed to the viewport edges so the panel stays on
              screen even when the bell sits inside narrow navbar chrome
              (absolute right-0 from a tiny relative wrapper used to push
              the panel off the left edge). Desktop (sm+): absolute under
              the bell at the previous 360px width. */}
          <div className="fixed left-4 right-4 top-14 sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-[360px] bg-card border border-card-border rounded-lg shadow-2xl z-50 overflow-hidden">
            <NotificationsPanel
              notifications={notifications}
              unreadCount={unreadCount}
              onItemClick={handleClick}
              onMarkAllRead={markAllRead}
            />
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

// ============================================================
// NotificationsPanel — filter tabs + time-grouped list
// ============================================================
//
// Per design spec round 6: bell drawer fills up fast with 6 comps ×
// 8 rounds × settlement / lock / marketplace activity. Adds filter
// tabs (All / Comps / Market / System), TODAY / YESTERDAY / THIS
// WEEK / EARLIER time buckets, auto-archive of >30d entries.

type FilterTab = "all" | "comps" | "market" | "system"

const COMP_TYPES = new Set([
  "settlement_paid",
  "round_lock_approaching",
  "captain_scored",
  "scoring_update",
  "match_starting",
  "reward_queued",
])

const MARKET_TYPES = new Set([
  "trade_sold",
  "trade_bought",
  "offer_received",
  "offer_accepted",
  "offer_countered",
  "offer_expiring_soon",
  "barter_offer_received",
  "barter_counter_received",
  "barter_update",
])

function categorize(type: string): FilterTab {
  if (COMP_TYPES.has(type)) return "comps"
  if (MARKET_TYPES.has(type)) return "market"
  return "system"
}

function bucketAge(createdAtIso: string): "today" | "yesterday" | "thisWeek" | "earlier" | "archived" {
  const ageMs = Date.now() - new Date(createdAtIso).getTime()
  const day = 24 * 60 * 60_000
  if (ageMs < day) return "today"
  if (ageMs < 2 * day) return "yesterday"
  if (ageMs < 7 * day) return "thisWeek"
  if (ageMs < 30 * day) return "earlier"
  return "archived"
}

function NotificationsPanel({
  notifications, unreadCount, onItemClick, onMarkAllRead,
}: {
  notifications: Notification[]
  unreadCount: number
  onItemClick: (n: Notification) => void
  onMarkAllRead: () => void
}) {
  const [tab, setTab] = useState<FilterTab>("all")
  const [showArchived, setShowArchived] = useState(false)

  // Filter by category + archive visibility.
  const filtered = notifications.filter((n) => {
    const bucket = bucketAge(n.created_at)
    if (bucket === "archived" && !showArchived) return false
    if (tab === "all") return true
    return categorize(n.type) === tab
  })

  // Pinning per design spec round 6: round-lock approaching events
  // auto-promote to a sticky pinned section while the lock window is
  // still open. Once locked the event ages back into time grouping.
  // Heuristic: a round_lock_approaching notification within the last
  // 4 hours is "live"; older ones drop off the pinned section.
  // `now` comes from useNowMs (refreshes every 30s) so the pin
  // window auto-expires without a render-time Date.now() call (which
  // React's strict-mode purity rule rejects).
  const PIN_WINDOW_MS = 4 * 60 * 60_000
  const now = useNowMs(60_000)
  const pinnedItems = filtered.filter((n) => {
    if (n.type !== "round_lock_approaching") return false
    return now - new Date(n.created_at).getTime() <= PIN_WINDOW_MS
  })
  const pinnedIds = new Set(pinnedItems.map((n) => n.id))

  // Group remaining (non-pinned) notifications into time buckets,
  // preserving order.
  const buckets = (() => {
    const groups: Record<string, Notification[]> = {
      today: [], yesterday: [], thisWeek: [], earlier: [], archived: [],
    }
    for (const n of filtered) {
      if (pinnedIds.has(n.id)) continue
      groups[bucketAge(n.created_at)].push(n)
    }
    return groups
  })()

  const tabs: { key: FilterTab; label: string; count: number }[] = [
    { key: "all", label: "All", count: notifications.length },
    { key: "comps", label: "Comps", count: notifications.filter((n) => categorize(n.type) === "comps").length },
    { key: "market", label: "Market", count: notifications.filter((n) => categorize(n.type) === "market").length },
    { key: "system", label: "System", count: notifications.filter((n) => categorize(n.type) === "system").length },
  ]

  const archivedCount = notifications.filter((n) => bucketAge(n.created_at) === "archived").length

  return (
    <>
      <div className="px-4 py-3 border-b border-card-border">
        <div className="flex items-center justify-between mb-2.5">
          <h3 className="text-foreground font-bold text-sm">Notifications</h3>
          {unreadCount > 0 && (
            <button onClick={onMarkAllRead} className="text-primary text-xs font-medium hover:underline">
              Mark all read
            </button>
          )}
        </div>
        <div className="flex gap-3 -mb-px">
          {tabs.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                "mono uppercase text-[10px] tracking-[0.06em] font-semibold pb-1.5 border-b-2 transition-colors",
                tab === t.key
                  ? "text-text-primary border-primary"
                  : "text-muted border-transparent hover:text-text-primary",
              )}
            >
              {t.label}
              {t.count > 0 && <span className="ml-1 tab text-[10px] opacity-70">{t.count}</span>}
            </button>
          ))}
        </div>
      </div>
      <div className="max-h-[420px] overflow-y-auto">
        {filtered.length === 0 ? (
          <EmptyState
            icon={<Bell />}
            title="All caught up"
            description="Settlements, offers, and lock reminders will land here."
            size="sm"
          />
        ) : (
          <>
            {pinnedItems.length > 0 && (
              <BucketSection
                label="Pinned · lock approaching"
                items={pinnedItems}
                onItemClick={onItemClick}
                pinned
              />
            )}
            <BucketSection label="Today" items={buckets.today} onItemClick={onItemClick} />
            <BucketSection label="Yesterday" items={buckets.yesterday} onItemClick={onItemClick} />
            <BucketSection label="This week" items={buckets.thisWeek} onItemClick={onItemClick} />
            <BucketSection label="Earlier" items={buckets.earlier} onItemClick={onItemClick} dimmed />
            {showArchived && (
              <BucketSection label="Archived" items={buckets.archived} onItemClick={onItemClick} dimmed />
            )}
            {!showArchived && archivedCount > 0 && (
              <button
                type="button"
                onClick={() => setShowArchived(true)}
                className="w-full text-center px-4 py-3 text-muted text-xs hover:text-text-primary transition-colors border-t border-card-border/50"
              >
                Show archived ({archivedCount}) ↗
              </button>
            )}
          </>
        )}
      </div>
    </>
  )
}

function BucketSection({
  label, items, onItemClick, dimmed, pinned,
}: {
  label: string
  items: Notification[]
  onItemClick: (n: Notification) => void
  dimmed?: boolean
  /** Pinned section gets a brand-tinted band + sticky-on-scroll. */
  pinned?: boolean
}) {
  if (items.length === 0) return null
  return (
    <div className={cn(dimmed && "opacity-70", pinned && "bg-state-warning/5")}>
      <div className={cn(
        "px-4 pt-2.5 pb-1 mono uppercase text-[9px] tracking-[0.14em]",
        pinned
          ? "text-state-warning bg-state-warning/10 sticky top-0 z-[1]"
          : "text-muted bg-surface-elevated/50",
      )}>
        {pinned && "📌 "}{label}
      </div>
      {items.map((n) => (
        <button
          key={n.id}
          onClick={() => onItemClick(n)}
          className={cn(
            "w-full text-left px-4 py-3 border-b border-card-border/50 hover:bg-foreground/5 transition-colors",
            !n.read && "bg-primary/5",
          )}
        >
          <div className="flex items-start gap-2">
            {!n.read && <span className="w-1.5 h-1.5 bg-primary rounded-full mt-1.5 flex-shrink-0" />}
            <div className="flex-1 min-w-0">
              <p className="text-foreground text-sm font-medium">{n.title}</p>
              <p className="text-muted text-xs line-clamp-2">{n.message}</p>
              <p className="text-muted text-[10px] mt-0.5">
                {new Date(n.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
              </p>
            </div>
          </div>
        </button>
      ))}
    </div>
  )
}
