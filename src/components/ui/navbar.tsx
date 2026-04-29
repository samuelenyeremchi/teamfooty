"use client"

// Mobile-only chrome — glass-backed 52px top bar + iOS-style bottom
// tab bar. Desktop uses `Sidebar` instead; both variants share
// `NotificationBell` and `SettingsDrawer` so the polling/drawer logic
// lives in one place.

import { usePathname } from "next/navigation"
import { useState } from "react"
import { GuardedLink } from "./guarded-link"
import {
  Settings as SettingsIcon,
  Home as HomeIcon,
  Store,
  User as UserIcon,
} from "lucide-react"
import { FootballPitchIcon } from "./icons/football-pitch"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import { NotificationBell } from "./notification-bell"
import { SettingsDrawer } from "./settings-drawer"
import { useAuth } from "@/lib/auth"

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
  const { isAuthenticated, login } = useAuth()
  const [settingsOpen, setSettingsOpen] = useState(false)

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
            {isAuthenticated ? (
              <>
                <NotificationBell variant="icon" />
                <button
                  onClick={() => setSettingsOpen(true)}
                  aria-label="Settings"
                  className="w-9 h-9 flex items-center justify-center rounded-[10px] hover:bg-foreground/5 transition-colors"
                >
                  <SettingsIcon className="w-[19px] h-[19px] text-text-secondary" strokeWidth={1.75} />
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

      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  )
}
