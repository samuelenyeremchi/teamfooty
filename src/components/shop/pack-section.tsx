"use client"

// Single pack-section row on /shop. Three states share one component
// so the sections read as a coherent rail:
//
//   active   — pack art + headline + description + primary CTA. Used
//              for the WC2026 Starter Pack (free, claim-once) today;
//              future use for paid packs once S26/27 lands.
//   locked   — dimmed pack art under a "Coming S26/27" badge with the
//              one-line product description visible underneath. Reads
//              as a coming-attractions teaser; CTA is replaced by a
//              static "Available Season 26/27" tag.
//   claimed  — pack already opened (or sold out, etc.). Pack art at
//              full opacity but with a subdued "Claimed" pill and no
//              CTA — keeps the section visible (so the user can see
//              the slot exists) without the disabled-button pattern.
//
// Pack art is the existing PackMockup component (variants: practice /
// newsprint / knockout / gold). The locked state passes a `lockedVariant`
// prop so each upcoming product can hint at its own visual direction
// (UCL pack might use newsprint with a UEFA-blue overlay later — for
// now they all fall back to the practice asset, which reads as
// generic "pack-shaped" without committing to a final design).

import { Lock } from "lucide-react"
import { PackMockup, type PackVariant } from "@/components/pack/pack-mockup"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type PackSectionState = "active" | "locked" | "claimed"

interface PackSectionProps {
  eyebrow: string                    // "Free Pack" | "Booster" | "Mini-Pack"
  title: string                      // "Starter Pack"
  description: string                // 1–2 sentence pitch
  state: PackSectionState
  variant?: PackVariant              // pack art variant
  /** Locked state: short tag rendered in place of the CTA. */
  lockedTag?: string
  /** Active/claimed state: primary CTA label. */
  ctaLabel?: string
  /** Active state: click handler for the primary CTA. */
  onCta?: () => void
  /** Active state: disable CTA (e.g. while claim is in flight). */
  ctaDisabled?: boolean
  /** Optional sub-line under the CTA — used for inline status
   *  ("Generating your pack…", "Pack already claimed", etc.). */
  subline?: string | null
  /** Optional second-line emphasis under the description — used by
   *  the Starter Pack to surface pull rates without inflating the
   *  primary description. */
  meta?: React.ReactNode
}

export function PackSection({
  eyebrow,
  title,
  description,
  state,
  variant = "practice",
  lockedTag = "Available Season 26/27",
  ctaLabel,
  onCta,
  ctaDisabled,
  subline,
  meta,
}: PackSectionProps) {
  const isLocked = state === "locked"
  const isClaimed = state === "claimed"

  return (
    <section
      className={cn(
        "relative overflow-hidden",
        "bg-surface-raised border border-border-subtle rounded-lg",
        "px-5 py-6 md:px-8 md:py-8",
        "flex flex-col items-center gap-5 md:flex-row md:items-center md:gap-8",
        isLocked && "opacity-90",
      )}
    >
      {/* Pack art — fixed-width on desktop so the text column can
          breathe; full-width centered on mobile. Locked state dims
          the art and overlays a "Coming" badge. */}
      <div className="relative shrink-0">
        <PackMockup
          variant={variant}
          className={cn(
            "w-44 md:w-56",
            isLocked && "opacity-30 grayscale",
          )}
        />
        {isLocked && (
          <div
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
            aria-hidden
          >
            <div className="flex flex-col items-center gap-2 bg-surface-base/85 backdrop-blur-sm border border-border-subtle rounded-md px-3.5 py-2.5">
              <Lock className="w-4 h-4 text-muted" strokeWidth={1.75} />
              <span className="mono uppercase text-[10px] tracking-[0.14em] text-muted">
                Season 26/27
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Text column */}
      <div className="flex-1 min-w-0 text-center md:text-left">
        <p className="mono uppercase text-[10px] tracking-[0.18em] text-primary font-semibold mb-1.5">
          {eyebrow}
        </p>
        <h2 className="font-display text-2xl md:text-3xl text-text-primary tracking-tight leading-tight">
          {title}
        </h2>
        <p className="text-text-secondary text-sm leading-relaxed mt-2 max-w-md mx-auto md:mx-0">
          {description}
        </p>
        {meta && (
          <div className="mt-3 flex justify-center md:justify-start">
            {meta}
          </div>
        )}

        {/* Action zone — varies by state */}
        <div className="mt-5 flex flex-col items-center md:items-start gap-2">
          {isLocked ? (
            <span className="mono uppercase text-[10px] tracking-[0.14em] text-muted px-3 py-1.5 rounded-md border border-border-subtle bg-surface-elevated">
              {lockedTag}
            </span>
          ) : isClaimed ? (
            <span className="mono uppercase text-[10px] tracking-[0.14em] text-muted px-3 py-1.5 rounded-md border border-border-subtle bg-surface-elevated">
              {ctaLabel ?? "Claimed"}
            </span>
          ) : (
            <Button
              onClick={onCta}
              disabled={ctaDisabled}
              size="lg"
              className="min-w-[180px]"
            >
              {ctaLabel ?? "Open"}
            </Button>
          )}
          {subline && (
            <p className="text-muted text-xs mt-1">{subline}</p>
          )}
        </div>
      </div>
    </section>
  )
}
