"use client"

// Mobile-only chrome — glass-backed 52px top bar + iOS-style bottom
// tab bar. Desktop uses `Sidebar` instead.
//
// Top bar layout (design spec round 2): wordmark on left, bell +
// avatar on the right. Avatar tap opens the Sidebar as a left-edge
// drawer; settings drawer is gone (route now lives at /settings).

import { usePathname } from "next/navigation"
import { GuardedLink } from "./guarded-link"
import {
  Home as HomeIcon,
  Store,
  User as UserIcon,
} from "lucide-react"
import { FootballPitchIcon } from "./icons/football-pitch"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import { NotificationBell } from "./notification-bell"
import { UserAvatar } from "./user-avatar"
import { HelpButton } from "./help-button"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { helpKeyForPathname } from "@/lib/help-key-for-pathname"

// Primary nav order matches the desktop Sidebar's. "You" is last because
// it's the low-frequency "me" destination — Home / Market / Team are
// the daily-use tabs. Icons via Lucide so the whole nav shares one
// stroke weight + visual vocabulary; FootballPitchIcon is a custom
// inline SVG matching that vocabulary so the Team tab reads as a
// pitch rather than a generic "people" affordance.
const navItems: { href: string; label: string; Icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }[] = [
  { href: "/",            label: "Home",    Icon: HomeIcon },
  { href: "/marketplace", label: "Market",  Icon: Store },
  { href: "/team",        label: "Team",    Icon: FootballPitchIcon },
  { href: "/profile",     label: "You",     Icon: UserIcon },
]

export function Navbar() {
  const pathname = usePathname()
  const { isAuthenticated, login, displayName } = useAuth()
  const avatarUrl = useAppStore((s) => s.avatarUrl)
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen)

  return (
    <>
      {/* Mobile top bar — 52px glass-backed. `md:hidden` because Sidebar
          renders the wordmark + notifications + settings on desktop.
          Uses a raw rgba background with `backdrop-blur-xl` so content
          behind the bar subtly reads through. */}
      <nav
        aria-label="Primary"
        className="md:hidden fixed top-0 left-0 right-0 z-40 border-b border-border-subtle backdrop-blur-xl"
        style={{ background: "rgba(11,11,12,0.72)", height: 52 }}
      >
        <div className="h-full flex items-center justify-between px-4">
          <GuardedLink href="/" className="flex items-baseline gap-px min-w-0">
            {/* Anton wordmark — keep two-tone (white "TEAM", acid "FOOTY"). */}
            <span className="font-display text-[22px] leading-none text-text-primary">Team</span>
            <span className="font-display text-[22px] leading-none text-primary">Footy</span>
          </GuardedLink>

          <div className="flex items-center gap-1">
            {/* Help icon — page-aware. Sits before the bell per spec.
                Renders for signed-out users too so the landing/help
                surface is reachable. */}
            <HelpButton name={helpKeyForPathname(pathname)} size="md" className="px-2" />
            {isAuthenticated ? (
              <>
                <NotificationBell variant="icon" />
                <button
                  onClick={() => setSidebarOpen(true)}
                  aria-label="Open menu"
                  className="w-9 h-9 flex items-center justify-center rounded-[10px] hover:bg-foreground/5 transition-colors"
                >
                  <UserAvatar src={avatarUrl} name={displayName} size="sm" />
                </button>
              </>
            ) : (
              <Button size="sm" onClick={login}>Sign in</Button>
            )}
          </div>
        </div>
      </nav>

      {/* Mobile bottom tab bar — v3 Stadium pattern. Active tab is a
          full-fill acid-on-ink cell, inactive tabs are quiet ink with
          muted icon + mono uppercase label. Hairline dividers between
          tabs match the broadcast scoreboard chrome. */}
      <nav
        aria-label="Mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-border-subtle"
        style={{
          background: "var(--surface-base)",
          height: 90,
          paddingBottom: 34,
          paddingTop: 0,
        }}
      >
        <div className="flex h-[56px]">
          {navItems.map(({ href, label, Icon }) => {
            const active = pathname === href
            return (
              <GuardedLink
                key={href}
                href={href}
                aria-label={`${label}${active ? " · current" : ""}`}
                className={cn(
                  "flex-1 flex flex-col items-center justify-center gap-1 transition-colors",
                  "border-r border-border-subtle last:border-r-0",
                  active
                    ? "bg-primary text-brand-foreground"
                    : "text-text-quaternary hover:text-text-secondary",
                )}
              >
                <Icon className="w-[20px] h-[20px]" strokeWidth={active ? 2.25 : 1.75} />
                <span
                  className="mono uppercase tracking-[0.14em]"
                  style={{ fontSize: 9.5, fontWeight: 800 }}
                >
                  {label}
                </span>
              </GuardedLink>
            )
          })}
        </div>
      </nav>
    </>
  )
}
