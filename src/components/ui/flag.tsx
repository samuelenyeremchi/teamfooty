// FIFA-coded country flag, rendered from the /public/flags/ SVG pack.
//
// Preferred over the Unicode flag emoji on every surface that takes a
// FIFA TLA, because:
//   * Windows + most Linux distros don't ship regional-indicator glyphs
//     by default — users see "AR" / "BR" boxes
//   * The UK home-nation tag sequences (ENG / SCO / WAL / NIR) only
//     resolve on iOS / macOS Sequoia / Android 11+ / Win 11; everyone
//     else sees a black flag
//   * Fixed-aspect SVGs scale crisply with the consuming card without
//     the emoji's font-dependent vertical jitter
//
// Aspect is 4:3 (the lipis pack's `flags/4x3/` variant). Width prop is
// the only required size — height derives. Default 24px width matches
// the matches-tab row height. Wrap in your own container for circular
// or rounded variants.

import { flagSvgUrl } from "@/lib/fifa-codes"
import { cn } from "@/lib/utils"

interface FlagProps {
  /** FIFA 3-letter code (ARG, BRA, ENG, etc). */
  fifaCode: string
  /** Display width in pixels. Height = width × 0.75 from the 4:3 source. */
  width?: number
  /** Full country name for alt text + tooltip. Defaults to the code. */
  alt?: string
  className?: string
}

export function Flag({ fifaCode, width = 24, alt, className }: FlagProps) {
  return (
    <img
      src={flagSvgUrl(fifaCode)}
      alt={alt ?? fifaCode}
      width={width}
      height={Math.round(width * 0.75)}
      loading="lazy"
      decoding="async"
      className={cn(
        "inline-block object-cover shrink-0 rounded-[2px] ring-1 ring-black/10",
        className,
      )}
      style={{ width, height: Math.round(width * 0.75) }}
    />
  )
}
