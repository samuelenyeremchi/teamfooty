"use client"

// Persistent left sidebar — single component scaling across breakpoints.
//
// Desktop (md+): always visible as a sticky 240px rail.
// Mobile (md-): hidden by default, opens as a left-edge drawer when
// `sidebarOpen` is set in the Zustand store. The Navbar's avatar tap
// flips that flag.
//
// Post-pivot updates (design spec round 2):
//   - User chip: avatar + name + portfolio balance + S0·Founder chip
//     below name. Bell stays inline; gear → pencil that routes to
//     /settings.
//   - "Account Keys" added under More so the recovery-phrase flow has
//     a deep-link from the sidebar nav.
//   - SettingsDrawer trigger removed — /settings is a full route now.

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
} from "lucide-react"
import { FootballPitchIcon } from "./icons/football-pitch"
import { cn, formatCurrency } from "@/lib/utils"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { Button } from "./button"
import { NotificationBell } from "./notification-bell"
import { UserAvatar } from "./user-avatar"
import { Package as PackageIcon } from "lucide-react"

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

  // Close drawer on route change so navigating doesn't leave it
  // hanging open behind the next page.
  useEffect(() => {
    setSidebarOpen(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  // ESC key closes the drawer (mobile only — desktop sidebar is
  // always visible regardless of state).
  useEffect(() => {
    if (!sidebarOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSidebarOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [sidebarOpen, setSidebarOpen])

  // Pull portfolio for the user-chip balance display. Refreshed when
  // userId flips. Same endpoint the profile page uses; small enough
  // payload that a duplicate fetch is fine.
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
      .catch(() => {
        // Silent — chip falls back to "—" until the fetch lands.
      })
    return () => { cancelled = true }
  }, [userId])

  const isOnSettings = pathname === "/settings" || pathname?.startsWith("/settings/")

  return (
    <>
      {/* Mobile drawer backdrop. Only mounts when the drawer is open;
          tap closes the drawer. md+ renders nothing because the
          sidebar is always visible there. */}
      {sidebarOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/60"
          onClick={() => setSidebarOpen(false)}
          aria-hidden
        />
      )}
      <aside
        className={cn(
          // Desktop: sticky 240px rail, always visible.
          "md:flex md:static md:sticky md:top-0 md:h-screen md:translate-x-0",
          // Mobile: fixed-position drawer; off-screen when sidebarOpen=false.
          "fixed inset-y-0 left-0 z-50 transition-transform duration-200",
          sidebarOpen ? "flex translate-x-0" : "hidden md:flex",
          "w-60 flex-shrink-0 border-r border-border-subtle bg-surface-base p-4 pt-5 flex-col gap-6 z-30",
        )}
        aria-label="Primary"
      >
      {/* Wordmark */}
      <GuardedLink href="/" className="px-2.5 block">
        <div className="flex items-baseline gap-1">
          <span className="font-display text-3xl leading-none text-text-primary">Team</span>
          <span className="font-display text-3xl leading-none text-primary">Footy</span>
        </div>
        <div className="eyebrow mt-1.5">World Cup · 2026</div>
      </GuardedLink>

      {/* Primary nav */}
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

      {/* More section — Ranks / Forge / Rules / Account Keys (new). */}
      <div className="border-t border-border-subtle pt-4">
        <div className="eyebrow px-3 mb-1.5">More</div>
        <nav className="flex flex-col gap-0.5">
          {secondaryNav.map(({ href, label, Icon }) => (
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

      {/* Season Pool widget — brand-tinted gradient. Now references
          test-USDC payouts (post-pivot framing). */}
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

      {/* Persistent claim-pack banner — design spec round 6
          ("Persistent claim-pack prompt"). Renders only for
          signed-in users who haven't claimed; vanishes once
          the pack is claimed. */}
      {isAuthenticated && !hasClaimed && (
        <GuardedLink
          href="/profile"
          className={cn(
            "flex items-center gap-2.5 p-2.5 rounded-md border-2 border-dashed",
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

      {/* User chip — avatar + (name + portfolio inline / S0·Founder
          chip below) + bell + pencil to /settings. Per design spec
          round 2 line 387-388. Pencil replaces the legacy gear
          (settings is a route now, not a drawer). */}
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
    </aside>
    </>
  )
}
