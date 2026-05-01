import { ReactNode } from "react"
import { cn } from "@/lib/utils"

// Shared empty-state primitive. Every "nothing here yet" surface
// previously wrote its own centered `<p>No X yet</p>`; this gives them
// a consistent shape — icon puck, one-line diagnosis, supporting copy,
// optional single action.
//
// Two sizes:
//   - md (default): full-section empty states (leaderboard, marketplace
//     browse, notifications panel).
//   - sm: inline / slim empty states inside modal slides or tabs.

/** Tone matrix per design spec round 7:
 *   - default      neutral void ("nothing here yet")
 *   - encouraging  pre-event, action available — brand-tinted
 *   - calm         post-event / completed — muted
 *   - warning      failure / retry available — state-warning amber
 */
export type EmptyStateTone = "default" | "encouraging" | "calm" | "warning"

interface EmptyStateProps {
  /** Lucide icon at w-5 h-5 (sm) or w-6 h-6 (md). Optional — if absent
   *  we show a thin surface puck without an icon. */
  icon?: ReactNode
  /** One-line diagnosis. Sentence case, no trailing period. */
  title: string
  /** Optional supporting copy explaining the state or next step. */
  description?: string
  /** Optional single action — usually a <Button variant="outline|ghost">. */
  action?: ReactNode
  /** Size variant. Defaults to md. */
  size?: "sm" | "md"
  /** Tone variant — drives icon + body color. Defaults to "default". */
  tone?: EmptyStateTone
  className?: string
}

const TONE_STYLES: Record<EmptyStateTone, { iconBg: string; iconText: string; body: string }> = {
  default:     { iconBg: "bg-foreground/5",    iconText: "text-muted",         body: "text-muted" },
  encouraging: { iconBg: "bg-primary/10",      iconText: "text-primary",       body: "text-text-secondary" },
  calm:        { iconBg: "bg-foreground/5",    iconText: "text-muted",         body: "text-muted" },
  warning:     { iconBg: "bg-state-warning/10", iconText: "text-state-warning", body: "text-text-secondary" },
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  size = "md",
  tone = "default",
  className,
}: EmptyStateProps) {
  const isSm = size === "sm"
  const styles = TONE_STYLES[tone]
  return (
    <div
      className={cn(
        "flex flex-col items-center text-center",
        isSm ? "py-6 px-4 gap-2" : "py-10 px-4 gap-3",
        className,
      )}
    >
      {icon && (
        <div
          className={cn(
            "flex items-center justify-center rounded-full",
            styles.iconBg, styles.iconText,
            isSm ? "w-9 h-9 [&>svg]:w-4 [&>svg]:h-4" : "w-12 h-12 [&>svg]:w-5 [&>svg]:h-5",
          )}
          aria-hidden
        >
          {icon}
        </div>
      )}
      <p
        className={cn(
          "text-foreground font-semibold",
          isSm ? "text-sm" : "text-base",
        )}
      >
        {title}
      </p>
      {description && (
        <p className={cn("text-sm max-w-xs leading-relaxed", styles.body)}>{description}</p>
      )}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}
