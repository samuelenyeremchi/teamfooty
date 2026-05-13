"use client"

// Mobile-only chrome — glass-backed 52px top bar + iOS-style bottom
// tab bar. Desktop uses `Sidebar` (the persistent left rail) instead.
//
// Top bar: wordmark on left, help + bell + avatar on the right. Avatar
// tap opens the mobile right-edge drawer (rendered by Sidebar). The
// bottom tab bar carries primary nav (Home / Market / Team / You).

import { usePathname } from "next/navigation"
import { GuardedLink } from "./guarded-link"
import {
  Home as HomeIcon,
  Store,
  CalendarDays,
  Layers,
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

// Mobile bottom-nav tabs. Five-tab cap matches the iOS / Android
// sweet spot — anything beyond five gets cramped. Profile is no
// longer in the bottom nav (post-IA-pivot it lives behind the
// avatar tap → drawer); the slot it freed up is now Cards
// (collection + Forge — your asset-management surface).
const navItems: { href: string; label: string; Icon: React.ComponentType<{ className?: string; strokeWidth?: number }> }[] = [
  { href: "/",            label: "Home",     Icon: HomeIcon },
  { href: "/marketplace", label: "Market",   Icon: Store },
  { href: "/team",        label: "Team",     Icon: FootballPitchIcon },
  { href: "/fixtures",    label: "Fixtures", Icon: CalendarDays },
  { href: "/cards",       label: "Cards",    Icon: Layers },
]

export function Navbar() {
  const pathname = usePathname()
  const { isAuthenticated, login, displayName } = useAuth()
  const avatarUrl = useAppStore((s) => s.avatarUrl)
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen)

  return (
    <>
      <nav
        aria-label="Primary"
        className="md:hidden fixed top-0 left-0 right-0 z-40 border-b border-border-subtle backdrop-blur-xl"
        style={{
          // Tinted glass off the page surface so it stays legible in
          // both themes (dark surfaces + light surfaces) instead of
          // the previous hardcoded near-black tint that broke light.
          background: "color-mix(in srgb, var(--surface-base) 78%, transparent)",
          height: 52,
        }}
      >
        <div className="h-full flex items-center justify-between px-4">
          <GuardedLink href="/" className="flex items-baseline gap-px min-w-0">
            <span className="font-display text-[22px] leading-none text-text-primary">Team</span>
            <span className="font-display text-[22px] leading-none text-primary">Footy</span>
          </GuardedLink>

          <div className="flex items-center gap-1">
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

      <nav
        aria-label="Mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 border-t border-border-subtle"
        style={{
          background: "var(--surface-base)",
          // Tab row is a fixed 56px; the bottom padding tracks the
          // device's safe-area inset so iOS gets a ~34px home-
          // indicator buffer while Android (no inset) renders flush
          // to the screen edge. Previously hardcoded to 90px / 34px,
          // which left a visible dead band on Android.
          height: "calc(56px + env(safe-area-inset-bottom))",
          paddingBottom: "env(safe-area-inset-bottom)",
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
