"use client"

// Desktop persistent left rail + mobile right-edge drawer.
//
// Layout (per spec):
//   1. Avatar row — avatar + username (left) + portfolio balance (right)
//   2. Theme segmented control
//   3. Primary nav — Home / Market / Team (unlabeled; bottom mobile
//      tab bar still mirrors these on mobile)
//   4. YOU — Profile / Ranks / Forge
//   5. MORE — Rules / Support (placeholder) / Settings
//   6. Sign in / out
//
// Account keys is no longer in the sidebar; it lives inside the
// Settings page.

import { usePathname } from "next/navigation"
import { useEffect } from "react"
import { GuardedLink } from "./guarded-link"
import {
  Home as HomeIcon,
  Store,
  User as UserIcon,
  Trophy,
  Flame,
  BookOpen,
  LifeBuoy,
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
  { href: "/",            label: "Home",   Icon: HomeIcon },
  { href: "/marketplace", label: "Market", Icon: Store },
  { href: "/team",        label: "Team",   Icon: FootballPitchIcon },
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
  { label: "Support",  Icon: LifeBuoy, placeholder: true },
  { href: "/settings", label: "Settings", Icon: SettingsIcon },
]

export function Sidebar() {
  const pathname = usePathname()
  const { isAuthenticated, displayName, login, logout } = useAuth()
  const avatarUrl = useAppStore((s) => s.avatarUrl)
  const sidebarOpen = useAppStore((s) => s.sidebarOpen)
  const setSidebarOpen = useAppStore((s) => s.setSidebarOpen)
  const portfolio = useDrawerPortfolio()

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

  // Body — shared between desktop rail and mobile drawer. Pulls the
  // entire post-pivot stack (avatar row → theme → primary → YOU →
  // MORE → sign in/out) so both surfaces render the same content.
  const body = (
    <>
      {isAuthenticated ? (
        <div className="flex items-center gap-2.5 px-1">
          <UserAvatar src={avatarUrl} name={displayName} size="sm" />
          <span className="text-[13px] font-semibold text-text-primary truncate flex-1 min-w-0">
            {displayName}
          </span>
          <span className="mono tab text-[13px] text-primary shrink-0">
            {portfolio ? formatCurrency(portfolio.total) : "—"}
          </span>
        </div>
      ) : null}

      <ThemeToggle />

      {isAuthenticated && (
        <>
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

          <div className="border-t border-border-subtle pt-4">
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
            </nav>
          </div>
        </>
      )}

      <div className="mt-auto pt-4">
        {isAuthenticated ? (
          <button
            type="button"
            onClick={logout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-md border border-state-danger/30 text-state-danger text-sm font-semibold hover:bg-state-danger/10 transition-colors"
          >
            <LogOut className="w-4 h-4" strokeWidth={2} />
            Sign out
          </button>
        ) : (
          <Button size="sm" onClick={login} className="w-full">Sign in</Button>
        )}
      </div>
    </>
  )

  return (
    <>
      {/* Desktop persistent left rail. */}
      <aside
        className="hidden md:flex w-60 flex-shrink-0 border-r border-border-subtle bg-surface-base p-4 pt-5 flex-col gap-5 sticky top-0 h-screen z-30"
        aria-label="Primary"
      >
        <GuardedLink href="/" className="px-1 block">
          <div className="flex items-baseline gap-1">
            <span className="font-display text-3xl leading-none text-text-primary">Team</span>
            <span className="font-display text-3xl leading-none text-primary">Footy</span>
          </div>
          <div className="eyebrow mt-1.5">World Cup · 2026</div>
        </GuardedLink>
        {body}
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
          "p-4 pt-5",
          sidebarOpen ? "translate-x-0" : "translate-x-full",
        )}
        aria-label="Account menu"
      >
        <div className="flex items-center justify-between">
          <GuardedLink href="/" className="block">
            <div className="flex items-baseline gap-1">
              <span className="font-display text-2xl leading-none text-text-primary">Team</span>
              <span className="font-display text-2xl leading-none text-primary">Footy</span>
            </div>
          </GuardedLink>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close menu"
            className="w-9 h-9 -mr-1 flex items-center justify-center rounded-md text-muted hover:text-text-primary hover:bg-foreground/5"
          >
            <XIcon className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>
        {body}
      </aside>
    </>
  )
}
