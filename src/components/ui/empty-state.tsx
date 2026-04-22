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
  className?: string
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  size = "md",
  className,
}: EmptyStateProps) {
  const isSm = size === "sm"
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
            "flex items-center justify-center rounded-full bg-foreground/5 text-muted",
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
        <p className="text-muted text-sm max-w-xs leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}
