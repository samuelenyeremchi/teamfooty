"use client"

// /settings — profile + preferences + account.
//
// Theme lives in the sidebar now. Avatar isn't editable yet (OAuth-
// pulled), so the settings page no longer renders one — username +
// password are simple input rows that surface a Save button only
// when the value differs from what's stored.

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"
import { PushToggle } from "@/components/notifications/push-toggle"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { cn } from "@/lib/utils"
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_LABEL,
  isCategoryEnabled,
  type NotificationCategory,
  type NotificationPrefs,
} from "@/lib/notification-prefs"

const LOCK_REMINDER_KEY = "tf-round-lock-reminder"

export default function SettingsPage() {
  const router = useRouter()
  const { displayName, isAuthenticated, login } = useAuth()
  const { userId, hasClaimed } = useAppStore()
  const authFetch = useAuthFetch()

  // Username — input mirrors the saved value; Save appears only when
  // the value differs. We resync to displayName whenever the prop
  // changes via a render-phase comparison instead of an effect — the
  // React 19 set-state-in-effect lint flags effect-based prop sync.
  const [nameInput, setNameInput] = useState(displayName ?? "")
  const [lastDisplayName, setLastDisplayName] = useState(displayName ?? "")
  if (lastDisplayName !== (displayName ?? "")) {
    setLastDisplayName(displayName ?? "")
    setNameInput(displayName ?? "")
  }
  const [nameSaving, setNameSaving] = useState(false)
  const [nameError, setNameError] = useState<string | null>(null)
  const nameDirty = nameInput.trim().length > 0 && nameInput !== (displayName ?? "")

  // Password — placeholder. Submission is wired post-launch when
  // password-based sign-in ships; for now the input collects the
  // value and the Save button is permanently disabled.
  const [passwordInput, setPasswordInput] = useState("")
  const passwordDirty = passwordInput.length > 0

  // Lineup reminders — local toggle. Controls the 2h + 1h round-lock
  // pushes; defaults on when push is enabled. Lazy init from
  // localStorage so we don't have to setLockReminderOn in an effect.
  const [lockReminderOn, setLockReminderOn] = useState<boolean>(() => {
    if (typeof window === "undefined") return true
    const stored = window.localStorage.getItem(LOCK_REMINDER_KEY)
    return stored == null ? true : stored === "1"
  })
  const toggleLockReminder = () => {
    const next = !lockReminderOn
    setLockReminderOn(next)
    if (typeof window !== "undefined") {
      window.localStorage.setItem(LOCK_REMINDER_KEY, next ? "1" : "0")
    }
  }

  useEffect(() => {
    if (!isAuthenticated) {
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
    setNameSaving(true)
    setNameError(null)
    const res = await authFetch("/api/user", {
      method: "PATCH",
      body: JSON.stringify({ userId, displayName: nameInput.trim() }),
    })
    const data = await res.json()
    setNameSaving(false)
    if (data.success) {
      useAppStore.setState({ displayName: data.displayName })
    } else {
      setNameError(data.error || "Failed")
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-5 md:px-10 py-6 md:py-8">
      <div className="mb-7">
        <Link
          href="/profile"
          className="inline-flex items-center gap-1 mono uppercase text-[10px] tracking-[0.14em] text-muted hover:text-text-primary transition-colors mb-3"
        >
          <ChevronLeft className="w-3.5 h-3.5" strokeWidth={2.4} />
          Back
        </Link>
        <h1 className="font-display text-3xl text-text-primary tracking-tight">Settings</h1>
      </div>

      {/* PROFILE */}
      <Section label="Profile">
        <div className="px-5 py-4 space-y-2">
          <label className="block">
            <span className="text-text-primary text-sm">Username</span>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              maxLength={30}
              className="mt-1.5 w-full bg-background border border-card-border rounded-md px-3 py-2 text-foreground text-sm focus:outline-none focus:border-primary"
            />
          </label>
          {nameDirty && (
            <div className="flex items-center gap-2 pt-1">
              <Button size="sm" disabled={nameSaving} onClick={handleSaveName}>
                {nameSaving ? "Saving…" : "Save"}
              </Button>
              {nameError && <span className="text-state-danger text-xs">{nameError}</span>}
            </div>
          )}
        </div>
        <div className="px-5 py-4 space-y-2">
          <label className="block">
            <span className="text-text-primary text-sm">Password</span>
            <input
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Not yet available"
              disabled
              className="mt-1.5 w-full bg-background border border-card-border rounded-md px-3 py-2 text-foreground text-sm focus:outline-none focus:border-primary disabled:opacity-50"
            />
          </label>
          {passwordDirty && (
            <div className="flex items-center gap-2 pt-1">
              <Button size="sm" disabled>Save</Button>
            </div>
          )}
        </div>
      </Section>

      {/* PREFERENCES */}
      {hasClaimed && (
        <Section label="Preferences">
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-text-primary text-sm">Push notifications</p>
              <p className="text-muted text-xs mt-0.5">Get notified of important events.</p>
            </div>
            <PushToggle userId={userId} hideBeforeClaim hasClaimed={hasClaimed} />
          </div>
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-text-primary text-sm">Lineup reminders</p>
              <p className="text-muted text-xs mt-0.5">Reminds you to fill your lineup.</p>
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
              aria-label="Lineup reminders"
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform",
                  lockReminderOn && "translate-x-5",
                )}
              />
            </button>
          </div>

          {/* Per-category notification toggles. The Push notifications
              row above is a hard kill switch (browser permission); the
              rows below are app-side filters that gate which categories
              fan out a push when permission is granted. In-app
              notification rows always write regardless. */}
          {userId && <NotificationCategoryToggles userId={userId} />}
        </Section>
      )}

      {/* ACCOUNT */}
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
        {/* Self-serve data export — fulfils GDPR right-to-portability
            without an admin loop. Account deletion still routes
            through support per the privacy policy. */}
        <ExportDataRow />
        <RequestDeletionRow />
      </Section>
    </div>
  )
}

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

/**
 * Per-category notification toggles. Renders one row per category
 * defined in `lib/notification-prefs.ts`. State seeds from
 * /api/notification-prefs on mount; flicking a toggle PUTs the
 * single key + optimistically applies the new value so the row is
 * responsive even on a slow round-trip.
 */
function NotificationCategoryToggles({ userId }: { userId: string }) {
  const authFetch = useAuthFetch()
  const [prefs, setPrefs] = useState<NotificationPrefs>({})
  const [loaded, setLoaded] = useState(false)
  const [pending, setPending] = useState<NotificationCategory | null>(null)

  useEffect(() => {
    let cancelled = false
    authFetch("/api/notification-prefs")
      .then((r) => r.json())
      .then((d: { prefs?: NotificationPrefs }) => {
        if (cancelled) return
        setPrefs(d?.prefs ?? {})
        setLoaded(true)
      })
      .catch(() => { if (!cancelled) setLoaded(true) })
    return () => { cancelled = true }
  }, [authFetch, userId])

  const toggle = async (category: NotificationCategory) => {
    if (pending) return
    const next = !isCategoryEnabled(prefs, category)
    setPrefs((prev) => ({ ...prev, [category]: next }))
    setPending(category)
    try {
      const res = await authFetch("/api/notification-prefs", {
        method: "PUT",
        body: JSON.stringify({ [category]: next }),
      })
      if (!res.ok) {
        // Revert optimistic update on failure.
        setPrefs((prev) => ({ ...prev, [category]: !next }))
      }
    } catch {
      setPrefs((prev) => ({ ...prev, [category]: !next }))
    } finally {
      setPending(null)
    }
  }

  return (
    <>
      {NOTIFICATION_CATEGORIES.map((category) => {
        const meta = NOTIFICATION_CATEGORY_LABEL[category]
        const on = isCategoryEnabled(prefs, category)
        const disabled = !loaded || pending !== null
        return (
          <div
            key={category}
            className="px-5 py-4 flex items-center justify-between gap-4"
          >
            <div className="min-w-0">
              <p className="text-text-primary text-sm">{meta.title}</p>
              <p className="text-muted text-xs mt-0.5">{meta.sub}</p>
            </div>
            <button
              type="button"
              onClick={() => toggle(category)}
              disabled={disabled}
              role="switch"
              aria-checked={on}
              aria-label={meta.title}
              className={cn(
                "relative w-11 h-6 rounded-full transition-colors shrink-0 disabled:opacity-50",
                on ? "bg-primary" : "bg-muted/30",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform",
                  on && "translate-x-5",
                )}
              />
            </button>
          </div>
        )
      })}
    </>
  )
}

/**
 * Self-serve data export row. Hits /api/user/export, which returns
 * a JSON attachment; we forward it through Blob → object URL → an
 * <a download> click so the file lands directly in the user's
 * downloads folder without leaving /settings. Auth headers attach
 * via authFetch so the route's verifyAuth gate passes.
 */
function ExportDataRow() {
  const authFetch = useAuthFetch()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleExport = async () => {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      const res = await authFetch("/api/user/export")
      if (!res.ok) {
        setError("Couldn't generate export — try again in a moment.")
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `teamfooty-export-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch {
      setError("Network error — please try again.")
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="px-5 py-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-text-primary text-sm font-semibold">Export your data</p>
          <p className="text-muted text-xs mt-0.5 leading-snug">
            Download a JSON file with your profile, cards, squads, picks, notifications, and transactions.
          </p>
        </div>
        <Button onClick={handleExport} disabled={pending} size="sm" variant="outline">
          {pending ? "Preparing…" : "Download"}
        </Button>
      </div>
      {error && (
        <p className="text-state-danger text-xs mt-2" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * 'Request account deletion' row. Privacy policy routes deletion
 * through support@teamfooty.app today (auth-flow surgery for a
 * self-serve delete is significant work — the mailto path is honest
 * about the current state). The row pre-fills a mailto with the
 * caller's user id so support can identify the account without a
 * back-and-forth.
 */
function RequestDeletionRow() {
  const { userId, displayName } = useAppStore()
  const subject = "Account deletion request"
  const lines = [
    "Hi TeamFooty support,",
    "",
    "Please delete my account and associated off-chain data.",
    "",
    `User id: ${userId ?? "(not signed in)"}`,
    displayName ? `Display name: ${displayName}` : null,
    "",
    "Per your privacy policy, on-chain card history is permanent — that's understood.",
    "",
    "Thanks.",
  ].filter(Boolean).join("\n")
  const href = `mailto:support@teamfooty.app?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines)}`

  return (
    <div className="px-5 py-4 flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-text-primary text-sm font-semibold">Request account deletion</p>
        <p className="text-muted text-xs mt-0.5 leading-snug">
          Opens a pre-filled email to support. We&apos;ll process the
          request manually within a few business days.
        </p>
      </div>
      <a href={href}>
        <Button size="sm" variant="outline">Email support</Button>
      </a>
    </div>
  )
}
