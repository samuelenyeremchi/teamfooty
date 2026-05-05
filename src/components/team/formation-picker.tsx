"use client"

// Formation picker — toggleable strip of all available formations.
// Tapping a formation card calls onChange and the parent collapses
// the picker. Active formation gets a primary border + tinted bg;
// each card shows the formation label (e.g. "1-3-3-1") with a one-
// liner description.

import { FORMATIONS, type FormationConfig } from "@/lib/formations"
import { cn } from "@/lib/utils"

interface FormationPickerProps {
  currentFormationId: string
  onChange: (formation: FormationConfig) => void
}

export function FormationPicker({ currentFormationId, onChange }: FormationPickerProps) {
  return (
    <div className="px-5 md:px-10 pt-5 pb-1">
      <div className="tf-card p-4 flex flex-wrap gap-2">
        {FORMATIONS.map((f) => (
          <button
            key={f.id}
            onClick={() => onChange(f)}
            className={cn(
              "rounded-md border text-left px-4 py-2.5 transition-colors",
              currentFormationId === f.id
                ? "border-primary bg-primary/10"
                : "border-border-subtle hover:border-border-soft hover:bg-surface-elevated",
            )}
          >
            <div className={cn("serif tab text-base", currentFormationId === f.id ? "text-primary" : "text-text-primary")}>
              {f.label}
            </div>
            <div className="text-[11px] text-muted mt-0.5">{f.description}</div>
          </button>
        ))}
      </div>
    </div>
  )
}
