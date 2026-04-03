"use client"

import { useState, useEffect } from "react"
import { createPublicClient, http, formatEther } from "viem"
import { CONTRACTS, areContractsDeployed, BASE_SEPOLIA } from "./contracts"

// Hook to read prize pool balance from on-chain
// Falls back to $0.00 if contracts aren't deployed yet

export function usePrizePool() {
  const [balance, setBalance] = useState("0.00")
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!areContractsDeployed()) {
      setLoading(false)
      return
    }

    const client = createPublicClient({
      chain: BASE_SEPOLIA as never,
      transport: http(),
    })

    async function fetchBalance() {
      try {
        const result = await client.readContract({
          address: CONTRACTS.prizePool.address,
          abi: CONTRACTS.prizePool.abi,
          functionName: "poolBalance",
        })
        setBalance(parseFloat(formatEther(result as bigint)).toFixed(2))
      } catch (err) {
        console.error("Failed to read prize pool:", err)
      } finally {
        setLoading(false)
      }
    }

    fetchBalance()
    // Poll every 30 seconds
    const interval = setInterval(fetchBalance, 30000)
    return () => clearInterval(interval)
  }, [])

  return { balance, loading }
}
