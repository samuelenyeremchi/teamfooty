import type { SVGProps } from "react"

// Stat icons for the Top Rated rail and competition picker.
// Lucide-shaped (24×24, currentColor, accepts className + strokeWidth)
// so they slot in next to the rest of the icon set with no visual
// drift.
//
// One icon per stat axis on the Top Rated rail:
//   goals    → soccer ball
//   assists  → boot
//   saves    → goalkeeper glove
//   cards    → yellow + red cards (paired rectangle)
//   setpiece → corner flag
//   defense  → wall (defensive line)
//   passing  → goggles (vision)

interface StatIconProps extends SVGProps<SVGSVGElement> {
  className?: string
  strokeWidth?: number
}

const baseProps = (strokeWidth = 2) => ({
  xmlns: "http://www.w3.org/2000/svg",
  viewBox: "0 0 24 24",
  fill: "none" as const,
  stroke: "currentColor",
  strokeWidth,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
})

export function BallIcon({ className, strokeWidth = 2, ...rest }: StatIconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className} {...rest}>
      <circle cx="12" cy="12" r="9" />
      <polygon points="12,7 16.2,10 14.6,14.8 9.4,14.8 7.8,10" />
      <line x1="12" y1="3" x2="12" y2="7" />
      <line x1="20.4" y1="9.4" x2="16.2" y2="10" />
      <line x1="3.6" y1="9.4" x2="7.8" y2="10" />
      <line x1="7.5" y1="20.5" x2="9.4" y2="14.8" />
      <line x1="16.5" y1="20.5" x2="14.6" y2="14.8" />
    </svg>
  )
}

export function BootIcon({ className, strokeWidth = 2, ...rest }: StatIconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className} {...rest}>
      <path d="M3 15c0-2 1-3 3-3h7c2 0 4 1.2 5 3l1.4 2.5c.4.7-.1 1.5-.9 1.5H4c-.55 0-1-.45-1-1z" />
      <path d="M6 12V7c0-1.1.9-2 2-2h2c1.1 0 2 .9 2 2v2" />
      <line x1="6" y1="19" x2="6" y2="20.5" />
      <line x1="11" y1="19" x2="11" y2="20.5" />
      <line x1="16" y1="19" x2="16" y2="20.5" />
    </svg>
  )
}

export function GloveIcon({ className, strokeWidth = 2, ...rest }: StatIconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className} {...rest}>
      <path d="M6 11V7a2 2 0 0 1 4 0v4" />
      <path d="M10 11V5a2 2 0 0 1 4 0v6" />
      <path d="M14 11V7a2 2 0 0 1 4 0v6" />
      <path d="M6 11h12v4a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z" />
    </svg>
  )
}

export function CardsIcon({ className, strokeWidth = 2, ...rest }: StatIconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className} {...rest}>
      <rect x="4" y="3" width="9" height="13" rx="1" />
      <rect x="11" y="8" width="9" height="13" rx="1" fill="currentColor" fillOpacity="0.18" />
    </svg>
  )
}

export function CornerFlagIcon({ className, strokeWidth = 2, ...rest }: StatIconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className} {...rest}>
      <line x1="6" y1="3" x2="6" y2="21" />
      <path d="M6 4h11l-3 3.5L17 11H6" fill="currentColor" fillOpacity="0.18" />
    </svg>
  )
}

export function WallIcon({ className, strokeWidth = 2, ...rest }: StatIconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className} {...rest}>
      <rect x="3" y="5" width="18" height="4" rx="0.5" />
      <rect x="3" y="9" width="18" height="4" rx="0.5" />
      <rect x="3" y="13" width="18" height="4" rx="0.5" />
      <rect x="3" y="17" width="18" height="3" rx="0.5" />
      <line x1="9" y1="5" x2="9" y2="9" />
      <line x1="15" y1="5" x2="15" y2="9" />
      <line x1="6" y1="9" x2="6" y2="13" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="18" y1="9" x2="18" y2="13" />
      <line x1="9" y1="13" x2="9" y2="17" />
      <line x1="15" y1="13" x2="15" y2="17" />
    </svg>
  )
}

export function GogglesIcon({ className, strokeWidth = 2, ...rest }: StatIconProps) {
  return (
    <svg {...baseProps(strokeWidth)} className={className} {...rest}>
      <circle cx="7" cy="13" r="3.5" />
      <circle cx="17" cy="13" r="3.5" />
      <line x1="10.5" y1="13" x2="13.5" y2="13" />
      <path d="M3.5 13c-.6-.6-1-1.5-1-2.5C2.5 8.5 4 7 6 7" />
      <path d="M20.5 13c.6-.6 1-1.5 1-2.5 0-2-1.5-3.5-3.5-3.5" />
    </svg>
  )
}
