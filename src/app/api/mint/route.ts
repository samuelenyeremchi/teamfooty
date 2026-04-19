import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { mintCardsForUser } from "@/lib/chain"

// POST /api/mint — mint cards on-chain after pack claim.
// Used as a retry path: when the wallet wasn't synced at pack-claim time,
// or when the on-chain mint partially failed, the frontend calls this once
// the wallet is available.

function playerIdToTokenId(playerId: string): number {
  let hash = 0
  for (let i = 0; i < playerId.length; i++) {
    hash = ((hash << 5) - hash) + playerId.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mint")
  if (rl) return rl

  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  try {
    const { userId, cardIds, walletAddress: walletAddressInput } = await req.json()
    if (!userId || !cardIds) {
      return NextResponse.json({ error: "userId and cardIds required" }, { status: 400 })
    }

    // Verify userId belongs to authenticated user
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 })
      }
    }

    // Resolve wallet address — prefer input, fall back to DB lookup
    let walletAddress: string | null = null
    if (walletAddressInput && walletAddressInput !== "pending" && walletAddressInput.startsWith("0x")) {
      walletAddress = walletAddressInput
    } else {
      const { data: userRow } = await db.from("users").select("wallet_address").eq("id", userId).single()
      walletAddress = userRow?.wallet_address || null
    }

    // Verify cards belong to user
    const { data: cards } = await db
      .from("player_cards")
      .select("id, player_id, token_id")
      .in("id", cardIds)
      .eq("owner_id", userId)

    if (!cards || cards.length === 0) {
      return NextResponse.json({ error: "No valid cards found" }, { status: 404 })
    }

    // Persist deterministic token IDs for any cards still missing them
    const tokenAssignments = cards.map((c) => ({
      id: c.id,
      tokenId: c.token_id ?? playerIdToTokenId(c.player_id),
    }))
    await Promise.all(
      cards
        .filter((c) => !c.token_id)
        .map((c) =>
          db.from("player_cards").update({ token_id: playerIdToTokenId(c.player_id) }).eq("id", c.id),
        ),
    )

    if (!walletAddress?.startsWith("0x")) {
      return NextResponse.json({
        success: true,
        minted: 0,
        tokenIds: tokenAssignments.map((t) => t.tokenId),
        message: "Cards recorded (on-chain mint skipped: no wallet address)",
        onChain: false,
      })
    }

    const result = await mintCardsForUser(walletAddress, tokenAssignments.map((t) => t.tokenId))
    if (!result.success) {
      logger.warn("/api/mint: partial or full failure", { userId, walletAddress, error: result.error, failed: result.failed })
    }

    return NextResponse.json({
      success: true,
      minted: result.minted,
      failedTokenIds: result.failed,
      txHashes: result.txHashes,
      onChain: result.minted > 0,
      error: result.error,
    })
  } catch (err) {
    logger.error("Mint error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
