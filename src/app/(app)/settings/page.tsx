"use client"

// /settings — full-page replacement for the legacy SettingsDrawer
// modal. Lifts profile + preferences + account sections out of the
// drawer and presents them as a long-form page (per design spec
// round 2).
//
// Avatar uses the OAuth-pull pattern — phase B (upload from device)
// is deferred. The pencil icon in the sidebar's user chip routes
// here.

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronLeft, Pencil, ChevronRight, LogOut } from "lucide-react"
import { Button } from "@/components/ui/button"
import { ConfirmModal } from "@/components/ui/confirm-modal"
import { ThemeToggle } from "@/components/ui/theme-toggle"
import { PushToggle } from "@/components/notifications/push-toggle"
import { UserAvatar } from "@/components/ui/user-avatar"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { cn } from "@/lib/utils"

const LOCK_REMINDER_KEY = "tf-round-lock-reminder"

export default function SettingsPage() {
  const router = useRouter()
  const { displayName, logout, isAuthenticated, login } = useAuth()
  const { userId, hasClaimed, avatarUrl, termsAcceptedAt } = useAppStore()
  const authFetch = useAuthFetch()

  const [editingName, setEditingName] = useState(false)
  const [nameInput, setNameInput] = useState("")
  const [nameStatus, setNameStatus] = useState<string | null>(null)
  const [showSignoutConfirm, setShowSignoutConfirm] = useState(false)

  // Round-lock reminder preference (design spec round 5 / settings).
  // Single toggle: on = 2h + 1h push notifications fire before each
  // round lock. Stored in localStorage for v0; backend column is a
  // post-WC ticket.
  const [lockReminderOn, setLockReminderOn] = useState(true)
  useEffect(() => {
    if (typeof window === "undefined") return
    const stored = window.localStorage.getItem(LOCK_REMINDER_KEY)
    if (stored != null) setLockReminderOn(stored === "1")
  }, [])
  const toggleLockReminder = () => {
    const next = !lockReminderOn
    setLockReminderOn(next)
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LOCK_REMINDER_KEY, next ? "1" : "0")
    }
  }

  useEffect(() => {
    if (!isAuthenticated) {
      // Page requires auth. Redirect signed-out users to the landing.
      // Using setTimeout to dodge the SSR hydration race.
      const t = setTimeout(() => router.push("/"), 50)
      return () => clearTimeout(t)
    }
  }, [isAuthenticated, router])

  if (!isAuthenticated) {
    return (
      <div className="max-w-md mx-auto p-8 text-center pt-24">
        <p className="text-muted mb-4">Sign in to access settings.</p>
        <Button onClick={login}>Sign in</Button>
      </div>
    )
  }

  const handleSaveName = async () => {
    if (!userId || !nameInput.trim()) return
    const res = await authFetch("/api/user", {
      method: "PATCH",
      body: JSON.stringify({ userId, displayName: nameInput }),
    })
    const data = await res.json()
    if (data.success) {
      useAppStore.setState({ displayName: data.displayName })
      setNameStatus(null)
      setEditingName(false)
    } else {
      setNameStatus(data.error || "Failed")
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-5 md:px-10 py-6 md:py-8">
      {/* Page header — back link + title */}
      <div className="mb-7">
        <Link
          href="/profile"
          className="inline-flex items-center gap-1 mono uppercase text-[10px] tracking-[0.14em] text-muted hover:text-text-primary transition-colors mb-3"
        >
          <ChevronLeft className="w-3.5 h-3.5" strokeWidth={2.4} />
          Back
        </Link>
        <h1 className="font-display text-3xl text-text-primary tracking-tight">Settings</h1>
        <p className="text-muted text-sm mt-1.5">
          Manage your profile, preferences, and account.
        </p>
      </div>

      {/* PROFILE section */}
      <Section label="Profile">
        <div className="px-5 py-4 flex items-start gap-4">
          <UserAvatar src={avatarUrl} name={displayName} size="lg" />
          <div className="flex-1 min-w-0">
            <p className="text-muted text-xs mono uppercase tracking-[0.06em]">Username</p>
            {editingName ? (
              <div className="mt-1.5 space-y-2">
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  maxLength={30}
                  autoFocus
                  className="w-full bg-background border border-card-border rounded-md px-3 py-2 text-foreground text-sm focus:outline-none focus:border-primary"
                />
                <div className="flex gap-2">
                  <Button size="sm" disabled={!nameInput.trim()} onClick={handleSaveName}>
                    Save
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setEditingName(false)}>
                    Cancel
                  </Button>
                </div>
                {nameStatus && <p className="text-state-danger text-xs">{nameStatus}</p>}
              </div>
            ) : (
              <div className="flex items-center gap-2 mt-1">
                <p className="text-text-primary font-semibold text-base truncate">{displayName}</p>
                <button
                  type="button"
                  aria-label="Edit username"
                  onClick={() => {
                    setNameInput(displayName || "")
                    setEditingName(true)
                  }}
                  className="text-muted hover:text-text-primary transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              </div>
            )}
            <p className="text-muted/70 text-xs mt-2">
              Avatar pulls from your sign-in provider. Custom uploads coming
              after Season Zero.
            </p>
          </div>
        </div>
      </Section>

      {/* PREFERENCES section */}
      <Section label="Preferences">
        <div className="px-5 py-4 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-text-primary text-sm">Theme</p>
              <p className="text-muted text-xs mt-0.5">Light / Dark</p>
            </div>
            <ThemeToggle />
          </div>
          {hasClaimed && (
            <div className="flex items-center justify-between gap-4 pt-3 border-t border-border-subtle">
              <div>
                <p className="text-text-primary text-sm">Push notifications</p>
                <p className="text-muted text-xs mt-0.5">
                  Settlement payouts, round-lock reminders, marketplace activity.
                </p>
              </div>
              <PushToggle userId={userId} hideBeforeClaim hasClaimed={hasClaimed} />
            </div>
          )}
          {hasClaimed && (
            <div className="flex items-center justify-between gap-4 pt-3 border-t border-border-subtle">
              <div>
                <p className="text-text-primary text-sm">Round-lock reminders</p>
                <p className="text-muted text-xs mt-0.5">
                  Single toggle. On = 2h + 1h reminders fire before each round lock.
                </p>
              </div>
              <button
                type="button"
                onClick={toggleLockReminder}
                role="switch"
                aria-checked={lockReminderOn}
                className={cn(
                  "relative w-11 h-6 rounded-full transition-colors shrink-0",
                  lockReminderOn ? "bg-primary" : "bg-muted/30",
                )}
                aria-label="Round-lock reminders"
              >
                <span
                  className={cn(
                    "absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform",
                    lockReminderOn && "translate-x-5",
                  )}
                />
              </button>
            </div>
          )}
        </div>
      </Section>

      {/* ACCOUNT section */}
      <Section label="Account">
        <Link
          href="/settings/keys"
          className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-foreground/5 transition-colors group"
        >
          <div>
            <p className="text-text-primary text-sm font-semibold">Account keys</p>
            <p className="text-muted text-xs mt-0.5">Wallet address, recovery phrase</p>
          </div>
          <ChevronRight className="w-4 h-4 text-muted group-hover:text-text-primary transition-colors" />
        </Link>
        <div className="border-t border-border-subtle px-5 py-4 flex items-center justify-between gap-3">
          <div>
            <p className="text-text-primary text-sm">Age verification</p>
            <p className="text-muted text-xs mt-0.5">
              {termsAcceptedAt
                ? `Confirmed · ${new Date(termsAcceptedAt).toLocaleDateString()}`
                : "Not confirmed"}
            </p>
          </div>
        </div>
        <div className="border-t border-border-subtle px-5 py-4">
          <button
            type="button"
            onClick={() => setShowSignoutConfirm(true)}
            className="inline-flex items-center gap-2 text-state-danger text-sm font-semibold hover:text-state-danger/80 transition-colors"
          >
            <LogOut className="w-4 h-4" strokeWidth={2} />
            Sign out
          </button>
        </div>
      </Section>

      {showSignoutConfirm && (
        <ConfirmModal
          title="Sign Out"
          message="Are you sure you want to sign out? You'll need to sign back in to access your cards and squad."
          confirmText="Sign Out"
          cancelText="Stay"
          variant="danger"
          onConfirm={() => {
            setShowSignoutConfirm(false)
            logout()
          }}
          onCancel={() => setShowSignoutConfirm(false)}
        />
      )}
    </div>
  )
}

// ---- Section primitive ------------------------------------------------

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="mb-7">
      <p className="eyebrow mb-2.5">{label}</p>
      <div className="rounded-md border border-border-subtle bg-surface-elevated overflow-hidden divide-y divide-border-subtle">
        {children}
      </div>
    </section>
  )
}
