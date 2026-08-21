"use client"

// Desktop persistent left rail + mobile right-edge drawer.
//
// Layout (per spec):
//   1. Avatar row — avatar + username (left) + portfolio balance (right)
//   2. Theme segmented control (Appearance)
//   3. Primary nav — Home / Market / Team
//      → desktop only. Mobile bottom-tab bar already covers these,
//        so the drawer hides them after Appearance.
//   4. YOU — Profile / Ranks / Forge
//   5. MORE — Rules / Support (mailto) / Feedback (mailto) / Settings
//   6. Sign out — surfaced at the end of MORE so it's not buried in
//      the viewport bottom.
//
// Account keys is no longer in the sidebar; it lives inside the
// Settings page.

import { usePathname } from "next/navigation"
import { useEffect, useRef } from "react"
import { GuardedLink } from "./guarded-link"
import {
  Home as HomeIcon,
  Store,
  CalendarDays,
  User as UserIcon,
  Trophy,
  Layers,
  BookOpen,
  Phone,
  MessageSquare,
  Settings as SettingsIcon,
  ShoppingBag,
  LogOut,
} from "lucide-react"
import { FootballPitchIcon } from "./icons/football-pitch"
import { cn } from "@/lib/utils"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { formatPoints } from "@/lib/points-display"
import { Button } from "./button"
import { ThemeToggle } from "./theme-toggle"
import { UserAvatar } from "./user-avatar"

// Primary nav (top group on both desktop rail + mobile drawer).
// Cards joined this group post-IA-pivot because asset management
// is a high-frequency action — alongside Home / Market / Team /
// Fixtures, not buried with the account-level YOU group.
const primaryNav: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/",            label: "Home",     Icon: HomeIcon },
  { href: "/marketplace", label: "Market",   Icon: Store },
  { href: "/team",        label: "Team",     Icon: FootballPitchIcon },
  { href: "/cards",       label: "Cards",    Icon: Layers },
  { href: "/fixtures",    label: "Fixtures", Icon: CalendarDays },
]

// YOU group — account-level surfaces. Forge deep-links to
// Forge had a nav entry pointing at /cards?tab=forge. It's gone
// while Forge is closed — a permanent nav item onto a locked
// surface reads as broken. Original note follows:
// /cards?tab=forge (Forge no longer lives on /profile post-IA-
// pivot; it followed Cards out). Profile is the progression hub
// — achievements, streaks, rewards.
const youNav: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/profile",         label: "Profile", Icon: UserIcon },
  { href: "/leaderboard",     label: "Ranks",   Icon: Trophy },
  { href: "/shop",            label: "Shop",    Icon: ShoppingBag },
]

// Support + Feedback open a pre-filled mailto with the user's id +
// display name in the body, so the recipient inbox can tie a thread
// to an account without a round-trip. Full in-app ticketing UX
// (server-stored tickets + inbound email parsing + threaded view in
// /settings) is a Phase 2 once the email pipeline ships — until
// then mailto is the smallest honest version that closes the loop.
const moreNav: {
  href?: string
  label: string
  Icon: React.ComponentType<{ className?: string }>
  mailto?: { to: string; subject: string }
}[] = [
  { href: "/rules",    label: "Rules",    Icon: BookOpen },
  { label: "Support",  Icon: Phone,         mailto: { to: "support@teamfooty.app",  subject: "Support" } },
  { label: "Feedback", Icon: MessageSquare, mailto: { to: "feedback@teamfooty.app", subject: "Feedback" } },
  { href: "/settings", label: "Settings", Icon: SettingsIcon },
]

/** Build a mailto: URL with a body templated to include the user's
 *  id + display name. Both fields are tolerant of nulls — pre-auth
 *  visitors get a placeholder string instead of a broken template. */
function buildMailtoHref(
  to: string,
  subject: string,
  ctx: { userId: string | null; displayName: string | null },
): string {
  const body = [
    "Hi TeamFooty,",
    "",
    "",                                 // user types here
    "",
    "---",
    `User id: ${ctx.userId ?? "(not signed in)"}`,
    ctx.displayName ? `Display name: ${ctx.displayName}` : null,
  ].filter(Boolean).join("\n")
  return `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

interface SidebarBodyProps {
  surface: "desktop" | "mobile"
}

function SidebarBody({ surface }: SidebarBodyProps) {
  const pathname = usePathname()
  const { isAuthenticated, displayName, login, logout } = useAuth()
  const avatarUrl = useAppStore((s) => s.avatarUrl)
  const userId = useAppStore((s) => s.userId)
  const pointsBalance = useAppStore((s) => s.pointsBalance)

  return (
    <>
      {isAuthenticated && (
        // Avatar + display name row doubles as a "go to profile" link
        // (Twitter/X-style header tap). Single points readout on the
        // right — the sidebar is the at-a-glance "is my account
        // alive?" surface, and the closed-loop currency is the
        // primary signal there. Card portfolio + cash live on the
        // profile, where the full three-cell breakdown gets the
        // breathing room it needs.
        <div className="flex items-center gap-2.5 px-1">
          <GuardedLink
            href="/profile"
            className="flex items-center gap-2.5 flex-1 min-w-0 -m-1 p-1 rounded-md hover:bg-foreground/5 transition-colors"
          >
            <UserAvatar src={avatarUrl} name={displayName} size="sm" />
            <span className="text-[13px] font-semibold text-text-primary truncate min-w-0">
              {displayName}
            </span>
          </GuardedLink>
          <span className="mono tab text-[13px] text-primary shrink-0">
            {pointsBalance != null ? formatPoints(pointsBalance, { compact: true }) : "—"}
          </span>
        </div>
      )}

      <ThemeToggle />

      {isAuthenticated && (
        <>
          {/* Primary nav — desktop-only. The mobile bottom tab bar
              already lists Home / Market / Team, so the drawer skips
              them after Appearance. */}
          {surface === "desktop" && (
            <nav className="flex flex-col gap-0.5">
              {primaryNav.map(({ href, label, Icon }) => {
                const active = pathname === href
                return (
                  <GuardedLink
                    key={href}
                    href={href}
                    className={cn(
                      "flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors",
                      active
                        ? "bg-surface-elevated border border-border-subtle text-text-primary"
                        : "text-muted hover:text-text-primary hover:bg-foreground/5 border border-transparent",
                    )}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{label}</span>
                    {active && <span className="ml-auto w-1 h-1 rounded-full bg-primary" />}
                  </GuardedLink>
                )
              })}
            </nav>
          )}

          <div className={cn(surface === "desktop" && "border-t border-border-subtle pt-4")}>
            <div className="eyebrow px-3 mb-1.5">You</div>
            <nav className="flex flex-col gap-0.5">
              {youNav.map(({ href, label, Icon }) => (
                <GuardedLink
                  key={href}
                  href={href}
                  className="flex items-center gap-3 px-3 py-2 rounded-md text-[13px] font-medium text-muted hover:text-text-primary hover:bg-foreground/5 transition-colors"
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                </GuardedLink>
              ))}
            </nav>
          </div>

          <div className="border-t border-border-subtle pt-4">
            <div className="eyebrow px-3 mb-1.5">More</div>
            <nav className="flex flex-col gap-0.5">
              {moreNav.map((item) => {
                const Icon = item.Icon
                if (item.mailto) {
                  // Plain <a> — no GuardedLink, no Next prefetch. The
                  // mailto schema fires the OS mail client; nothing to
                  // route in-app.
                  return (
                    <a
                      key={item.label}
                      href={buildMailtoHref(item.mailto.to, item.mailto.subject, { userId, displayName })}
                      className="flex items-center gap-3 px-3 py-2 rounded-md text-[13px] font-medium text-muted hover:text-text-primary hover:bg-foreground/5 transition-colors"
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </a>
                  )
                }
                return (
                  <GuardedLink
                    key={item.href}
                    href={item.href!}
                    className="flex items-center gap-3 px-3 py-2 rounded-md text-[13px] font-medium text-muted hover:text-text-primary hover:bg-foreground/5 transition-colors"
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </GuardedLink>
                )
              })}
              {/* Sign out — sits at the bottom of the More section so
                  it reads as part of the natural scroll, not as a
                  buried fixed-bottom button. */}
              <button
                type="button"
                onClick={logout}
                className="flex items-center gap-3 px-3 py-2 rounded-md text-[13px] font-semibold text-state-danger hover:bg-state-danger/10 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign out</span>
              </button>
            </nav>
          </div>
        </>
      )}

      {!isAuthenticated && (
        <div className="pt-2">
          <Button size="sm" onClick={login} className="w-full">Sign in</Button>
        </div>
      )}
    </>
  )
}

// Minimum rightward drag (px) before a touch counts as a "swipe to
// close" intent. Anything below this threshold is treated as a tap or
// vertical scroll and the drawer stays open.
const SWIPE_CLOSE_THRESHOLD = 60

export function Sidebar() {
  const pathname = usePathname()
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen)

  // Swipe-to-close gesture state. The drawer slides in from the right
  // edge, so the closing motion is a rightward swipe — start X is
  // recorded on touchstart and compared against the end X on
  // touchend. Vertical scrolling is preserved (we never preventDefault
  // on touchmove and we ignore swipes whose Y delta dominates X).
  const touchStartRef = useRef<{ x: number; y: number } | null>(null)
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0]
    if (!t) return
    touchStartRef.current = { x: t.clientX, y: t.clientY }
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = touchStartRef.current
    touchStartRef.current = null
    if (!start) return
    const end = e.changedTouches[0]
    if (!end) return
    const dx = end.clientX - start.x
    const dy = Math.abs(end.clientY - start.y)
    // Rightward swipe with horizontal dominance only — keeps vertical
    // scrolls inside the drawer (long nav lists) from accidentally
    // closing it.
    if (dx > SWIPE_CLOSE_THRESHOLD && dx > dy * 1.5) {
      setSidebarOpen(false)
    }
  }

  useEffect(() => {
    setSidebarOpen(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  useEffect(() => {
    if (!sidebarOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [sidebarOpen, setSidebarOpen])

  useEffect(() => {
    if (typeof document === "undefined") return
    if (sidebarOpen) {
      const prev = document.body.style.overflow
      document.body.style.overflow = "hidden"
      return () => { document.body.style.overflow = prev }
    }
  }, [sidebarOpen])

  return (
    <>
      {/* Desktop persistent left rail. No wordmark — header chrome
          was scrapped per spec. */}
      <aside
        className="hidden md:flex w-60 flex-shrink-0 border-r border-border-subtle bg-surface-base p-4 pt-5 flex-col gap-5 sticky top-0 h-screen z-30 overflow-y-auto"
        aria-label="Primary"
      >
        <SidebarBody surface="desktop" />
      </aside>

      {/* Mobile right-edge drawer. Close affordances:
            - tap the dim overlay (the untouched left portion of the screen)
            - swipe right anywhere on the drawer body
            - press Escape (keyboard users / external input)
            The dedicated X button has been removed — it ate header space
            and duplicated affordances that already exist. */}
      {sidebarOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-sm"
          onClick={() => setSidebarOpen(false)}
          aria-hidden
        />
      )}
      <aside
        className={cn(
          "md:hidden fixed inset-y-0 right-0 z-50 h-screen flex flex-col gap-5",
          "w-[88vw] max-w-[340px]",
          "bg-surface-base border-l border-border-subtle",
          "transition-transform duration-200",
          "p-4 pt-5 overflow-y-auto",
          sidebarOpen ? "translate-x-0" : "translate-x-full",
        )}
        aria-label="Account menu"
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <SidebarBody surface="mobile" />
      </aside>
    </>
  )
}
