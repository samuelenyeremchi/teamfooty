"use client"

import { useState, useEffect } from "react"

// Hook to read prize pool balance from the database (via marketplace API)
export function usePrizePool() {
  const [balance, setBalance] = useState("0.00")
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetchBalance() {
      try {
        const res = await fetch("/api/marketplace")
        const data = await res.json()
        const pool = data.stats?.prizePool || 0
        setBalance(Number(pool).toFixed(2))
      } catch {
        // keep 0.00
      } finally {
        setLoading(false)
      }
    }

    fetchBalance()
    const interval = setInterval(fetchBalance, 30000)
    return () => clearInterval(interval)
  }, [])

  return { balance, loading }
}
