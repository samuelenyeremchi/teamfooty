"use client"

// Save-squad prompt — interception dialog that fires when the user
// taps a guarded nav link while the team builder has dirty state.
// Three actions:
//   - Save & leave: persist changes, then navigate
//   - Discard: reset to last-saved state, then navigate
//   - Keep editing: dismiss the prompt, stay
//
// Owns its own busy + error state. Persistence + discard logic come
// from the parent so the builder remains the single source of truth
// for what "save" / "discard" mean.

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"

interface SaveSquadPromptProps {
  destinationHref: string | null
  onClose: () => void
  onSave: () => void
  onDiscard: () => void
  isSquadComplete: boolean
}

export function SaveSquadPrompt({
  destinationHref, onClose, onSave, onDiscard, isSquadComplete,
}: SaveSquadPromptProps) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!destinationHref) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-4 not-italic"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-squad-prompt-title"
      onClick={() => {
        if (busy) return
        onClose()
        setError(null)
      }}
    >
      <div
        className="bg-card border border-card-border rounded-xl shadow-2xl max-w-md w-full p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="save-squad-prompt-title" className="font-display text-foreground text-xl font-bold leading-tight tracking-tight">
          Save squad changes?
        </h2>
        <p className="text-muted text-sm leading-relaxed mt-2">
          You&rsquo;ve edited your lineup but haven&rsquo;t saved yet. Save now so your squad scores this gameweek, or discard to go back to your last saved version.
        </p>

        {error && <p className="mt-3 text-state-danger text-xs">{error}</p>}

        <div className="mt-5 flex flex-col gap-2">
          <Button
            disabled={busy || !isSquadComplete}
            onClick={async () => {
              if (!isSquadComplete) {
                setError("Finish filling your 8 starters before saving.")
                return
              }
              const dest = destinationHref
              setBusy(true)
              setError(null)
              try {
                onSave()
                // Give the parent's async persistence a tick to run
                // before navigating. Store writes are synchronous, so
                // the destination page renders fresh on next paint.
                onClose()
                router.push(dest)
              } catch (err) {
                setError(err instanceof Error ? err.message : "Save failed")
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? "Saving…" : "Save & leave"}
          </Button>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              const dest = destinationHref
              onDiscard()
              onClose()
              router.push(dest)
            }}
            className="text-state-danger border-state-danger/30"
          >
            Discard changes
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              onClose()
              setError(null)
            }}
          >
            Keep editing
          </Button>
        </div>
      </div>
    </div>
  )
}
