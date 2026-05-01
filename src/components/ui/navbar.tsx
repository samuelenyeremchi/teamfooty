"use client"

// Top-bar chrome — renders on both mobile and desktop, but with
// different layouts:
//   * Mobile (<md): wordmark + help + bell + avatar (avatar opens
//     the right-edge Sidebar drawer).
//   * Desktop (md+): wordmark + inline primary nav (Home/Market/
//     Team/Profile) + help + bell + UserMenu dropdown.
//
// Mobile also gets the iOS-style bottom tab bar with the same
// primary nav. Desktop has no left rail anymore — primary nav lives
// inline in this top bar.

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
import { UserMenu } from "./user-menu"
import { HelpButton } from "./help-button"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { helpKeyForPathname } from "@/lib/help-key-for-pathname"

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
      {/* Top bar — visible on all breakpoints. Glass-backed 52px on
          mobile, 56px on desktop. Mobile shows only quick actions on
          the right; desktop adds inline primary nav between the
          wordmark and the right-side controls. */}
      <nav
        aria-label="Primary"
        className="fixed top-0 left-0 right-0 z-40 border-b border-border-subtle backdrop-blur-xl"
        style={{ background: "rgba(11,11,12,0.72)", height: 52 }}
      >
        <div className="h-full md:h-[56px] flex items-center justify-between px-4 md:px-6 max-w-screen-2xl mx-auto">
          <GuardedLink href="/" className="flex items-baseline gap-px min-w-0">
            <span className="font-display text-[22px] leading-none text-text-primary">Team</span>
            <span className="font-display text-[22px] leading-none text-primary">Footy</span>
          </GuardedLink>

          {/* Desktop primary nav — inline. Hidden on mobile (bottom
              tab bar covers that breakpoint). */}
          <div className="hidden md:flex items-center gap-1 ml-8">
            {navItems.map(({ href, label, Icon }) => {
              const active = pathname === href
              return (
                <GuardedLink
                  key={href}
                  href={href}
                  className={cn(
                    "flex items-center gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors",
                    active
                      ? "text-text-primary bg-foreground/5"
                      : "text-muted hover:text-text-primary hover:bg-foreground/5",
                  )}
                >
                  <Icon className="w-4 h-4" strokeWidth={active ? 2.25 : 1.75} />
                  <span>{label}</span>
                </GuardedLink>
              )
            })}
          </div>

          <div className="flex items-center gap-1 md:ml-auto">
            <HelpButton name={helpKeyForPathname(pathname)} size="md" className="px-2" />
            {isAuthenticated ? (
              <>
                <NotificationBell variant="icon" />
                {/* Mobile: avatar opens the right drawer. Desktop:
                    UserMenu popover handles it. */}
                <button
                  onClick={() => setSidebarOpen(true)}
                  aria-label="Open menu"
                  className="md:hidden w-9 h-9 flex items-center justify-center rounded-[10px] hover:bg-foreground/5 transition-colors"
                >
                  <UserAvatar src={avatarUrl} name={displayName} size="sm" />
                </button>
                <div className="hidden md:block">
                  <UserMenu />
                </div>
              </>
            ) : (
              <Button size="sm" onClick={login}>Sign in</Button>
            )}
          </div>
        </div>
      </nav>

      {/* Mobile bottom tab bar — primary nav for <md only. */}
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
