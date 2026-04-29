"use client"

// Settings drawer — right-side overlay with user name edit, theme
// toggle, navigation links to secondary pages, and sign-out. Extracted
// from the old Navbar so both the mobile chrome and the desktop Sidebar
// can trigger it with a consistent UI.

import Link from "next/link"
import { useState } from "react"
import {
  X as XIcon,
  Pencil,
  User as UserIcon,
  Trophy,
  Flame,
  BookOpen,
} from "lucide-react"
import { Button } from "./button"
import { ConfirmModal } from "./confirm-modal"
import { ThemeToggle } from "./theme-toggle"
import { PushToggle } from "@/components/notifications/push-toggle"
import { useAuth } from "@/lib/auth"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"

interface SettingsDrawerProps {
  open: boolean
  onClose: () => void
}

export function SettingsDrawer({ open, onClose }: SettingsDrawerProps) {
  const { displayName, logout } = useAuth()
  const { userId, hasClaimed } = useAppStore()
  const authFetch = useAuthFetch()
  const [editingName, setEditingName] = useState(false)
  const [nameInput, setNameInput] = useState("")
  const [nameStatus, setNameStatus] = useState<string | null>(null)
  const [showSignoutConfirm, setShowSignoutConfirm] = useState(false)

  if (!open && !showSignoutConfirm) return null

  return (
    <>
      {open && (
        <>
          <div className="fixed inset-0 z-50 bg-black/60" onClick={onClose} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Settings"
            className="fixed top-0 right-0 bottom-0 z-50 w-80 max-w-[85vw] bg-card border-l border-card-border shadow-2xl flex flex-col animate-in slide-in-from-right duration-200"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border-subtle">
              <h2 className="font-display text-xl text-text-primary">Settings</h2>
              <button
                onClick={onClose}
                className="text-muted hover:text-text-primary transition-colors"
                aria-label="Close settings"
              >
                <XIcon className="w-5 h-5" strokeWidth={1.75} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
              {/* User info — name sits inline with a pencil button so the
                  edit UI is one tap away without eating permanent real
                  estate. Clicking the pencil expands an input below. */}
              <div>
                <div className="flex items-center gap-3">
                  <div
                    className="w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 serif text-lg text-text-inverse"
                    style={{ background: "linear-gradient(135deg, #22c55e, #0ea66b 50%, #f5b642 100%)", fontWeight: 700 }}
                  >
                    {(displayName || "U")[0].toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-text-primary font-semibold truncate">{displayName}</p>
                      {!editingName && (
                        <button
                          type="button"
                          onClick={() => {
                            setNameInput(displayName || "")
                            setEditingName(true)
                          }}
                          aria-label="Edit display name"
                          className="shrink-0 text-muted hover:text-text-primary transition-colors p-1 -m-1"
                        >
                          <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>
                    <span
                      className="mono text-[10px] tracking-[0.04em] px-1.5 py-0.5 rounded-full inline-block mt-1"
                      style={{ background: "var(--brand-soft)", color: "var(--brand)" }}
                    >
                      S0 · Founder
                    </span>
                  </div>
                </div>

                {editingName && (
                  <div className="mt-3 space-y-2">
                    <input
                      id="settings-name"
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      maxLength={30}
                      autoFocus
                      className="w-full bg-background border border-card-border rounded-xl px-4 py-2.5 text-foreground text-sm focus:outline-none focus:border-primary"
                    />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        className="flex-1"
                        disabled={!nameInput.trim()}
                        onClick={async () => {
                          if (!userId || !nameInput.trim()) return
                          const res = await authFetch("/api/user", {
                            method: "PATCH",
                            body: JSON.stringify({ userId, displayName: nameInput }),
                          })
                          const data = await res.json()
                          if (data.success) {
                            useAppStore.setState({ displayName: data.displayName })
                            setNameStatus(null)
                          } else {
                            setNameStatus(data.error || "Failed")
                          }
                          setEditingName(false)
                        }}
                      >
                        Save
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setEditingName(false)}>
                        Cancel
                      </Button>
                    </div>
                    {nameStatus && <p className="text-state-danger text-xs">{nameStatus}</p>}
                  </div>
                )}
              </div>

              <ThemeToggle />

              {/* Match alerts — moved here from /profile so notification
                  prefs sit alongside other account-level toggles. Only
                  rendered after the user's claimed their pack so a fresh
                  account doesn't get a permission prompt before they've
                  done anything. */}
              {hasClaimed && (
                <PushToggle userId={userId} hideBeforeClaim hasClaimed={hasClaimed} />
              )}

              <div className="space-y-1">
                <p className="eyebrow px-3 mb-1">You</p>
                <Link
                  href="/profile"
                  onClick={onClose}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors"
                >
                  <UserIcon className="w-4 h-4" strokeWidth={1.75} />
                  My profile
                </Link>
                <Link
                  href="/leaderboard"
                  onClick={onClose}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors"
                >
                  <Trophy className="w-4 h-4" strokeWidth={1.75} />
                  Ranks
                </Link>
                <p className="eyebrow px-3 mt-4 mb-1">More</p>
                <Link
                  href="/profile?tab=forge"
                  onClick={onClose}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors"
                >
                  <Flame className="w-4 h-4" strokeWidth={1.75} />
                  Card forge
                </Link>
                <Link
                  href="/rules"
                  onClick={onClose}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-md text-sm text-muted hover:text-foreground hover:bg-foreground/5 transition-colors"
                >
                  <BookOpen className="w-4 h-4" strokeWidth={1.75} />
                  Rules
                </Link>
              </div>
            </div>

            <div className="px-5 py-4 border-t border-card-border">
              <Button
                variant="outline"
                className="w-full text-state-danger border-red-400/30 hover:bg-red-400/10"
                onClick={() => setShowSignoutConfirm(true)}
              >
                Sign Out
              </Button>
            </div>
          </div>
        </>
      )}

      {showSignoutConfirm && (
        <ConfirmModal
          title="Sign Out"
          message="Are you sure you want to sign out? You'll need to sign back in to access your cards and squad."
          confirmText="Sign Out"
          cancelText="Stay"
          variant="danger"
          onConfirm={() => {
            setShowSignoutConfirm(false)
            onClose()
            logout()
          }}
          onCancel={() => setShowSignoutConfirm(false)}
        />
      )}
    </>
  )
}
