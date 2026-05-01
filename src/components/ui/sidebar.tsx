"use client"

// Sidebar — mobile-first.
//
// Mobile (default): full-screen drawer triggered by the avatar tap
// in the Navbar top chrome. Slides in from the left with a backdrop;
// big touch targets (48px rows) and a prominent close so users can
// dismiss with one thumb.
//
// Desktop (md+): collapses to the persistent 240px rail. Same
// structure as the mobile drawer, sized down — wordmark, primary
// nav, More section, Season Pool widget, claim-pack banner, user
// chip with avatar + portfolio + bell + pencil.

import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"
import { GuardedLink } from "./guarded-link"
import {
  Home as HomeIcon,
  Store,
  User as UserIcon,
  Trophy,
  Flame,
  BookOpen,
  Pencil,
  Key,
  X as XIcon,
  Package as PackageIcon,
} from "lucide-react"
import { FootballPitchIcon } from "./icons/football-pitch"
import { cn, formatCurrency } from "@/lib/utils"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { Button } from "./button"
import { NotificationBell } from "./notification-bell"
import { UserAvatar } from "./user-avatar"
import { HelpButton } from "./help-button"
import { helpKeyForPathname } from "@/lib/help-key-for-pathname"

const primaryNav: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/",            label: "Home",    Icon: HomeIcon },
  { href: "/marketplace", label: "Market",  Icon: Store },
  { href: "/team",        label: "Team",    Icon: FootballPitchIcon },
  { href: "/profile",     label: "Profile", Icon: UserIcon },
]

const secondaryNav: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/leaderboard",       label: "Ranks",        Icon: Trophy },
  { href: "/profile?tab=forge", label: "Forge",        Icon: Flame },
  { href: "/rules",             label: "Rules",        Icon: BookOpen },
  { href: "/settings/keys",     label: "Account keys", Icon: Key },
]

interface PortfolioSnapshot {
  cardsFloor: number
  cash: number
  total: number
}

export function Sidebar() {
  const pathname = usePathname()
  const { isAuthenticated, displayName, login } = useAuth()
  const avatarUrl = useAppStore((s) => s.avatarUrl)
  const userId = useAppStore((s) => s.userId)
  const hasClaimed = useAppStore((s) => s.hasClaimed)
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen)
  const [portfolio, setPortfolio] = useState<PortfolioSnapshot | null>(null)

  // Close drawer on route change.
  useEffect(() => {
    setSidebarOpen(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  // ESC closes the mobile drawer.
  useEffect(() => {
    if (!sidebarOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [sidebarOpen, setSidebarOpen])

  // Lock body scroll while the mobile drawer is open.
  useEffect(() => {
    if (typeof document === "undefined") return
    if (sidebarOpen) {
      const prev = document.body.style.overflow
      document.body.style.overflow = "hidden"
      return () => { document.body.style.overflow = prev }
    }
  }, [sidebarOpen])

  useEffect(() => {
    if (!userId) {
      setPortfolio(null)
      return
    }
    let cancelled = false
    fetch(`/api/portfolio?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: PortfolioSnapshot) => {
        if (!cancelled) setPortfolio(d)
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [userId])

  const isOnSettings = pathname === "/settings" || pathname?.startsWith("/settings/")

  return (
    <>
      {/* Mobile drawer backdrop. */}
      {sidebarOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-sm"
          onClick={() => setSidebarOpen(false)}
          aria-hidden
        />
      )}

      <aside
        className={cn(
          // Mobile drawer (default): fixed left edge, ~88vw width,
          // h-screen, slides in with transform when sidebarOpen.
          "fixed inset-y-0 left-0 z-50 h-screen flex flex-col",
          "w-[88vw] max-w-[320px]",
          "bg-surface-base border-r border-border-subtle",
          "transition-transform duration-200",
          sidebarOpen ? "translate-x-0" : "-translate-x-full",
          // Desktop: static 240px rail; sticky to viewport top; always
          // visible regardless of sidebarOpen state.
          "md:sticky md:top-0 md:z-30 md:translate-x-0 md:w-60 md:max-w-none md:flex",
        )}
        aria-label="Primary"
      >
        {/* Mobile-only header — wordmark + close button. Big touch
            targets per mobile-first redesign; the close button is
            48px so it's easy to hit one-handed. Desktop hides this
            row (the wordmark moves into the body block below). */}
        <div className="flex md:hidden items-center justify-between px-4 pt-4 pb-3 border-b border-border-subtle">
          <GuardedLink href="/" className="flex items-baseline gap-1">
            <span className="font-display text-2xl leading-none text-text-primary">Team</span>
            <span className="font-display text-2xl leading-none text-primary">Footy</span>
          </GuardedLink>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close menu"
            className="w-11 h-11 -mr-2 flex items-center justify-center rounded-md text-muted hover:text-text-primary hover:bg-foreground/5"
          >
            <XIcon className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>

        {/* Scrollable body — contains everything between the mobile
            header (or desktop wordmark) and the user chip. */}
        <div className="flex-1 overflow-y-auto px-4 pt-4 md:pt-5 pb-4 flex flex-col gap-5">
          {/* Wordmark — desktop only (mobile shows it in the header
              above with the close button). */}
          <GuardedLink href="/" className="hidden md:block px-2.5">
            <div className="flex items-baseline gap-1">
              <span className="font-display text-3xl leading-none text-text-primary">Team</span>
              <span className="font-display text-3xl leading-none text-primary">Footy</span>
            </div>
            <div className="eyebrow mt-1.5">World Cup · 2026</div>
          </GuardedLink>

          {/* Primary nav — Home / Market / Team / Profile. Mobile uses
              48px row height for one-handed taps; desktop tightens to
              ~40px. Active row gets surface-elevated bg + green dot. */}
          <nav className="flex flex-col gap-1">
            {primaryNav.map(({ href, label, Icon }) => {
              const active = pathname === href
              return (
                <GuardedLink
                  key={href}
                  href={href}
                  className={cn(
                    "flex items-center gap-3 px-3 py-3 md:py-2.5 rounded-md text-base md:text-sm font-medium transition-colors",
                    active
                      ? "bg-surface-elevated border border-border-subtle text-text-primary"
                      : "text-muted hover:text-text-primary hover:bg-foreground/5 border border-transparent",
                  )}
                >
                  <Icon className="w-5 h-5 md:w-4 md:h-4" />
                  <span>{label}</span>
                  {active && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-primary" />}
                </GuardedLink>
              )
            })}
          </nav>

          {/* More — secondary destinations. Same row pattern, smaller. */}
          <div className="border-t border-border-subtle pt-4">
            <div className="eyebrow px-3 mb-2">More</div>
            <nav className="flex flex-col gap-1">
              {secondaryNav.map(({ href, label, Icon }) => (
                <GuardedLink
                  key={href}
                  href={href}
                  className="flex items-center gap-3 px-3 py-2.5 md:py-2 rounded-md text-sm md:text-[13px] font-medium text-muted hover:text-text-primary hover:bg-foreground/5 transition-colors"
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                </GuardedLink>
              ))}
            </nav>
          </div>

          {/* Season Pool widget */}
          <div
            className="mt-auto p-3.5 rounded-md border"
            style={{
              background: "linear-gradient(180deg, var(--brand-soft) 0%, transparent 100%)",
              borderColor: "var(--brand-soft)",
            }}
          >
            <div className="eyebrow eyebrow-acid">Season Pool</div>
            <div className="serif tab text-3xl leading-none mt-1 text-text-primary">
              $24,890
            </div>
            <p className="text-[11px] text-muted mt-1.5 leading-snug">
              Test-USDC payouts during WC. Real cash launches Season 26/27.
            </p>
          </div>

          {/* Persistent claim-pack banner — only when signed in + not yet claimed. */}
          {isAuthenticated && !hasClaimed && (
            <GuardedLink
              href="/profile"
              className={cn(
                "flex items-center gap-2.5 p-3 rounded-md border-2 border-dashed",
                "border-state-warning/50 bg-state-warning/10",
                "hover:bg-state-warning/15 transition-colors",
              )}
            >
              <PackageIcon className="w-4 h-4 text-state-warning shrink-0" strokeWidth={2} />
              <div className="flex-1 min-w-0">
                <div className="mono uppercase text-[10px] tracking-[0.06em] font-semibold text-state-warning">
                  Claim your free pack
                </div>
                <div className="text-[11px] text-muted truncate">11 cards · one per user</div>
              </div>
            </GuardedLink>
          )}
        </div>

        {/* User chip — pinned to the bottom. On mobile it sits above
            the system gesture bar; on desktop it's the last item in
            the sticky rail. Same shape as the spec drawing:
            avatar | name + portfolio inline / S0·Founder below |
            help | bell | pencil. */}
        <div className="border-t border-border-subtle p-3">
          {isAuthenticated ? (
            <div
              className={cn(
                "flex items-center gap-2.5 p-2.5 rounded-md border transition-colors",
                isOnSettings
                  ? "border-primary/40 bg-primary/5"
                  : "border-border-subtle",
              )}
            >
              <UserAvatar src={avatarUrl} name={displayName} size="sm" />
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-[13px] font-semibold text-text-primary truncate flex-1">{displayName}</span>
                  <span className="mono tab text-[11px] text-primary shrink-0">
                    {portfolio ? formatCurrency(portfolio.total) : "—"}
                  </span>
                </div>
                <span
                  className="mono text-[10px] tracking-[0.04em] px-1.5 py-0.5 rounded-full inline-block mt-1"
                  style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                >
                  S0 · Founder
                </span>
              </div>
              <HelpButton name={helpKeyForPathname(pathname)} size="sm" className="px-1" />
              <NotificationBell variant="icon" />
              <GuardedLink
                href="/settings"
                aria-label="Settings"
                className="text-muted hover:text-text-primary transition-colors"
              >
                <Pencil className="w-4 h-4" strokeWidth={1.75} />
              </GuardedLink>
            </div>
          ) : (
            <Button size="sm" onClick={login} className="w-full">Sign in</Button>
          )}
        </div>
      </aside>
    </>
  )
}
