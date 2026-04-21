import { cn } from "@/lib/utils"
import { ButtonHTMLAttributes, forwardRef, ReactNode } from "react"

// v2: variants now match semantic intent (primary → brand, secondary →
// neutral surface, outline → hollow-brand, ghost → minimal, destructive →
// state-danger). Loading state is first-class so callers stop reinventing
// a spinner. Icon slots remove the "position a lucide by hand" chore.

type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "destructive"
type ButtonSize = "sm" | "md" | "lg"

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  /** Shows an inline spinner and blocks interaction. Preserves width so
   *  the button doesn't reflow when state flips. */
  loading?: boolean
  /** Optional leading icon — typically a Lucide component at w-4 h-4. */
  leftIcon?: ReactNode
  /** Optional trailing icon. */
  rightIcon?: ReactNode
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-primary text-primary-foreground hover:bg-brand-emphasis focus-visible:ring-primary/50 btn-glow",
  secondary:
    "bg-surface-elevated text-foreground border border-border-subtle hover:bg-surface-raised focus-visible:ring-border-strong/40",
  outline:
    "border-2 border-primary text-primary hover:bg-primary/10 focus-visible:ring-primary/40",
  ghost:
    "text-foreground hover:bg-foreground/5 focus-visible:ring-foreground/20",
  destructive:
    "bg-state-danger/10 text-state-danger border border-state-danger/40 hover:bg-state-danger/15 focus-visible:ring-state-danger/40",
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "px-3 py-1.5 text-sm gap-1.5 rounded-md",
  md: "px-5 py-2.5 text-sm gap-2 rounded-md",
  lg: "px-6 py-3 text-base gap-2 rounded-lg",
}

/** Inline spinner. 16px at sm/md, 20px at lg. Inherits text color. */
function Spinner({ size }: { size: ButtonSize }) {
  const px = size === "lg" ? 20 : 16
  return (
    <svg
      className="animate-spin"
      width={px}
      height={px}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
    >
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth={3} opacity="0.25" />
      <path d="M22 12a10 10 0 0 1-10 10" stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
    </svg>
  )
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    { className, variant = "primary", size = "md", loading, leftIcon, rightIcon, disabled, children, type, ...props },
    ref,
  ) => {
    const isDisabled = disabled || loading
    return (
      <button
        ref={ref}
        type={type ?? "button"}
        aria-busy={loading || undefined}
        disabled={isDisabled}
        className={cn(
          "inline-flex items-center justify-center font-medium",
          // Focus ring — visible on keyboard nav, invisible on mouse.
          "outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          // Motion language — short transition, no all-animated.
          "transition-colors duration-150",
          // Disabled state — token-aware dim rather than raw opacity-50.
          "disabled:pointer-events-none disabled:opacity-60",
          // Selectable size + variant layers
          SIZE_CLASSES[size],
          VARIANT_CLASSES[variant],
          className,
        )}
        {...props}
      >
        {loading ? (
          <Spinner size={size} />
        ) : leftIcon ? (
          <span className="-ml-0.5 shrink-0 [&>svg]:w-4 [&>svg]:h-4">{leftIcon}</span>
        ) : null}
        {children != null && <span className="truncate">{children}</span>}
        {!loading && rightIcon ? (
          <span className="-mr-0.5 shrink-0 [&>svg]:w-4 [&>svg]:h-4">{rightIcon}</span>
        ) : null}
      </button>
    )
  },
)
Button.displayName = "Button"

export { Button }
export type { ButtonProps, ButtonVariant, ButtonSize }
