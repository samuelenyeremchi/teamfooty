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
  Users as UsersIcon,
  User as UserIcon,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "./button"
import { NotificationBell } from "./notification-bell"
import { SettingsDrawer } from "./settings-drawer"
import { useAuth } from "@/lib/auth"

// Primary nav order matches the desktop Sidebar's. "You" is last because
// it's the low-frequency "me" destination — Home / Market / Team are
// the daily-use tabs. Icons via Lucide so the whole nav shares one
// stroke weight + visual vocabulary.
const navItems: { href: string; label: string; Icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }[] = [
  { href: "/",            label: "Home",    Icon: HomeIcon },
  { href: "/marketplace", label: "Market",  Icon: Store },
  { href: "/team",        label: "Team",    Icon: UsersIcon },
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

      {/* Mobile bottom tab bar — 90px total (56px interactive + 34px iOS
          safe-area strip at the bottom so the home indicator has room).
          Active tab shows a green dot above the icon, not a text colour
          change alone — matches the v2 iOS spec. `md:hidden` — Sidebar
          replaces this on desktop. */}
      <nav
        aria-label="Mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-border-subtle backdrop-blur-xl"
        style={{
          background: "rgba(11,11,12,0.88)",
          height: 90,
          paddingBottom: 34,
          paddingTop: 8,
        }}
      >
        <div className="flex items-start justify-around h-full">
          {navItems.map(({ href, label, Icon }) => {
            const active = pathname === href
            return (
              <GuardedLink
                key={href}
                href={href}
                className={cn(
                  "relative flex flex-col items-center gap-[3px] flex-1 pt-1 transition-colors",
                  active ? "text-text-primary" : "text-text-quaternary",
                )}
              >
                {/* Indicator dot above the icon — the iOS 26 pattern.
                    Only renders on the active tab so inactive tabs stay
                    quiet. */}
                {active && (
                  <span className="absolute top-1 w-1 h-1 rounded-full bg-primary" />
                )}
                <Icon
                  className="w-[22px] h-[22px]"
                  strokeWidth={active ? 2 : 1.75}
                />
                <span className="text-[10px] font-semibold tracking-[0.04em]">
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
