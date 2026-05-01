"use client"

// Mobile right-side drawer. Triggered by avatar tap in Navbar top
// chrome. Replaces the pre-pivot SettingsDrawer pattern with the
// post-pivot content (portfolio chip, pencil → /settings, Account
// Keys, persistent claim-pack banner).
//
// Mobile-only — renders nothing on md+. Desktop user controls live
// in the avatar dropdown menu (UserMenu) anchored in the top chrome.
//
// The "sidebar" terminology is preserved in the file name + Zustand
// flag (sidebarOpen) for continuity with prior code; the component
// itself is a drawer, not a rail.

import { usePathname } from "next/navigation"
import { useEffect } from "react"
import { GuardedLink } from "./guarded-link"
import {
  Trophy,
  Flame,
  BookOpen,
  Pencil,
  Key,
  X as XIcon,
  Package as PackageIcon,
  LogOut,
} from "lucide-react"
import { cn, formatCurrency } from "@/lib/utils"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useDrawerPortfolio } from "@/lib/use-drawer-portfolio"
import { Button } from "./button"
import { UserAvatar } from "./user-avatar"

const drawerNav: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/leaderboard",       label: "Ranks",        Icon: Trophy },
  { href: "/profile?tab=forge", label: "Forge",        Icon: Flame },
  { href: "/rules",             label: "Rules",        Icon: BookOpen },
  { href: "/settings/keys",     label: "Account keys", Icon: Key },
]

export function Sidebar() {
  const pathname = usePathname()
  const { isAuthenticated, displayName, login, logout } = useAuth()
  const avatarUrl = useAppStore((s) => s.avatarUrl)
  const hasClaimed = useAppStore((s) => s.hasClaimed)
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
        {/* Header — avatar on the left (replacing the old gear icon
            position), close on the right. */}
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
              {/* Username + portfolio + S0 chip + pencil → /settings */}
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

              {isAuthenticated && !hasClaimed && (
                <GuardedLink
                  href="/profile"
                  className={cn(
                    "flex items-center gap-2.5 p-3 rounded-md border-2 border-dashed",
                    "border-state-warning/50 bg-state-warning/10",
                    "hover:bg-state-warning/15 transition-colors",
                  )}
                >
                  <PackageIcon className="w-4 h-4 text-state-warning shrink-0" strokeWidth={2} />
                  <div className="flex-1 min-w-0">
                    <div className="mono uppercase text-[10px] tracking-[0.06em] font-semibold text-state-warning">
                      Claim your free pack
                    </div>
                    <div className="text-[11px] text-muted truncate">11 cards · one per user</div>
                  </div>
                </GuardedLink>
              )}

              <div className="border-t border-border-subtle pt-4">
                <div className="eyebrow px-3 mb-2">More</div>
                <nav className="flex flex-col gap-1">
                  {drawerNav.map(({ href, label, Icon }) => (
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

              <button
                type="button"
                onClick={() => { setSidebarOpen(false); logout() }}
                className="inline-flex items-center justify-center gap-2 px-3 py-3 rounded-md border border-state-danger/30 text-state-danger text-sm font-semibold hover:bg-state-danger/10 transition-colors"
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
