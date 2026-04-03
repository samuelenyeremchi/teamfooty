"use client"

import { useCallback, useState } from "react"
import { usePrivy, useWallets } from "@privy-io/react-auth"
import { createWalletClient, createPublicClient, http, custom, encodeFunctionData } from "viem"
import { baseSepolia } from "viem/chains"
import { isPrivyConfigured } from "./env"
import { CONTRACTS } from "./contracts"

// Hook for wallet-based transactions
// Returns wallet client + helper functions for on-chain actions

export function useWallet() {
  const [txPending, setTxPending] = useState(false)
  const [lastTxHash, setLastTxHash] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (!isPrivyConfigured()) {
    return {
      address: null,
      isConnected: false,
      txPending: false,
      lastTxHash: null,
      error: null,
      mintPack: async () => null,
      listCard: async () => null,
      buyCard: async () => null,
      depositToPrizePool: async () => null,
    }
  }

  // eslint-disable-next-line react-hooks/rules-of-hooks
  return usePrivyWallet()
}

function usePrivyWallet() {
  const { user } = usePrivy()
  const { wallets } = useWallets()
  const [txPending, setTxPending] = useState(false)
  const [lastTxHash, setLastTxHash] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const embeddedWallet = wallets.find((w) => w.walletClientType === "privy")
  const address = embeddedWallet?.address || user?.wallet?.address || null

  const getWalletClient = useCallback(async () => {
    if (!embeddedWallet) throw new Error("No wallet connected")
    const provider = await embeddedWallet.getEthereumProvider()
    return createWalletClient({
      chain: baseSepolia,
      transport: custom(provider),
    })
  }, [embeddedWallet])

  // Mint a pack of cards on-chain
  const mintPack = useCallback(async (userAddress: string, playerIds: string[]): Promise<string | null> => {
    setTxPending(true)
    setError(null)
    try {
      const client = await getWalletClient()
      const [account] = await client.getAddresses()

      // Map player IDs to token IDs (same logic as minting.ts)
      const tokenIds = playerIds.map((id) => {
        let hash = 0
        for (let i = 0; i < id.length; i++) {
          hash = ((hash << 5) - hash) + id.charCodeAt(i)
          hash |= 0
        }
        return BigInt(Math.abs(hash))
      })

      const hash = await client.writeContract({
        address: CONTRACTS.playerCards.address,
        abi: [{
          name: "mintPack",
          type: "function",
          stateMutability: "nonpayable",
          inputs: [
            { name: "to", type: "address" },
            { name: "tokenIds", type: "uint256[]" },
          ],
          outputs: [],
        }],
        functionName: "mintPack",
        args: [userAddress as `0x${string}`, tokenIds],
        account,
      })

      setLastTxHash(hash)
      setTxPending(false)
      return hash
    } catch (err) {
      setError(String(err))
      setTxPending(false)
      return null
    }
  }, [getWalletClient])

  // Deposit ETH to prize pool
  const depositToPrizePool = useCallback(async (amountWei: bigint): Promise<string | null> => {
    setTxPending(true)
    setError(null)
    try {
      const client = await getWalletClient()
      const [account] = await client.getAddresses()

      const hash = await client.writeContract({
        address: CONTRACTS.prizePool.address,
        abi: [{
          name: "deposit",
          type: "function",
          stateMutability: "payable",
          inputs: [],
          outputs: [],
        }],
        functionName: "deposit",
        args: [],
        value: amountWei,
        account,
      })

      setLastTxHash(hash)
      setTxPending(false)
      return hash
    } catch (err) {
      setError(String(err))
      setTxPending(false)
      return null
    }
  }, [getWalletClient])

  return {
    address,
    isConnected: !!address,
    txPending,
    lastTxHash,
    error,
    mintPack,
    depositToPrizePool,
    getWalletClient,
  }
}
