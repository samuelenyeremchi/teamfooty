"use client"

import { useState, useEffect, useCallback } from "react"
import Link from "next/link"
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
          "inline-flex items-center justify-center rounded-full bg-card border border-card-border text-muted hover:text-foreground hover:border-card-border/80 transition-colors " +
          buttonSize +
          (className ? " " + className : "")
        }
      >
        <svg className={iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
          <circle cx="12" cy="12" r="9" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 9a2.5 2.5 0 015 0c0 1.5-1.5 2-2.5 3v1M12 17h.01" />
        </svg>
      </button>

      {open && <HelpModal content={help} onClose={close} />}
    </>
  )
}

function HelpModal({ content, onClose }: { content: HelpContent; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 backdrop-blur-sm p-4 pt-[10vh] overflow-y-auto text-left"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-modal-title"
    >
      <div
        className="bg-card border border-card-border rounded-2xl shadow-xl max-w-md w-full p-6 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-3">
          <h2 id="help-modal-title" className="text-foreground text-xl font-black leading-tight">
            {content.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help"
            className="text-muted hover:text-foreground transition-colors -mr-1 -mt-1"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M6 18L18 6" />
            </svg>
          </button>
        </div>

        <p className="text-muted text-sm leading-relaxed mb-4">{content.intro}</p>

        <ul className="space-y-2 mb-4">
          {content.bullets.map((b, i) => (
            <li key={i} className="flex gap-2 text-sm text-foreground/90 leading-relaxed">
              <span className="text-primary mt-0.5">•</span>
              <span>{b}</span>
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
    </div>
  )
}
