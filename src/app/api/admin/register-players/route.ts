import { NextRequest, NextResponse } from "next/server"
import { ALL_PLAYERS } from "@/data/players"
import { getAdminWalletClient } from "@/lib/chain"
import { CONTRACTS } from "@/lib/contracts"
import { logger } from "@/lib/logger"

// Deterministic token ID from player ID (must match mint API logic)
function playerIdToTokenId(playerId: string): number {
  let hash = 0
  for (let i = 0; i < playerId.length; i++) {
    hash = ((hash << 5) - hash) + playerId.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

// POST /api/admin/register-players — register all players on the ERC-1155 contract
// Must be called once after deploying a new cards contract
// Requires ADMIN_PRIVATE_KEY env var
export async function POST(req: NextRequest) {
  // Simple admin auth via secret
  const { secret } = await req.json().catch(() => ({ secret: "" }))
  if (secret !== process.env.CRON_SECRET && secret !== process.env.ADMIN_PRIVATE_KEY?.slice(0, 10)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const client = getAdminWalletClient()
  if (!client) return NextResponse.json({ error: "ADMIN_PRIVATE_KEY not configured" }, { status: 500 })

  try {
    // Generate token IDs for all players
    const tokenIds = ALL_PLAYERS.map((p) => BigInt(playerIdToTokenId(p.id)))
    const supplies = ALL_PLAYERS.map(() => BigInt(10000)) // 10k supply per player

    // Batch register (may need to split if too many for one tx)
    const BATCH_SIZE = 50
    const results: string[] = []

    for (let i = 0; i < tokenIds.length; i += BATCH_SIZE) {
      const batchTokenIds = tokenIds.slice(i, i + BATCH_SIZE)
      const batchSupplies = supplies.slice(i, i + BATCH_SIZE)

      try {
        const txHash = await client.writeContract({
          address: CONTRACTS.playerCards.address,
          abi: CONTRACTS.playerCards.abi,
          functionName: "registerPlayers",
          args: [batchTokenIds, batchSupplies],
        })
        results.push(txHash)
        logger.info(`Registered players batch ${i / BATCH_SIZE + 1}`, { txHash, count: batchTokenIds.length })
      } catch (err) {
        logger.error(`Failed to register batch ${i / BATCH_SIZE + 1}`, { error: err instanceof Error ? err.message : String(err) })
        results.push(`FAILED: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    return NextResponse.json({
      success: true,
      totalPlayers: ALL_PLAYERS.length,
      batches: results.length,
      txHashes: results,
    })
  } catch (err) {
    logger.error("Register players error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
