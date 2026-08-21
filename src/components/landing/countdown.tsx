"use client"

import { useState, useEffect } from "react"
import { LAUNCH_AT, getCountdown } from "@/lib/utils"

// Live countdown to launch (LAUNCH_AT), not to kickoff — the
// season is already under way; the product isn't open yet. Renders zeros on first SSR/CSR
// pass and populates with the real distance only after mount — that
// way the server-rendered HTML and the client's first paint match
// exactly, no hydration warning, even when the SSR'd HTML has been
// sitting in a build cache or edge cache for a while.
//
// The brief "00 00 00 00 → real values" flash is well under 100ms
// on real devices and far less disruptive than the alternatives
// (suppressHydrationWarning leaves stale values visible for a
// second, or worse, an entire interval tick).

type CountdownState = ReturnType<typeof getCountdown>

const PLACEHOLDER: CountdownState = { days: 0, hours: 0, minutes: 0, seconds: 0 }

export function Countdown() {
  const [countdown, setCountdown] = useState<CountdownState>(PLACEHOLDER)

  useEffect(() => {
    // Initial populate on mount + 1s interval thereafter. The lint
    // rule that warns against set-state-in-effect targets sync state
    // updates that cause an extra render — irrelevant for a timer
    // callback, which is an async user-driven update by design.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCountdown(getCountdown(LAUNCH_AT))
    const timer = setInterval(() => {
      setCountdown(getCountdown(LAUNCH_AT))
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  const units = [
    { label: "Days", value: countdown.days },
    { label: "Hours", value: countdown.hours },
    { label: "Mins", value: countdown.minutes },
    { label: "Secs", value: countdown.seconds },
  ]

  return (
    // 4 units × 60px min-width = 240px; adding gap-3 (36px total) + parent
    // p-6 (48px) overflowed a 320px viewport (iPhone SE). Tightened the
    // mobile min-width + gap so the four tiles fit inside a card at 320px.
    <div className="flex gap-2 sm:gap-4">
      {units.map((unit) => (
        <div key={unit.label} className="text-center">
          <div className="bg-card border border-card-border rounded-md px-2 py-2 sm:px-5 sm:py-3 min-w-[52px] sm:min-w-[80px]">
            <span className="text-2xl sm:text-4xl font-black text-foreground tabular-nums">
              {String(unit.value).padStart(2, "0")}
            </span>
          </div>
          <span className="text-[10px] sm:text-xs text-muted mt-1 block font-medium uppercase tracking-wide">
            {unit.label}
          </span>
        </div>
      ))}
    </div>
  )
}
