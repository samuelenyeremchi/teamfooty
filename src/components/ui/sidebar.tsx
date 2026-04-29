"use client"

// Desktop-only persistent left sidebar — the v2 primary chrome.
// Mobile uses the bottom nav + top chrome rendered by `Navbar` instead
// (see `md:hidden` guards there). Sidebar hosts: wordmark, primary nav,
// secondary "More" nav, Season Pool widget, user chip → settings drawer.

import { usePathname } from "next/navigation"
import { useState } from "react"
import { GuardedLink } from "./guarded-link"
import {
  Home as HomeIcon,
  Store,
  User as UserIcon,
  Trophy,
  Flame,
  BookOpen,
  Settings as SettingsIcon,
} from "lucide-react"
import { FootballPitchIcon } from "./icons/football-pitch"
import { cn } from "@/lib/utils"
import { useAuth } from "@/lib/auth"
import { Button } from "./button"
import { NotificationBell } from "./notification-bell"
import { SettingsDrawer } from "./settings-drawer"

const primaryNav: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/",            label: "Home",    Icon: HomeIcon },
  { href: "/marketplace", label: "Market",  Icon: Store },
  { href: "/team",        label: "Team",    Icon: FootballPitchIcon },
  { href: "/profile",     label: "Profile", Icon: UserIcon },
]

const secondaryNav: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/leaderboard",     label: "Ranks",  Icon: Trophy },
  { href: "/profile?tab=forge", label: "Forge", Icon: Flame },
  { href: "/rules",           label: "Rules", Icon: BookOpen },
]

export function Sidebar() {
  const pathname = usePathname()
  const { isAuthenticated, displayName, login } = useAuth()
  const [settingsOpen, setSettingsOpen] = useState(false)

  return (
    <>
      <aside
        className="hidden md:flex w-60 flex-shrink-0 border-r border-border-subtle bg-surface-base p-4 pt-5 flex-col gap-6 sticky top-0 h-screen z-30"
        aria-label="Primary"
      >
        {/* Wordmark — serif "Team Footy" with the green half and the
            eyebrow WC · 2026 hairline underneath. Guarded so a dirty
            team builder can intercept. */}
        <GuardedLink href="/" className="px-2.5 block">
          {/* v3 Stadium wordmark — Anton ALL-CAPS, two-tone (white "TEAM",
              acid "FOOTY"). Gap kept tight so it reads as one mark. */}
          <div className="flex items-baseline gap-1">
            <span className="font-display text-3xl leading-none text-text-primary">Team</span>
            <span className="font-display text-3xl leading-none text-primary">Footy</span>
          </div>
          <div className="eyebrow mt-1.5">World Cup · 2026</div>
        </GuardedLink>

        {/* Primary nav — Home / Market / Team / Profile. Active row gets
            a surface-elevated background + hairline border + green dot
            on the right; inactive rows are muted text on transparent.
            Uses GuardedLink so dirty in-page state (team builder with
            unsaved changes) can intercept and prompt. */}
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

        {/* Secondary "More" section — divider + same row pattern, smaller
            and always muted. These pages are lower-volume than the four
            primary ones and don't need the active highlight treatment. */}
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

        {/* Season Pool widget — brand-tinted gradient, serif value, the
            ground-truth disclosure that S0 pays in cards. Uses brand
            tokens so the acid-lime palette picks up automatically. */}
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
            Cash payouts launch S26/27. Season Zero pays in packs + Elite cards.
          </p>
        </div>

        {/* User chip — avatar + name + rank/points, with a settings gear
            on the right. Signed-out users see a sign-in button instead. */}
        {isAuthenticated ? (
          <div className="flex items-center gap-2.5 p-2.5 rounded-md border border-border-subtle">
            <div className="w-8 h-8 rounded-full flex items-center justify-center text-brand-foreground font-bold text-xs"
              style={{ background: "linear-gradient(135deg, var(--brand), var(--brand-emphasis))" }}
            >
              {(displayName || "U")[0].toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-semibold text-text-primary truncate">{displayName}</div>
              <span
                className="mono text-[10px] tracking-[0.04em] px-1.5 py-0.5 rounded-full inline-block mt-0.5"
                style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
              >
                S0 · Founder
              </span>
            </div>
            <NotificationBell variant="icon" />
            <button
              onClick={() => setSettingsOpen(true)}
              aria-label="Settings"
              className="text-muted hover:text-text-primary transition-colors"
            >
              <SettingsIcon className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <Button size="sm" onClick={login} className="w-full">Sign in</Button>
        )}
      </aside>

      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  )
}
