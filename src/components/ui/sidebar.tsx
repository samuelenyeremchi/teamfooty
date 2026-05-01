"use client"

// Pre-pivot left rail with 5 additive tweaks from the post-pivot
// design spec:
//   1. Bottom-of-rail gear icon → pencil that opens /settings (the
//      separate route — no more drawer).
//   2. Portfolio balance shown beside the username.
//   3. "Account keys" added to the More section (links to
//      /settings/keys, the seed-phrase / wallet address page).
//   4. Season Pool widget removed (lives elsewhere now).
//   5. A lean mobile drawer renders the same secondary content
//      (username + portfolio + More + sign out) without primary nav,
//      since the mobile bottom tab bar already covers Home / Market /
//      Team / Profile. Mobile drawer toggled by avatar tap in Navbar.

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
  Pencil,
  Key,
  X as XIcon,
  LogOut,
} from "lucide-react"
import { FootballPitchIcon } from "./icons/football-pitch"
import { cn, formatCurrency } from "@/lib/utils"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useDrawerPortfolio } from "@/lib/use-drawer-portfolio"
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

  return (
    <>
      {/* ================= Desktop: persistent left rail =================
          Same shell as pre-pivot — `hidden md:flex w-60`. Mobile renders
          its own chrome via Navbar (top bar + bottom tab bar) and the
          drawer below. */}
      <aside
        className="hidden md:flex w-60 flex-shrink-0 border-r border-border-subtle bg-surface-base p-4 pt-5 flex-col gap-6 sticky top-0 h-screen z-30"
        aria-label="Primary"
      >
        <GuardedLink href="/" className="px-2.5 block">
          <div className="flex items-baseline gap-1">
            <span className="font-display text-3xl leading-none text-text-primary">Team</span>
            <span className="font-display text-3xl leading-none text-primary">Footy</span>
          </div>
          <div className="eyebrow mt-1.5">World Cup · 2026</div>
        </GuardedLink>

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

        {/* User chip — avatar + name + portfolio chip beside the
            username, S0 chip below, bell + pencil-edit on the right.
            Pencil routes to /settings (replacing the old gear that
            opened a drawer). */}
        {isAuthenticated ? (
          <div className="mt-auto flex items-center gap-2.5 p-2.5 rounded-md border border-border-subtle">
            <UserAvatar src={avatarUrl} name={displayName} size="sm" />
            <div className="flex-1 min-w-0">
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-[13px] font-semibold text-text-primary truncate">{displayName}</div>
                <span className="mono tab text-[11px] text-primary shrink-0">
                  {portfolio ? formatCurrency(portfolio.total) : "—"}
                </span>
              </div>
              <span
                className="mono text-[10px] tracking-[0.04em] px-1.5 py-0.5 rounded-full inline-block mt-0.5"
                style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
              >
                S0 · Founder
              </span>
            </div>
            <NotificationBell variant="icon" />
            <GuardedLink
              href="/settings"
              aria-label="Edit profile"
              className="text-muted hover:text-text-primary transition-colors"
            >
              <Pencil className="w-4 h-4" strokeWidth={1.75} />
            </GuardedLink>
          </div>
        ) : (
          <div className="mt-auto">
            <Button size="sm" onClick={login} className="w-full">Sign in</Button>
          </div>
        )}
      </aside>

      {/* ================= Mobile: lean right-edge drawer =================
          No primary nav — bottom tab bar already covers Home / Market /
          Team / Profile. This drawer carries the same secondary chrome
          as the desktop rail (More + user actions) so the avatar-tap
          on mobile reaches the same destinations. */}
      {sidebarOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-sm"
          onClick={() => setSidebarOpen(false)}
          aria-hidden
        />
      )}
      <aside
        className={cn(
          "md:hidden fixed inset-y-0 right-0 z-50 h-screen flex flex-col",
          "w-[88vw] max-w-[340px]",
          "bg-surface-base border-l border-border-subtle",
          "transition-transform duration-200",
          sidebarOpen ? "translate-x-0" : "translate-x-full",
        )}
        aria-label="Account menu"
      >
        <div className="flex items-center justify-between px-4 pt-4 pb-3 border-b border-border-subtle">
          <UserAvatar src={avatarUrl} name={displayName} size="md" />
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close menu"
            className="w-11 h-11 -mr-2 flex items-center justify-center rounded-md text-muted hover:text-text-primary hover:bg-foreground/5"
          >
            <XIcon className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-4 flex flex-col gap-5">
          {isAuthenticated ? (
            <>
              <div>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-base font-semibold text-text-primary truncate flex-1">
                    {displayName}
                  </span>
                  <span className="mono tab text-sm text-primary shrink-0">
                    {portfolio ? formatCurrency(portfolio.total) : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 mt-1.5">
                  <span
                    className="mono text-[10px] tracking-[0.04em] px-1.5 py-0.5 rounded-full"
                    style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                  >
                    S0 · Founder
                  </span>
                  <GuardedLink
                    href="/settings"
                    aria-label="Edit profile"
                    className="inline-flex items-center gap-1.5 mono uppercase text-[10px] tracking-[0.06em] font-semibold text-muted hover:text-text-primary transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Edit
                  </GuardedLink>
                </div>
              </div>

              <div className="border-t border-border-subtle pt-4">
                <div className="eyebrow px-3 mb-2">More</div>
                <nav className="flex flex-col gap-1">
                  {secondaryNav.map(({ href, label, Icon }) => (
                    <GuardedLink
                      key={href}
                      href={href}
                      className="flex items-center gap-3 px-3 py-3 rounded-md text-base font-medium text-muted hover:text-text-primary hover:bg-foreground/5 transition-colors"
                    >
                      <Icon className="w-5 h-5" />
                      <span>{label}</span>
                    </GuardedLink>
                  ))}
                </nav>
              </div>

              <button
                type="button"
                onClick={() => { setSidebarOpen(false); logout() }}
                className="mt-auto inline-flex items-center justify-center gap-2 px-3 py-3 rounded-md border border-state-danger/30 text-state-danger text-sm font-semibold hover:bg-state-danger/10 transition-colors"
              >
                <LogOut className="w-4 h-4" strokeWidth={2} />
                Sign out
              </button>
            </>
          ) : (
            <Button onClick={login} className="w-full">Sign in</Button>
          )}
        </div>
      </aside>
    </>
  )
}
