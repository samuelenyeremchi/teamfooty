"use client"

import { useState, useEffect, useCallback } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import { HelpCircle, X as XIcon } from "lucide-react"
import { getHelp, type HelpContent } from "@/lib/help-copy"

interface HelpButtonProps {
  /** Key into HELP_COPY — e.g., "profile", "team", "marketplace". */
  name: string
  /** Override the default question-mark icon size. */
  size?: "sm" | "md"
  className?: string
}

/**
 * "What is this page for?" button. Renders a ? icon; on click opens a
 * contextual modal sourced from HELP_COPY. Silent no-op if the requested
 * key isn't in the map — deliberately forgiving so adding the component
 * to a new page before seeding copy doesn't error.
 *
 * Keyboard: Escape closes. Backdrop click closes. Focus trap is minimal
 * (tab moves within the modal via natural DOM order).
 */
export function HelpButton({ name, size = "md", className }: HelpButtonProps) {
  const help = getHelp(name)
  const [open, setOpen] = useState(false)

  const close = useCallback(() => setOpen(false), [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close()
    }
    document.addEventListener("keydown", onKey)
    // Lock body scroll while open so mobile doesn't get jumpy.
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [open, close])

  if (!help) return null

  const iconSize = size === "sm" ? "w-4 h-4" : "w-5 h-5"
  const buttonSize = size === "sm" ? "w-7 h-7" : "w-8 h-8"

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Help for ${help.title}`}
        className={
          "inline-flex items-center justify-center rounded-full bg-card border border-card-border text-muted hover:text-foreground hover:border-border-strong transition-colors " +
          buttonSize +
          (className ? " " + className : "")
        }
      >
        <HelpCircle className={iconSize} strokeWidth={1.75} />
      </button>

      {open && <HelpModal content={help} onClose={close} />}
    </>
  )
}

function HelpModal({ content, onClose }: { content: HelpContent; onClose: () => void }) {
  // Render to `document.body` via a portal so the modal escapes the
  // DOM hierarchy of whatever mounted the HelpButton. Many call sites
  // nest HelpButton inside an `h1.serif` (dashboard / profile hero),
  // and the profile h1 also has `truncate` — `font-style: italic` AND
  // `white-space: nowrap` both inherit through DOM descendants even
  // when fixed-positioned, which was clipping the 4th bullet because
  // `overflow-wrap: anywhere` can't break text that has `white-space:
  // nowrap` set. Portalling to body means the modal's only ancestor
  // is `<body>`, which has sensible defaults.
  if (typeof document === "undefined") return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 backdrop-blur-sm p-4 pt-[10vh] overflow-y-auto text-left"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-modal-title"
    >
      <div
        className="bg-card border border-card-border rounded-xl shadow-2xl w-full max-w-[min(28rem,100%)] min-w-0 overflow-hidden p-6 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-3">
          <h2
            id="help-modal-title"
            className="font-display text-foreground text-xl font-bold leading-tight tracking-tight min-w-0 break-words"
          >
            {content.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help"
            className="text-muted hover:text-foreground transition-colors -mr-1 -mt-1 flex-shrink-0"
          >
            <XIcon className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>

        <p className="text-muted text-sm leading-relaxed mb-4 break-words">{content.intro}</p>

        <ul className="space-y-2 mb-4">
          {content.bullets.map((b, i) => (
            <li key={i} className="flex gap-2.5 text-sm text-foreground leading-relaxed min-w-0">
              <span className="text-primary mt-1.5 w-1 h-1 rounded-full bg-primary shrink-0" aria-hidden />
              <span className="min-w-0 break-words" style={{ overflowWrap: "anywhere" }}>
                {b}
              </span>
            </li>
          ))}
        </ul>

        {content.link && (
          <Link
            href={content.link.href}
            onClick={onClose}
            className="inline-block text-primary text-sm font-semibold hover:underline"
          >
            {content.link.label}
          </Link>
        )}
      </div>
    </div>,
    document.body,
  )
}
