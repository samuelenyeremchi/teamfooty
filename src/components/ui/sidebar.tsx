"use client"

// Desktop-only persistent left sidebar — the v2 primary chrome.
// Mobile uses the bottom nav + top chrome rendered by `Navbar` instead
// (see `md:hidden` guards there).
//
// Post-pivot updates (design spec round 2):
//   - User chip: avatar + name + portfolio balance (replaces S0·Founder
//     chip). Bell stays inline; gear → pencil that routes to /settings.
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
  const [portfolio, setPortfolio] = useState<PortfolioSnapshot | null>(null)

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
    <aside
      className="hidden md:flex w-60 flex-shrink-0 border-r border-border-subtle bg-surface-base p-4 pt-5 flex-col gap-6 sticky top-0 h-screen z-30"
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

      {/* User chip — avatar + name + portfolio balance + bell + pencil
          to /settings. Pencil replaces the legacy gear (settings is a
          route now, not a drawer). */}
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
            <div className="text-[13px] font-semibold text-text-primary truncate">{displayName}</div>
            <div className="mono tab text-[11px] mt-0.5 text-primary">
              {portfolio ? formatCurrency(portfolio.total) : "—"}
            </div>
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
  )
}
