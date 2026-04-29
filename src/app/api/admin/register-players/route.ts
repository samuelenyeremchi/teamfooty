import { NextRequest, NextResponse } from "next/server"
import { ALL_PLAYERS } from "@/data/players"
import { getAdminWalletClient, getPublicClient, runOnAdminWallet } from "@/lib/chain"
import { CONTRACTS } from "@/lib/contracts"
import { logger } from "@/lib/logger"
import { errorResponse } from "@/lib/api-errors"
import { isAdminSecretValid, logAdminAction, auditAdminCall } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"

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
// Skips already-registered players. Safe to call multiple times.
export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  const body = await req.json().catch(() => ({ secret: "" }))
  const secret = body?.secret
  const endpoint = "/api/admin/register-players"

  if (!isAdminSecretValid(secret)) {
    await logAdminAction({ req, endpoint, payload: null, secret, status: 401, error: "Unauthorized" })
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  return auditAdminCall({ req, endpoint, body, secret }, async () => {
    const client = getAdminWalletClient()
    if (!client) return NextResponse.json({ error: "ADMIN_PRIVATE_KEY not configured" }, { status: 500 })

    try {
      const publicClient = getPublicClient()

      // Check which players are already registered (remainingSupply > 0 means registered)
      const allTokenIds = ALL_PLAYERS.map((p) => ({ playerId: p.id, tokenId: playerIdToTokenId(p.id) }))

      const unregistered: { playerId: string; tokenId: number }[] = []
      for (const entry of allTokenIds) {
        try {
          const supply = await publicClient.readContract({
            address: CONTRACTS.playerCards.address,
            abi: CONTRACTS.playerCards.abi,
            functionName: "remainingSupply",
            args: [BigInt(entry.tokenId)],
          })
          if (Number(supply) === 0) {
            unregistered.push(entry)
          }
        } catch {
          // Can't check — assume unregistered
          unregistered.push(entry)
        }
      }

      if (unregistered.length === 0) {
        return NextResponse.json({ success: true, message: "All players already registered", totalPlayers: ALL_PLAYERS.length, registered: 0 })
      }

      // Batch register only unregistered players
      const BATCH_SIZE = 50
      const results: string[] = []

      for (let i = 0; i < unregistered.length; i += BATCH_SIZE) {
        const batch = unregistered.slice(i, i + BATCH_SIZE)
        const batchTokenIds = batch.map((e) => BigInt(e.tokenId))
        const batchSupplies = batch.map(() => BigInt(10000))

        try {
          const txHash = await runOnAdminWallet("registerPlayersBatch", () =>
            client.writeContract({
              address: CONTRACTS.playerCards.address,
              abi: CONTRACTS.playerCards.abi,
              functionName: "registerPlayers",
              args: [batchTokenIds, batchSupplies],
            })
          )
          results.push(txHash)
          logger.info(`Registered players batch ${i / BATCH_SIZE + 1}`, { txHash, count: batch.length })
        } catch (err) {
          logger.error(`Failed to register batch ${i / BATCH_SIZE + 1}`, { error: err instanceof Error ? err.message : String(err) })
          results.push(`FAILED: ${err instanceof Error ? err.message : String(err)}`)
        }
      }

      return NextResponse.json({
        success: true,
        totalPlayers: ALL_PLAYERS.length,
        alreadyRegistered: ALL_PLAYERS.length - unregistered.length,
        newlyRegistered: unregistered.length,
        batches: results.length,
        txHashes: results,
      })
    } catch (err) {
      return errorResponse(err, "Register players error")
    }
  })
}
