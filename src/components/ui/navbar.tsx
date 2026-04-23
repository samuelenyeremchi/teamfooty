"use client"

// Mobile-only chrome — top bar (logo + notifications + settings gear)
// and bottom nav. Desktop uses `Sidebar` instead; both variants share
// `NotificationBell` and `SettingsDrawer` so the polling/drawer logic
// lives in one place.

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"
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

// Primary nav order matches the desktop Sidebar's. Profile last because
// it's the low-frequency "me" destination — Home / Market / Team are
// the daily-use tabs. Icons via Lucide so the whole nav shares one
// stroke weight + visual vocabulary.
const navItems: { href: string; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { href: "/",            label: "Home",    Icon: HomeIcon },
  { href: "/marketplace", label: "Market",  Icon: Store },
  { href: "/team",        label: "Team",    Icon: UsersIcon },
  { href: "/profile",     label: "Profile", Icon: UserIcon },
]

export function Navbar() {
  const pathname = usePathname()
  const { isAuthenticated, login } = useAuth()
  const [settingsOpen, setSettingsOpen] = useState(false)

  return (
    <>
      {/* Mobile top bar — `md:hidden` because the Sidebar renders the
          wordmark, notifications, and settings on desktop. */}
      <nav
        aria-label="Primary"
        className="md:hidden fixed top-0 left-0 right-0 z-40 bg-background/80 backdrop-blur-xl border-b border-border-subtle"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between h-16">
            <Link href="/" className="flex items-center gap-2">
              <span className="serif text-2xl leading-none">
                <span className="text-text-primary">Team</span>
                <span className="text-primary">Footy</span>
              </span>
            </Link>

            <div className="flex items-center gap-2">
              {isAuthenticated ? (
                <>
                  <NotificationBell variant="icon" />
                  <button
                    onClick={() => setSettingsOpen(true)}
                    aria-label="Settings"
                    className="w-9 h-9 flex items-center justify-center rounded-lg hover:bg-foreground/5 transition-colors"
                  >
                    <SettingsIcon className="w-5 h-5 text-muted" strokeWidth={1.75} />
                  </button>
                </>
              ) : (
                <Button size="sm" onClick={login}>Sign in</Button>
              )}
            </div>
          </div>
        </div>
      </nav>

      {/* Mobile bottom nav. `md:hidden` — Sidebar replaces it on desktop. */}
      <nav
        aria-label="Mobile"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-card/95 backdrop-blur-xl border-t border-border-subtle"
      >
        <div className="flex items-center justify-around py-2 px-2">
          {navItems.map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-lg transition-colors min-w-[56px]",
                pathname === href ? "text-primary" : "text-muted",
              )}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium">{label}</span>
            </Link>
          ))}
        </div>
      </nav>

      <SettingsDrawer open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  )
}
