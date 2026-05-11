import { NextRequest, NextResponse } from "next/server"
import { ALL_PLAYERS } from "@/data/players"
import { getAdminWalletClient, getPublicClient, runOnAdminWallet } from "@/lib/chain"
import { CONTRACTS } from "@/lib/contracts"
import { logger } from "@/lib/logger"
import { errorResponse } from "@/lib/api-errors"
import { requireAdmin } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"

// Up to ~5 min — 1616 player-existence reads + 33 batches of write
// txs with throttle pushes well past the 60 sec Pro-tier default.
export const maxDuration = 300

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

  return requireAdmin({ req, endpoint: "/api/admin/register-players", body }, async () => {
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

      // Batch register only unregistered players. Throttle between
      // batches to stay under RPC rate limits — Base Sepolia's public
      // endpoint and most free tiers cap around 5-10 req/sec, and
      // each batch fires multiple eth_* calls (nonce read, write,
      // receipt). 500ms gap keeps us safe.
      const BATCH_SIZE = 50
      const BATCH_DELAY_MS = 500
      const results: string[] = []
      let succeeded = 0
      let failed = 0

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
          succeeded += batch.length
          logger.info(`Registered players batch ${i / BATCH_SIZE + 1}`, { txHash, count: batch.length })
        } catch (err) {
          logger.error(`Failed to register batch ${i / BATCH_SIZE + 1}`, { error: err instanceof Error ? err.message : String(err) })
          results.push(`FAILED: ${err instanceof Error ? err.message : String(err)}`)
          failed += batch.length
        }

        if (i + BATCH_SIZE < unregistered.length) {
          await new Promise((r) => setTimeout(r, BATCH_DELAY_MS))
        }
      }

      return NextResponse.json({
        success: failed === 0,
        totalPlayers: ALL_PLAYERS.length,
        alreadyRegistered: ALL_PLAYERS.length - unregistered.length,
        attempted: unregistered.length,
        succeeded,
        failed,
        batches: results.length,
        txHashes: results,
        note: failed > 0
          ? "Some batches failed — typically RPC rate-limit. Set BASE_SEPOLIA_RPC_URL to a private endpoint (Alchemy / QuickNode) and re-run; idempotent."
          : undefined,
      })
    } catch (err) {
      return errorResponse(err, "Register players error")
    }
  })
}
