"use client"

// BottomSheet — reusable slide-up modal that anchors to the bottom
// of the viewport, edge-to-edge horizontally, 70% viewport height.
//
// Used by the card-detail and barter surfaces. Replaces the centred
// max-w-lg dialog pattern for high-density action surfaces (buy /
// sell / offer / barter) where horizontal real estate matters more
// than the previous centred-modal aesthetic.
//
// Behaviour:
//   - Slides up from the bottom edge on mount
//   - Tap backdrop to close
//   - Esc to close
//   - Body scroll locked while open
//   - Optional drag-down-to-dismiss handle (mobile)

import { useEffect } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { X as XIcon } from "lucide-react"
import { cn } from "@/lib/utils"

interface BottomSheetProps {
  open: boolean
  onClose: () => void
  /** Aria label for screen readers. */
  ariaLabel: string
  /** Sheet height as a viewport fraction (0–1). Defaults to 0.85. */
  heightFraction?: number
  children: React.ReactNode
  /** Optional className for the inner content wrapper. */
  className?: string
}

export function BottomSheet({
  open, onClose, ariaLabel, heightFraction = 0.85, children, className,
}: BottomSheetProps) {
  // Body scroll lock + Esc handler.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    document.addEventListener("keydown", onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [open, onClose])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="bottom-sheet-backdrop"
          className="fixed inset-0 z-50 bg-black/85 flex items-end justify-stretch md:items-center md:justify-center md:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
            initial={{ y: "100%", opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={{ type: "spring", damping: 30, stiffness: 320 }}
            // Sized in `dvh` (dynamic viewport height) rather than
            // `vh` so mobile browsers don't extend the sheet under
            // the address bar / system chrome — `vh` reports the
            // FULL viewport even when the address bar is visible,
            // making `85vh` look like ~100% of the actually-visible
            // area on iOS Safari + Chrome Android. On desktop (md+)
            // the sheet becomes a centred dialog with rounded corners
            // and a max width — the slide-up animation still feels
            // natural because the spring is short.
            className={cn(
              "relative w-full bg-card border-t border-card-border rounded-t-xl overflow-hidden flex flex-col",
              "md:max-w-2xl md:rounded-xl md:border md:border-card-border md:shadow-2xl",
              className,
            )}
            style={{ height: `${heightFraction * 100}dvh`, maxHeight: `${heightFraction * 100}dvh` }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag handle — pure visual on mobile; clicking it
                doesn't drag, but it signals "this can close." Hidden
                on desktop where the sheet behaves as a centred dialog
                and the close-X is the only affordance. */}
            <div className="shrink-0 pt-2 pb-1 flex justify-center md:hidden">
              <span className="block w-10 h-1 rounded-full bg-foreground/20" aria-hidden />
            </div>
            {/* Close X — top right, always available. */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="absolute top-3 right-4 z-10 w-9 h-9 rounded-full flex items-center justify-center text-muted hover:text-foreground hover:bg-foreground/5 transition-colors"
            >
              <XIcon className="w-5 h-5" strokeWidth={1.75} />
            </button>
            {/* Scrollable content area — scrollbar never goes under
                the handle/close-X chrome. min-h-0 is required so the
                flex child can actually shrink below its content size
                (default min-height: auto would let tall content
                push the sheet past 85vh). */}
            <div className="flex-1 min-h-0 overflow-y-auto">
              {children}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
