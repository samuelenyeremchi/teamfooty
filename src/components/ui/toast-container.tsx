"use client"

// Toast container. Renders the global queue from src/lib/toast.ts.
// Mounted once in the (app) layout; positions bottom-right on desktop,
// bottom-center on mobile (above the bottom nav). Stacks vertically
// with newest entry at the bottom.
//
// Per design spec round 7. Each toast self-renders with its tone's
// glyph + accent color. Manual dismiss available on warning + error
// + action; success + info auto-dismiss only.

import { Check, Info, AlertTriangle, X as XIcon } from "lucide-react"
import { useToastStore, type ToastEntry, type ToastTone } from "@/lib/toast"
import { cn } from "@/lib/utils"

const TONE_STYLES: Record<ToastTone, { bg: string; border: string; text: string; iconText: string }> = {
  success: {
    bg: "bg-card",
    border: "border-primary/40",
    text: "text-text-primary",
    iconText: "text-primary",
  },
  info: {
    bg: "bg-card",
    border: "border-border-subtle",
    text: "text-text-primary",
    iconText: "text-muted",
  },
  warning: {
    bg: "bg-state-warning/10",
    border: "border-state-warning/40",
    text: "text-text-primary",
    iconText: "text-state-warning",
  },
  error: {
    bg: "bg-state-danger/10",
    border: "border-state-danger/40",
    text: "text-state-danger",
    iconText: "text-state-danger",
  },
  action: {
    bg: "bg-card",
    border: "border-primary/40",
    text: "text-text-primary",
    iconText: "text-primary",
  },
}

function GlyphForTone({ tone }: { tone: ToastTone }) {
  const Icon = tone === "success" ? Check
    : tone === "warning" ? AlertTriangle
    : tone === "error" ? XIcon
    : Info
  return <Icon className="w-4 h-4" strokeWidth={2.4} />
}

export function ToastContainer() {
  const entries = useToastStore((s) => s.entries)
  const dismiss = useToastStore((s) => s.dismiss)

  if (entries.length === 0) return null

  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className={cn(
        "fixed z-50 flex flex-col gap-2 pointer-events-none",
        // Mobile: bottom-center above the 90px bottom nav. Desktop:
        // bottom-right above the prize-pool widget.
        "bottom-[100px] left-1/2 -translate-x-1/2 w-[calc(100%-32px)] max-w-sm",
        "md:bottom-6 md:right-6 md:left-auto md:translate-x-0 md:max-w-md",
      )}
    >
      {entries.map((entry) => (
        <ToastItem key={entry.id} entry={entry} onDismiss={() => dismiss(entry.id)} />
      ))}
    </div>
  )
}

function ToastItem({ entry, onDismiss }: { entry: ToastEntry; onDismiss: () => void }) {
  const styles = TONE_STYLES[entry.tone]
  const showClose = entry.tone !== "success" && entry.tone !== "info"
  return (
    <div
      className={cn(
        "pointer-events-auto rounded-md border px-3 py-2.5 shadow-md flex items-start gap-2.5",
        "animate-in slide-in-from-bottom-2 fade-in duration-200",
        styles.bg, styles.border, styles.text,
      )}
    >
      <span className={cn("shrink-0 mt-0.5", styles.iconText)} aria-hidden>
        <GlyphForTone tone={entry.tone} />
      </span>
      <span className="flex-1 text-sm leading-snug">{entry.message}</span>
      {entry.action && (
        <button
          type="button"
          onClick={() => {
            entry.action!.onClick()
            onDismiss()
          }}
          className="shrink-0 mono uppercase text-[10px] tracking-[0.06em] font-semibold text-primary hover:text-brand-emphasis transition-colors"
        >
          {entry.action.label}
        </button>
      )}
      {showClose && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="shrink-0 text-muted hover:text-text-primary transition-colors -mt-0.5 -mr-0.5 p-0.5"
        >
          <XIcon className="w-3.5 h-3.5" strokeWidth={2.4} />
        </button>
      )}
    </div>
  )
}
