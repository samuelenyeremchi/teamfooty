"use client"

// Desktop avatar dropdown.
//
// Distinct from the mobile right-drawer Sidebar: a compact popover
// anchored to the avatar in the top chrome. Houses the same
// secondary destinations (Forge, Rules, Account Keys, Settings) plus
// portfolio chip and sign-out. Primary nav (Home/Market/Team/
// Profile) lives inline in the top bar on desktop, so this menu
// intentionally omits it.
//
// Mobile gets the full-height drawer (Sidebar). Desktop gets this
// 280px popover. They share the same data hooks but render
// different chrome.

import { useEffect, useRef, useState } from "react"
import { GuardedLink } from "./guarded-link"
import {
  Flame,
  BookOpen,
  Key,
  Settings as SettingsIcon,
  LogOut,
} from "lucide-react"
import { cn, formatCurrency } from "@/lib/utils"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useDrawerPortfolio } from "@/lib/use-drawer-portfolio"
import { UserAvatar } from "./user-avatar"

const menuItems: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/profile?tab=forge", label: "Forge",        Icon: Flame },
  { href: "/rules",             label: "Rules",        Icon: BookOpen },
  { href: "/settings/keys",     label: "Account keys", Icon: Key },
  { href: "/settings",          label: "Settings",     Icon: SettingsIcon },
]

export function UserMenu() {
  const { displayName, logout } = useAuth()
  const avatarUrl = useAppStore((s) => s.avatarUrl)
  const portfolio = useDrawerPortfolio()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    window.addEventListener("mousedown", onClick)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("mousedown", onClick)
      window.removeEventListener("keydown", onKey)
    }
  }, [open])

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Open account menu"
        className="w-9 h-9 flex items-center justify-center rounded-[10px] hover:bg-foreground/5 transition-colors"
      >
        <UserAvatar src={avatarUrl} name={displayName} size="sm" />
      </button>

      {open && (
        <div
          role="menu"
          className={cn(
            "absolute right-0 top-[calc(100%+8px)] z-50 w-[280px]",
            "rounded-lg border border-border-subtle bg-surface-base shadow-xl",
            "overflow-hidden",
          )}
        >
          <div className="px-4 pt-4 pb-3 border-b border-border-subtle">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-text-primary truncate flex-1">
                {displayName}
              </span>
              <span className="mono tab text-sm text-primary shrink-0">
                {portfolio ? formatCurrency(portfolio.total) : "—"}
              </span>
            </div>
            <span
              className="inline-block mt-2 mono text-[10px] tracking-[0.04em] px-1.5 py-0.5 rounded-full"
              style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
            >
              S0 · Founder
            </span>
          </div>

          <nav className="py-1">
            {menuItems.map(({ href, label, Icon }) => (
              <GuardedLink
                key={href}
                href={href}
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 px-4 py-2.5 text-sm text-muted hover:text-text-primary hover:bg-foreground/5 transition-colors"
              >
                <Icon className="w-4 h-4" />
                <span>{label}</span>
              </GuardedLink>
            ))}
          </nav>

          <div className="border-t border-border-subtle">
            <button
              type="button"
              onClick={() => { setOpen(false); logout() }}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-state-danger hover:bg-state-danger/10 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
