import { cn } from "@/lib/utils"

// v3 Stadium brandmark — the canonical TeamFooty lockup.
//
// One component, three variants, all built on the `.tf-silhouette` CSS
// mask in globals.css. Painting via `color` means we never ship more
// than one silhouette PNG to the wire.
//
//   <Brandmark variant="horizontal" />  disc + wordmark — nav, footer
//   <Brandmark variant="disc" />        crest only — tight chrome, avatars
//   <Brandmark variant="wordmark" />    text only — long-form / dense surfaces
//
// Source structure ports the brand sheet's primary lockup, retuned to
// the current globals.css tokens (Anton + acid lime + ink) instead of
// the brand sheet's pre-v3 Inter/Instrument-Serif/green-500 stack.

type BrandmarkVariant = "horizontal" | "disc" | "wordmark"
type BrandmarkSize = "sm" | "md" | "lg"

interface BrandmarkProps {
  variant?: BrandmarkVariant
  size?: BrandmarkSize
  className?: string
}

const DISC_SIZE: Record<BrandmarkSize, number> = { sm: 28, md: 40, lg: 64 }
const FONT_SIZE: Record<BrandmarkSize, number> = { sm: 16, md: 22, lg: 36 }

function Disc({ px }: { px: number }) {
  return (
    <span
      aria-hidden
      className="relative inline-flex items-end justify-center overflow-hidden rounded-full bg-primary"
      style={{ width: px, height: px }}
    >
      <span
        className="tf-silhouette text-ink"
        style={{ width: "62%", height: "88%", marginBottom: -1 }}
      />
    </span>
  )
}

function Wordmark({ px }: { px: number }) {
  return (
    <span
      className="font-display leading-none"
      style={{ fontSize: px, letterSpacing: "0.005em" }}
    >
      <span className="text-text-primary">Team</span>
      <span className="text-primary">Footy</span>
    </span>
  )
}

export function Brandmark({
  variant = "horizontal",
  size = "md",
  className,
}: BrandmarkProps) {
  const discPx = DISC_SIZE[size]
  const fontPx = FONT_SIZE[size]

  if (variant === "disc") {
    return (
      <span
        role="img"
        aria-label="TeamFooty"
        className={cn("inline-flex", className)}
      >
        <Disc px={discPx} />
      </span>
    )
  }

  if (variant === "wordmark") {
    return (
      <span
        role="img"
        aria-label="TeamFooty"
        className={cn("inline-flex", className)}
      >
        <Wordmark px={fontPx} />
      </span>
    )
  }

  return (
    <span
      role="img"
      aria-label="TeamFooty"
      className={cn("inline-flex items-center gap-2.5", className)}
    >
      <Disc px={discPx} />
      <Wordmark px={fontPx} />
    </span>
  )
}
