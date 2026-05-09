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
//   5. MORE — Rules / Support (placeholder, Phone icon) / Settings
//   6. Sign out — surfaced at the end of MORE so it's not buried in
//      the viewport bottom.
//
// Account keys is no longer in the sidebar; it lives inside the
// Settings page.

import { usePathname } from "next/navigation"
import { useEffect } from "react"
import { GuardedLink } from "./guarded-link"
import {
  Home as HomeIcon,
  Store,
  CalendarDays,
  User as UserIcon,
  Trophy,
  Flame,
  BookOpen,
  Phone,
  Settings as SettingsIcon,
  X as XIcon,
  LogOut,
} from "lucide-react"
import { FootballPitchIcon } from "./icons/football-pitch"
import { cn, formatCurrency } from "@/lib/utils"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useDrawerPortfolio } from "@/lib/use-drawer-portfolio"
import { Button } from "./button"
import { ThemeToggle } from "./theme-toggle"
import { UserAvatar } from "./user-avatar"

const primaryNav: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/",            label: "Home",     Icon: HomeIcon },
  { href: "/marketplace", label: "Market",   Icon: Store },
  { href: "/team",        label: "Team",     Icon: FootballPitchIcon },
  { href: "/fixtures",    label: "Fixtures", Icon: CalendarDays },
]

const youNav: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/profile",           label: "Profile", Icon: UserIcon },
  { href: "/leaderboard",       label: "Ranks",   Icon: Trophy },
  { href: "/profile?tab=forge", label: "Forge",   Icon: Flame },
]

// Support is a placeholder — the page isn't built yet, so the row
// renders as non-interactive with a "Soon" tag rather than routing.
const moreNav: {
  href?: string
  label: string
  Icon: React.ComponentType<{ className?: string }>
  placeholder?: boolean
}[] = [
  { href: "/rules",    label: "Rules",    Icon: BookOpen },
  { label: "Support",  Icon: Phone, placeholder: true },
  { href: "/settings", label: "Settings", Icon: SettingsIcon },
]

interface SidebarBodyProps {
  surface: "desktop" | "mobile"
}

function SidebarBody({ surface }: SidebarBodyProps) {
  const pathname = usePathname()
  const { isAuthenticated, displayName, login, logout } = useAuth()
  const avatarUrl = useAppStore((s) => s.avatarUrl)
  const portfolio = useDrawerPortfolio()

  return (
    <>
      {isAuthenticated && (
        <div className="flex items-center gap-2.5 px-1">
          <UserAvatar src={avatarUrl} name={displayName} size="sm" />
          <span className="text-[13px] font-semibold text-text-primary truncate flex-1 min-w-0">
            {displayName}
          </span>
          <span className="mono tab text-[13px] text-primary shrink-0">
            {portfolio ? formatCurrency(portfolio.total) : "—"}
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
                if (item.placeholder) {
                  return (
                    <div
                      key={item.label}
                      className="flex items-center gap-3 px-3 py-2 rounded-md text-[13px] font-medium text-muted/50 cursor-default"
                      aria-disabled="true"
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                      <span className="ml-auto mono uppercase text-[9px] tracking-[0.12em] text-muted/60">Soon</span>
                    </div>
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

export function Sidebar() {
  const pathname = usePathname()
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen)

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

      {/* Mobile right-edge drawer. */}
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
      >
        <div className="flex justify-end -mb-2">
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close menu"
            className="w-9 h-9 -mr-1 flex items-center justify-center rounded-md text-muted hover:text-text-primary hover:bg-foreground/5"
          >
            <XIcon className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>
        <SidebarBody surface="mobile" />
      </aside>
    </>
  )
}
