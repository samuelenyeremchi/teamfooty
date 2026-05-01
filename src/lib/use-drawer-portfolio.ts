"use client"

import { useEffect, useState } from "react"
import { useAppStore } from "@/lib/store"

// Lightweight portfolio fetch for the mobile drawer header.
// Fetches the same /api/portfolio total used by the profile block,
// but exposes only the headline number — the drawer chip is a
// glance-value, not a full breakdown.

interface DrawerPortfolio {
  total: number
}

export function useDrawerPortfolio(): DrawerPortfolio | null {
  const { userId } = useAppStore()
  const [data, setData] = useState<DrawerPortfolio | null>(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    fetch(`/api/portfolio?userId=${encodeURIComponent(userId)}`)
      .then((r) => r.json())
      .then((d: { total?: number }) => {
        if (!cancelled) setData({ total: Number(d?.total) || 0 })
      })
      .catch(() => {
        // Non-fatal — drawer falls back to "—".
      })
    return () => { cancelled = true }
  }, [userId])

  return userId ? data : null
}
