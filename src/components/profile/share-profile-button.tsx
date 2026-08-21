"use client"

import { useState } from "react"

interface ShareProfileButtonProps {
  userId: string | null
}

/**
 * Copies the user's public profile URL to the clipboard. Uses native
 * navigator.share on mobile when available, else falls back to writing
 * the URL into the clipboard. Tiny transient toast confirms the action.
 */
export function ShareProfileButton({ userId }: ShareProfileButtonProps) {
  const [toast, setToast] = useState<string | null>(null)

  if (!userId) return null

  const handleShare = async () => {
    if (typeof navigator === "undefined") return
    const nav = navigator as Navigator & {
      share?: (data: { title: string; text: string; url: string }) => Promise<void>
    }
    const url = `${window.location.origin}/u/${userId}`
    const title = "My TeamFooty profile"
    const text = "Check out my TeamFooty squad for the 2026/27 season"

    // Native share when available (mobile Safari, Chrome Android)
    if (typeof nav.share === "function") {
      try {
        await nav.share({ title, text, url })
        return
      } catch {
        // User dismissed the share sheet — no action needed.
        return
      }
    }

    // Fallback: clipboard
    try {
      await nav.clipboard.writeText(url)
      setToast("Profile link copied")
    } catch {
      setToast("Couldn't copy — long-press the URL to share manually")
    }
    setTimeout(() => setToast(null), 2500)
  }

  return (
    <>
      <button
        type="button"
        onClick={handleShare}
        className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-foreground transition-colors"
        aria-label="Share profile"
      >
        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12s-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" />
        </svg>
        Share
      </button>
      {toast && (
        <span
          className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 bg-card border border-card-border text-foreground text-sm font-medium px-4 py-2 rounded-xl shadow-lg z-50"
          role="status"
        >
          {toast}
        </span>
      )}
    </>
  )
}
