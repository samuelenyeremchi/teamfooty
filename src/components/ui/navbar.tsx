"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useState, useEffect } from "react"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import { ThemeToggle } from "./theme-toggle"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { ConfirmModal } from "./confirm-modal"
import { CompositeCardModal } from "./composite-card-modal"
import type { PlayerCard } from "@/types"

// Primary nav order: Home / Market / Team / Profile. Ranks moved to
// the settings sidebar since leaderboard checks are a much lower-volume
// action than the four main game-loop pages.
const navItems = [
  { href: "/", label: "Home", icon: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" },
  { href: "/marketplace", label: "Market", icon: "M7.5 21L3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" },
  { href: "/team", label: "Team", icon: "M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772" },
  { href: "/profile", label: "Profile", icon: "M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" },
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
      <nav className="fixed top-0 left-0 right-0 z-40 bg-background/80 backdrop-blur-xl border-b border-card-border">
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
                    "px-4 py-2 rounded-lg text-sm font-medium transition-colors",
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
                      <svg className="w-5 h-5 text-muted" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
                      </svg>
                      {unreadCount > 0 && (
                        <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-red-500 rounded-full text-[9px] font-bold text-foreground flex items-center justify-center">
                          {unreadCount > 9 ? "9+" : unreadCount}
                        </span>
                      )}
                    </button>

                    {/* Notification dropdown */}
                    {showNotifications && (
                      <>
                        <div className="fixed inset-0 z-40" onClick={() => setShowNotifications(false)} />
                        <div className="absolute right-0 top-12 w-[calc(100vw-2rem)] sm:w-80 max-w-80 bg-card border border-card-border rounded-2xl shadow-2xl z-50 overflow-hidden">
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
                              <p className="text-muted text-sm text-center py-8">No notifications yet</p>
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
                    <svg className="w-5 h-5 text-muted" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 010 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 010-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                  </button>
                </>
              ) : (
                <Button size="sm" onClick={login}>Sign In</Button>
              )}
            </div>
          </div>
        </div>
      </nav>

      {/* Mobile bottom nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-card/95 backdrop-blur-xl border-t border-card-border">
        <div className="flex items-center justify-around py-2 px-2">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-lg transition-colors min-w-[56px]",
                pathname === item.href ? "text-primary" : "text-muted"
              )}
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d={item.icon} />
              </svg>
              <span className="text-[10px] font-medium">{item.label}</span>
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
              <button onClick={() => setShowSettings(false)} className="text-muted hover:text-foreground" aria-label="Close settings">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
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
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L6.832 19.82a4.5 4.5 0 01-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 011.13-1.897L16.863 4.487z" />
                          </svg>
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
                    {nameStatus && <p className="text-red-400 text-xs">{nameStatus}</p>}
                  </div>
                )}
              </div>

              {/* Appearance */}
              <ThemeToggle />

              {/* Links */}
              <div className="space-y-1">
                <Link href="/profile" onClick={() => setShowSettings(false)} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0" />
                  </svg>
                  My Profile
                </Link>
                <Link href="/leaderboard" onClick={() => setShowSettings(false)} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 18.75h-9m9 0a3 3 0 013 3h-15a3 3 0 013-3m9 0v-3.375c0-.621-.503-1.125-1.125-1.125h-.871M7.5 18.75v-3.375c0-.621.504-1.125 1.125-1.125h.872m5.007 0H9.497" />
                  </svg>
                  Ranks
                </Link>
                <Link href="/profile?tab=forge" onClick={() => setShowSettings(false)} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.362 5.214A8.252 8.252 0 0112 21 8.25 8.25 0 016.038 7.047 8.287 8.287 0 009 9.601a8.983 8.983 0 013.361-6.867 8.21 8.21 0 003 2.48z" />
                  </svg>
                  Card Forge
                </Link>
                <Link href="/rules" onClick={() => setShowSettings(false)} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.331 0 4.47.89 6.042 2.35" />
                  </svg>
                  Rules
                </Link>
              </div>
            </div>

            {/* Sign out at bottom */}
            <div className="px-5 py-4 border-t border-card-border">
              <Button
                variant="outline"
                className="w-full text-red-400 border-red-400/30 hover:bg-red-400/10"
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
