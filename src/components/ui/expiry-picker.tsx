"use client"

import { cn } from "@/lib/utils"

// Expiry picker — a number input + unit dropdown.
//
//   [  2  ] [ weeks ▾ ]
//
// One control covers the whole "1h / 1d / 1w / 6m" preset spectrum
// without a long pill row. The user types the qty; the dropdown
// holds the unit. Output is converted to fractional days so it lands
// on the same `durationDays` API the marketplace already accepts.
//
// `allowKeep` adds a "Keep current" checkbox above the picker. When
// ticked the value is null and the API leaves the existing expiry
// untouched (used when editing a price without resetting the clock).

type Unit = "hour" | "day" | "week" | "month"

const UNIT_DAYS: Record<Unit, number> = {
  hour: 1 / 24,
  day: 1,
  week: 7,
  month: 30,
}

const UNIT_LABELS: Record<Unit, { singular: string; plural: string }> = {
  hour: { singular: "hour", plural: "hours" },
  day: { singular: "day", plural: "days" },
  week: { singular: "week", plural: "weeks" },
  month: { singular: "month", plural: "months" },
}

// Decompose a fractional-day value back into qty + unit so the picker
// can re-mount with whatever the caller stored. Picks the largest unit
// that divides cleanly, falling back to days.
function toQtyUnit(days: number): { qty: number; unit: Unit } {
  if (!Number.isFinite(days) || days <= 0) return { qty: 1, unit: "week" }
  if (days < 1) {
    // Sub-day — express as hours.
    return { qty: Math.max(1, Math.round(days * 24)), unit: "hour" }
  }
  if (days % 30 === 0) return { qty: days / 30, unit: "month" }
  if (days % 7 === 0) return { qty: days / 7, unit: "week" }
  return { qty: days, unit: "day" }
}

interface ExpiryPickerProps {
  // null = keep current (only meaningful when allowKeep is true)
  value: number | null
  onChange: (days: number | null) => void
  allowKeep?: boolean
  id?: string
}

export function ExpiryPicker({ value, onChange, allowKeep = false, id }: ExpiryPickerProps) {
  const initial = value != null ? toQtyUnit(value) : { qty: 1, unit: "week" as Unit }
  // Local state for qty/unit so the user can type freely without each
  // keystroke firing a parent re-render. We push to onChange on commit.
  const qty = initial.qty
  const unit = initial.unit
  const isKept = value === null

  const commit = (nextQty: number, nextUnit: Unit) => {
    const days = nextQty * UNIT_DAYS[nextUnit]
    onChange(days)
  }

  return (
    <div className="space-y-2">
      {allowKeep && (
        <label className="flex items-center gap-2 text-xs text-muted">
          <input
            type="checkbox"
            checked={isKept}
            onChange={(e) => {
              if (e.target.checked) onChange(null)
              else commit(qty, unit)
            }}
            className="accent-primary"
          />
          Keep current expiry
        </label>
      )}
      <div className={cn("flex items-stretch gap-2", isKept && "opacity-40 pointer-events-none")}>
        <input
          id={id}
          type="number"
          min={1}
          step={1}
          value={qty}
          onChange={(e) => {
            const next = Math.max(1, Math.floor(Number(e.target.value) || 1))
            commit(next, unit)
          }}
          className="w-20 bg-background border border-card-border rounded-lg px-3 py-2 text-foreground text-sm font-semibold focus:outline-none focus:border-primary"
          aria-label="Expiry quantity"
        />
        <select
          value={unit}
          onChange={(e) => commit(qty, e.target.value as Unit)}
          className="flex-1 bg-background border border-card-border rounded-lg px-3 py-2 text-foreground text-sm focus:outline-none focus:border-primary"
          aria-label="Expiry unit"
        >
          {(Object.keys(UNIT_LABELS) as Unit[]).map((u) => {
            const label = qty === 1 ? UNIT_LABELS[u].singular : UNIT_LABELS[u].plural
            return (
              <option key={u} value={u}>
                {label}
              </option>
            )
          })}
        </select>
      </div>
    </div>
  )
}
