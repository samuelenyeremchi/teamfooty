import { cn } from "@/lib/utils"
import { InputHTMLAttributes, ReactNode, forwardRef, useId } from "react"

// Shared input primitive. Previously every form inlined its own
// `className="bg-background border border-card-border rounded-md ..."`
// recipe; extracting it here means one place to tune focus rings,
// error states, icon slots, and token-aware surfaces.
//
// Design notes
// - Native label association via htmlFor/id. If an id isn't passed we
//   generate a stable one via useId so label + input always link up.
// - `invalid` + `error` work together: pass `invalid` to paint the
//   danger border; pass `error` (string) to render a message below.
// - leftIcon / rightIcon slots accept any ReactNode (typically a
//   Lucide icon at w-4 h-4). The field stays single-row; icons sit
//   inside the padding so the text caret doesn't overlap.

interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "size"> {
  label?: string
  hint?: string
  error?: string
  invalid?: boolean
  leftIcon?: ReactNode
  rightIcon?: ReactNode
  /** Visual size. Defaults to md (matches Button's md sizing). */
  size?: "sm" | "md"
  /** Extra class on the wrapping <div>. The className prop passes
   *  through to the <input> itself (matching native convention). */
  wrapperClassName?: string
}

const SIZE_CLASSES = {
  sm: "px-3 py-1.5 text-sm",
  md: "px-4 py-2.5 text-sm",
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      id: idProp,
      label,
      hint,
      error,
      invalid,
      leftIcon,
      rightIcon,
      size = "md",
      className,
      wrapperClassName,
      ...props
    },
    ref,
  ) => {
    const autoId = useId()
    const id = idProp ?? autoId
    const isInvalid = invalid || !!error

    return (
      <div className={cn("w-full", wrapperClassName)}>
        {label && (
          <label
            htmlFor={id}
            className="block text-muted text-xs font-medium mb-1.5"
          >
            {label}
          </label>
        )}

        <div
          className={cn(
            "relative flex items-center",
            "bg-background border rounded-md",
            "transition-colors duration-150",
            isInvalid
              ? "border-state-danger/60 focus-within:border-state-danger"
              : "border-card-border focus-within:border-primary",
          )}
        >
          {leftIcon && (
            <span
              className="pl-3 pr-0 shrink-0 text-muted [&>svg]:w-4 [&>svg]:h-4"
              aria-hidden
            >
              {leftIcon}
            </span>
          )}

          <input
            ref={ref}
            id={id}
            aria-invalid={isInvalid || undefined}
            aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
            className={cn(
              "flex-1 bg-transparent outline-none text-foreground placeholder:text-muted",
              "disabled:opacity-60 disabled:cursor-not-allowed",
              SIZE_CLASSES[size],
              leftIcon && "pl-2",
              rightIcon && "pr-2",
              className,
            )}
            {...props}
          />

          {rightIcon && (
            <span
              className="pr-3 pl-0 shrink-0 text-muted [&>svg]:w-4 [&>svg]:h-4"
              aria-hidden
            >
              {rightIcon}
            </span>
          )}
        </div>

        {error ? (
          <p id={`${id}-error`} role="alert" className="text-state-danger text-xs mt-1.5">
            {error}
          </p>
        ) : hint ? (
          <p id={`${id}-hint`} className="text-muted text-xs mt-1.5">
            {hint}
          </p>
        ) : null}
      </div>
    )
  },
)
Input.displayName = "Input"

export type { InputProps }
