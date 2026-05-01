"use client"

// Shared modal primitives. Per design spec round 7.
//
// <Modal>          — single-page modal. Header + scrollable body +
//                    optional footer. Tap-backdrop / ESC close.
// <MultiStepModal> — wraps Modal with step state + slide / fade
//                    transitions between steps. Dot-indicator nav.
//
// Existing modals (CardDetailModal / CompositeCardModal /
// ConfirmModal) keep their own chrome for now — refactor is opt-in
// per modal as features touch them. New modals (settlement detail,
// welcome-back, future) reach for these.

import { useEffect, useState, useCallback } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { X as XIcon } from "lucide-react"
import { cn } from "@/lib/utils"

type ModalSize = "sm" | "md" | "lg" | "xl"

const SIZE_CLASS: Record<ModalSize, string> = {
  sm: "max-w-sm",
  md: "max-w-md",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
}

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  eyebrow?: string
  body: React.ReactNode
  footer?: React.ReactNode
  size?: ModalSize
  /** Disable backdrop click-to-close — used for confirm-style flows
   *  where accidental dismissal would lose state. */
  closeOnBackdrop?: boolean
}

export function Modal({
  open, onClose, title, eyebrow, body, footer, size = "md", closeOnBackdrop = true,
}: ModalProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
      onClick={() => closeOnBackdrop && onClose()}
    >
      <div
        className={cn(
          "bg-card border border-card-border rounded-xl w-full overflow-hidden shadow-2xl",
          "max-h-[90vh] flex flex-col",
          SIZE_CLASS[size],
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3 border-b border-border-subtle shrink-0">
          <div className="min-w-0">
            {eyebrow && <div className="eyebrow eyebrow-acid">{eyebrow}</div>}
            <h2 className="font-display text-xl text-text-primary mt-1.5 truncate">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-muted hover:text-text-primary transition-colors -mr-1 -mt-1 p-1 shrink-0"
          >
            <XIcon className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {body}
        </div>
        {footer && (
          <div className="px-5 py-4 border-t border-border-subtle flex items-center justify-end gap-3 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

// ---- MultiStepModal ----------------------------------------------------

interface Step {
  key: string
  render: () => React.ReactNode
}

interface MultiStepModalProps {
  open: boolean
  onClose: () => void
  title: string
  eyebrow?: string
  steps: Step[]
  initialStepKey?: string
  onComplete?: () => void
  transition?: "slide" | "fade"
  size?: ModalSize
  /** When true, render dot indicators top-right of the body. */
  showDots?: boolean
}

export function MultiStepModal({
  open, onClose, title, eyebrow, steps, initialStepKey, onComplete, transition = "slide", size = "md", showDots = true,
}: MultiStepModalProps) {
  const initialIdx = Math.max(0, steps.findIndex((s) => s.key === initialStepKey))
  const [[stepIdx, direction], setStep] = useState<[number, number]>([initialIdx === -1 ? 0 : initialIdx, 0])

  const paginate = useCallback((delta: 1 | -1) => {
    setStep(([i]) => {
      const next = i + delta
      if (next < 0) return [0, -1]
      if (next >= steps.length) {
        onComplete?.()
        return [i, 0]
      }
      return [next, delta]
    })
  }, [steps.length, onComplete])

  const goto = useCallback((i: number) => {
    setStep(([prev]) => [i, i > prev ? 1 : -1])
  }, [])

  // Reset to initial step when modal opens.
  useEffect(() => {
    if (!open) return
    const idx = Math.max(0, steps.findIndex((s) => s.key === initialStepKey))
    setStep([idx === -1 ? 0 : idx, 0])
  }, [open, initialStepKey, steps])

  // Keyboard arrows + ESC.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
      else if (e.key === "ArrowLeft" && stepIdx > 0) paginate(-1)
      else if (e.key === "ArrowRight" && stepIdx < steps.length - 1) paginate(1)
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open, onClose, paginate, stepIdx, steps.length])

  if (!open) return null

  const currentStep = steps[stepIdx]
  if (!currentStep) return null

  const isFirst = stepIdx === 0
  const isLast = stepIdx === steps.length - 1

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className={cn(
          "bg-card border border-card-border rounded-xl w-full overflow-hidden shadow-2xl",
          "max-h-[90vh] flex flex-col",
          SIZE_CLASS[size],
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5 pb-3 flex items-start justify-between gap-3 border-b border-border-subtle shrink-0">
          <div className="min-w-0">
            {eyebrow && <div className="eyebrow eyebrow-acid">{eyebrow}</div>}
            <h2 className="font-display text-xl text-text-primary mt-1.5 truncate">{title}</h2>
          </div>
          {showDots && steps.length > 1 && (
            <div className="flex gap-1.5" role="tablist">
              {steps.map((s, i) => (
                <button
                  key={s.key}
                  role="tab"
                  aria-selected={i === stepIdx}
                  aria-label={`Step ${i + 1}`}
                  onClick={() => goto(i)}
                  className={cn(
                    "h-1.5 rounded-full transition-all",
                    i === stepIdx ? "w-6 bg-primary" : "w-1.5 bg-muted/40 hover:bg-muted/60",
                  )}
                />
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-muted hover:text-text-primary transition-colors -mr-1 -mt-1 p-1 shrink-0"
          >
            <XIcon className="w-5 h-5" strokeWidth={1.75} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto relative">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={currentStep.key}
              custom={direction}
              initial={transition === "slide"
                ? { x: direction * 32, opacity: 0 }
                : { opacity: 0 }}
              animate={transition === "slide"
                ? { x: 0, opacity: 1 }
                : { opacity: 1 }}
              exit={transition === "slide"
                ? { x: -direction * 32, opacity: 0 }
                : { opacity: 0 }}
              transition={{ duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {currentStep.render()}
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="px-5 py-4 border-t border-border-subtle flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={() => paginate(-1)}
            disabled={isFirst}
            className="mono uppercase text-[10px] tracking-[0.06em] font-semibold text-muted hover:text-text-primary disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
          >
            ← Back
          </button>
          <button
            type="button"
            onClick={() => isLast ? onComplete?.() : paginate(1)}
            className="mono uppercase text-[10px] tracking-[0.06em] font-semibold text-primary hover:text-brand-emphasis transition-colors"
          >
            {isLast ? "Done" : "Next →"}
          </button>
        </div>
      </div>
    </div>
  )
}
