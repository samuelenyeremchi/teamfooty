import type { SVGProps } from "react"

// Football pitch icon — Lucide-shaped (24×24 viewBox, currentColor
// stroke, accepts className + strokeWidth) so it slots into the
// navbar / sidebar icon strip with the same visual vocabulary as
// the Lucide set we use everywhere else.
//
// Drawing: outer rounded rectangle (pitch boundary), vertical halfway
// line down the middle, center circle. Penalty areas are skipped at
// this size — they read as visual noise rather than clarifying the
// silhouette below ~24px. Distinct enough from generic rectangle /
// grid icons that the "this is a football pitch" read is immediate.

interface FootballPitchIconProps extends SVGProps<SVGSVGElement> {
  className?: string
  strokeWidth?: number
}

export function FootballPitchIcon({
  className,
  strokeWidth = 2,
  ...rest
}: FootballPitchIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
      {...rest}
    >
      {/* Pitch boundary */}
      <rect x="2" y="5" width="20" height="14" rx="1.5" />
      {/* Halfway line */}
      <line x1="12" y1="5" x2="12" y2="19" />
      {/* Center circle */}
      <circle cx="12" cy="12" r="2.6" />
    </svg>
  )
}
