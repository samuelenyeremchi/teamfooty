"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useState, useEffect } from "react"
import {
  Bell, Settings as SettingsIcon, X as XIcon,
  Home as HomeIcon, Store, Users as UsersIcon, User as UserIcon,
  Pencil, Trophy, Flame, BookOpen,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import { EmptyState } from "./empty-state"
import { ThemeToggle } from "./theme-toggle"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { ConfirmModal } from "./confirm-modal"
import { CompositeCardModal } from "./composite-card-modal"
import type { PlayerCard } from "@/types"

// Primary nav order: Home / Market / Team / Profile. Ranks moved to
// the settings sidebar since leaderboard checks are a much lower-volume
// action than the four main game-loop pages. Icons via Lucide so the
// whole nav shares a single stroke weight + visual vocabulary.
const navItems: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/",            label: "Home",    Icon: HomeIcon },
  { href: "/marketplace", label: "Market",  Icon: Store },
  { href: "/team",        label: "Team",    Icon: UsersIcon },
  { href: "/profile",     label: "Profile", Icon: UserIcon },
]

interface Notification {
  id: string
  type: string
  title: string
  message: string
  read: boolean
  created_at: string
  /** Structured context set by the notification creators (card_id / player_id / etc.).
   *  Used by the dropdown click handler to deep-link into the composite modal. */
  data?: {
    cardId?: string
    playerId?: string
    playerName?: string
    price?: number
    amount?: number
  } | null
}

/** Which composite-modal slide each notification type should land on. */
function slideForType(type: string): "details" | "offers" | "barter" {
  if (type === "offer_received") return "offers"
  if (type === "offer_accepted") return "details"
  if (type === "barter_update") return "barter"
  return "details"
}

export function Navbar() {
  const pathname = usePathname()
  const router = useRouter()
  const { isAuthenticated, displayName, login, logout } = useAuth()
  const { userId, cards } = useAppStore()
  const authFetch = useAuthFetch()
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [showNotifications, setShowNotifications] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [nameInput, setNameInput] = useState("")
  const [nameStatus, setNameStatus] = useState<string | null>(null)
  const [showSignoutConfirm, setShowSignoutConfirm] = useState(false)
  // Composite modal opened from a notification deep-link
  const [notifCard, setNotifCard] = useState<{ card: PlayerCard; slide: "details" | "offers" | "barter" } | null>(null)

  const unreadCount = notifications.filter((n) => !n.read).length

  // Fetch notifications (auth required)
  useEffect(() => {
    if (!userId) return

    async function fetchNotifs() {
      try {
        const res = await authFetch(`/api/notifications?userId=${userId}`)
        const data = await res.json()
        setNotifications(data.notifications || [])
      } catch {
        // Silently ignore — notifications are non-critical; user sees stale data
      }
    }

    fetchNotifs()
    const interval = setInterval(fetchNotifs, 30000) // Poll every 30s
    return () => clearInterval(interval)
  }, [userId, authFetch])

  const markAllRead = async () => {
    if (!userId) return
    // Must use authFetch — the mark-all-read action requires Privy auth
    // on the server. Plain fetch drops the Authorization header and the
    // server returns 401, so the DB never updates and the UI reverts on
    // the next poll/reload even though the optimistic update flips read
    // to true locally.
    const res = await authFetch("/api/notifications", {
      method: "POST",
      body: JSON.stringify({ action: "mark-all-read", userId }),
    })
    if (res.ok) {
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
    }
  }

  // Click handler for a single notification row. Marks it read, then
  // deep-links to the most useful destination: composite modal if we can
  // resolve the target card in the user's collection, else a filtered
  // marketplace view based on playerId.
  const handleNotifClick = async (n: Notification) => {
    setShowNotifications(false)
    // Mark read (don't block UI on the round trip). Uses authFetch so the
    // server accepts the mutation — plain fetch gets a 401.
    if (!n.read) {
      setNotifications((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)))
      authFetch("/api/notifications", {
        method: "POST",
        body: JSON.stringify({ action: "mark-read", notificationId: n.id, userId }),
      }).catch(() => {})
    }
    // Composite modal for card-scoped notifications the user still owns
    if (n.data?.cardId) {
      const match = cards.find((c) => c.id === n.data?.cardId)
      if (match) {
        setNotifCard({ card: match, slide: slideForType(n.type) })
        return
      }
    }
    // Fallback: filter marketplace by the referenced player
    if (n.data?.playerName) {
      router.push(`/marketplace?q=${encodeURIComponent(n.data.playerName)}`)
      return
    }
    if (n.type === "barter_update") router.push("/marketplace?tab=barter")
  }

  return (
    <>
      {/* Desktop top nav */}
      <nav aria-label="Primary" className="fixed top-0 left-0 right-0 z-40 bg-background/80 backdrop-blur-xl border-b border-card-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between h-16">
            <Link href="/" className="flex items-center gap-2">
              <span className="text-xl font-black text-foreground">
                Team<span className="text-primary">Footy</span>
              </span>
              <span className="hidden sm:inline text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-semibold">
                World Cup 2026
              </span>
            </Link>

            <div className="hidden md:flex items-center gap-1">
              {navItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "px-4 py-2 rounded-md text-sm font-medium transition-colors",
                    pathname === item.href
                      ? "bg-primary/10 text-primary"
                      : "text-muted hover:text-foreground hover:bg-foreground/5"
                  )}
                >
                  {item.label}
                </Link>
              ))}
            </div>

            <div className="flex items-center gap-2">
              {isAuthenticated ? (
                <>
                  {/* Notification bell */}
                  <div className="relative">
                    <button
                      onClick={() => setShowNotifications(!showNotifications)}
                      aria-label={unreadCount > 0 ? `Notifications (${unreadCount} unread)` : "Notifications"}
                      className="relative w-9 h-9 flex items-center justify-center rounded-lg hover:bg-foreground/5 transition-colors"
                    >
                      <Bell className="w-5 h-5 text-muted" strokeWidth={1.75} />
                      {unreadCount > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-state-danger rounded-full text-[9px] font-semibold text-white flex items-center justify-center tabular">
                          {unreadCount > 9 ? "9+" : unreadCount}
                        </span>
                      )}
                    </button>

                    {/* Notification dropdown */}
                    {showNotifications && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setShowNotifications(false)} />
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
                                  onClick={() => handleNotifClick(notif)}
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
                  </div>

                  {/* Settings gear */}
                  <button
                    onClick={() => setShowSettings(true)}
                    aria-label="Settings"
                    className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-foreground/5 transition-colors"
                  >
                    <SettingsIcon className="w-5 h-5 text-muted" strokeWidth={1.75} />
                  </button>
                </>
              ) : (
                <Button size="sm" onClick={login}>Sign in</Button>
              )}
            </div>
          </div>
        </div>
      </nav>

      {/* Mobile bottom nav */}
      <nav aria-label="Mobile" className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-card/95 backdrop-blur-xl border-t border-card-border">
        <div className="flex items-center justify-around py-2 px-2">
          {navItems.map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-lg transition-colors min-w-[56px]",
                pathname === href ? "text-primary" : "text-muted"
              )}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium">{label}</span>
            </Link>
          ))}
        </div>
      </nav>

      {/* Settings sidebar */}
      {showSettings && (
        <>
          <div className="fixed inset-0 z-50 bg-black/60" onClick={() => setShowSettings(false)} />
          <div role="dialog" aria-modal="true" aria-label="Settings" className="fixed top-0 right-0 bottom-0 z-50 w-80 max-w-[85vw] bg-card border-l border-card-border shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
            <div className="flex items-center justify-between px-5 py-4 border-b border-card-border">
              <h2 className="text-foreground font-bold text-lg">Settings</h2>
              <button onClick={() => setShowSettings(false)} className="text-muted hover:text-foreground transition-colors" aria-label="Close settings">
                <XIcon className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
              {/* User info — name sits inline with a pencil button so the
                  edit UI is one tap away without eating permanent real
                  estate. Clicking the pencil expands an input below. */}
              <div>
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-primary/20 rounded-full flex items-center justify-center flex-shrink-0">
                    <span className="text-primary text-lg font-black">{(displayName || "U")[0].toUpperCase()}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-foreground font-bold truncate">{displayName}</p>
                      {!editingName && (
                        <button
                          type="button"
                          onClick={() => { setNameInput(displayName || ""); setEditingName(true) }}
                          aria-label="Edit display name"
                          className="shrink-0 text-muted hover:text-foreground transition-colors p-1 -m-1"
                        >
                          <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>
                    <p className="text-muted text-xs">TeamFooty Player</p>
                  </div>
                </div>

                {editingName && (
                  <div className="mt-3 space-y-2">
                    <input
                      id="settings-name"
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      maxLength={30}
                      autoFocus
                      className="w-full bg-background border border-card-border rounded-xl px-4 py-2.5 text-foreground text-sm focus:outline-none focus:border-primary"
                    />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        className="flex-1"
                        disabled={!nameInput.trim()}
                        onClick={async () => {
                          if (!userId || !nameInput.trim()) return
                          const res = await authFetch("/api/user", {
                            method: "PATCH",
                            body: JSON.stringify({ userId, displayName: nameInput }),
                          })
                          const data = await res.json()
                          if (data.success) {
                            useAppStore.setState({ displayName: data.displayName })
                            setNameStatus(null)
                          } else {
                            setNameStatus(data.error || "Failed")
                          }
                          setEditingName(false)
                        }}
                      >
                        Save
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setEditingName(false)}>Cancel</Button>
                    </div>
                    {nameStatus && <p className="text-state-danger text-xs">{nameStatus}</p>}
                  </div>
                )}
              </div>

              {/* Appearance */}
              <ThemeToggle />

              {/* Links — grouped You / Actions with consistent Lucide
                  iconography at strokeWidth 1.75. */}
              <div className="space-y-1">
                <p className="text-muted text-[11px] font-semibold uppercase tracking-[0.14em] px-3 mb-1">You</p>
                <Link href="/profile" onClick={() => setShowSettings(false)} className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors">
                  <UserIcon className="w-4 h-4" strokeWidth={1.75} />
                  My profile
                </Link>
                <Link href="/leaderboard" onClick={() => setShowSettings(false)} className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors">
                  <Trophy className="w-4 h-4" strokeWidth={1.75} />
                  Ranks
                </Link>
                <p className="text-muted text-[11px] font-semibold uppercase tracking-[0.14em] px-3 mt-4 mb-1">More</p>
                <Link href="/profile?tab=forge" onClick={() => setShowSettings(false)} className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors">
                  <Flame className="w-4 h-4" strokeWidth={1.75} />
                  Card forge
                </Link>
                <Link href="/rules" onClick={() => setShowSettings(false)} className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors">
                  <BookOpen className="w-4 h-4" strokeWidth={1.75} />
                  Rules
                </Link>
              </div>
            </div>

            {/* Sign out at bottom */}
            <div className="px-5 py-4 border-t border-card-border">
              <Button
                variant="outline"
                className="w-full text-state-danger border-red-400/30 hover:bg-red-400/10"
                onClick={() => setShowSignoutConfirm(true)}
              >
                Sign Out
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Sign out confirmation */}
      {showSignoutConfirm && (
        <ConfirmModal
          title="Sign Out"
          message="Are you sure you want to sign out? You'll need to sign back in to access your cards and squad."
          confirmText="Sign Out"
          cancelText="Stay"
          variant="danger"
          onConfirm={() => { setShowSignoutConfirm(false); setShowSettings(false); logout() }}
          onCancel={() => setShowSignoutConfirm(false)}
        />
      )}

      {notifCard && (
        <CompositeCardModal
          card={notifCard.card}
          initialSlide={notifCard.slide}
          onClose={() => setNotifCard(null)}
        />
      )}
    </>
  )
}
