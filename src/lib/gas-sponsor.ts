// Gas sponsoring via Base Paymaster
// Users never pay gas — the platform sponsors all transactions
// Uses Coinbase Developer Platform's Paymaster for Base

import { createPublicClient, http } from "viem"
import { baseSepolia } from "viem/chains"

// Coinbase Paymaster endpoint for Base Sepolia
// In production, use the mainnet paymaster URL
const PAYMASTER_URL = process.env.NEXT_PUBLIC_PAYMASTER_URL || "https://api.developer.coinbase.com/rpc/v1/base-sepolia"
const PAYMASTER_API_KEY = process.env.NEXT_PUBLIC_PAYMASTER_API_KEY || ""

// Paymaster configuration for Privy embedded wallets
// Pass this to Privy's sendTransaction config
export function getPaymasterConfig() {
  if (!PAYMASTER_API_KEY) return null

  return {
    paymasterUrl: `${PAYMASTER_URL}/${PAYMASTER_API_KEY}`,
    policy: {
      // Sponsor all transactions from our contracts
      allowlist: [
        // TeamFootyCards contract
        "0xD37B7BbB31C5A9DC53fdd0e2FaD57C8276eB8746",
        // TeamFootyPrizePool contract
        "0xE89c36da373aA52f185158036A0c8A69dd2aEa3e",
      ],
    },
  }
}

// Estimate gas for a transaction (useful for showing users what they'd pay without sponsoring)
export async function estimateGasCost(txData: {
  to: `0x${string}`
  data: `0x${string}`
  value?: bigint
}): Promise<{ gasEstimate: bigint; gasCostETH: string }> {
  const client = createPublicClient({
    chain: baseSepolia,
    transport: http(),
  })

  try {
    const gasEstimate = await client.estimateGas({
      ...txData,
      account: "0x0000000000000000000000000000000000000001" as `0x${string}`,
    })

    const gasPrice = await client.getGasPrice()
    const gasCost = gasEstimate * gasPrice

    return {
      gasEstimate,
      gasCostETH: (Number(gasCost) / 1e18).toFixed(6),
    }
  } catch {
    return { gasEstimate: BigInt(0), gasCostETH: "0" }
  }
}

// Check if gas sponsoring is available
export function isGasSponsoringEnabled(): boolean {
  return PAYMASTER_API_KEY !== ""
}
