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
