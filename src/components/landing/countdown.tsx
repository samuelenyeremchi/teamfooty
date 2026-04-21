"use client"

import { useState, useEffect } from "react"
import { WORLD_CUP_START, getCountdown } from "@/lib/utils"

export function Countdown() {
  const [countdown, setCountdown] = useState(getCountdown(WORLD_CUP_START))

  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown(getCountdown(WORLD_CUP_START))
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
          <div className="bg-card border border-card-border rounded-xl px-2 py-2 sm:px-5 sm:py-3 min-w-[52px] sm:min-w-[80px]">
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
