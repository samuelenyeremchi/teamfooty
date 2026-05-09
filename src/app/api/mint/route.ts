import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { logger } from "@/lib/logger"
import { errorResponse } from "@/lib/api-errors"
import { mintCardsForUser } from "@/lib/chain"
import { mintSchema, parseBody } from "@/lib/api-schemas"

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
    const body = await req.json().catch(() => null)
    const v = parseBody(mintSchema, body)
    if (v.error) return v.error
    const { userId, cardIds } = v.data
    // Body's walletAddress is intentionally ignored. The previous
    // "prefer input, fall back to DB" pattern let a caller redirect
    // the on-chain mint to any 0x address — combined with JIT-mint-
    // on-list in marketplace, that produced on-chain token duplication.
    // The DB is now the only source of truth for the destination
    // wallet. Schema still accepts the field so old clients don't
    // break.

    // Verify userId belongs to authenticated user
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 })
      }
    }

    const { data: userRow } = await db.from("users").select("wallet_address").eq("id", userId).single()
    const walletAddress: string | null = userRow?.wallet_address || null

    // Verify cards belong to user. `minted_at` filters out cards we've
    // already successfully minted on a previous call — if a client
    // double-fires /api/mint with the same cardIds (network blip, hard
    // retry), the second call sees an empty list and returns a clean
    // 0-minted success rather than re-issuing on-chain mints. See
    // migration 057.
    const { data: cards } = await db
      .from("player_cards")
      .select("id, player_id, token_id, minted_at")
      .in("id", cardIds)
      .eq("owner_id", userId)

    if (!cards || cards.length === 0) {
      return NextResponse.json({ error: "No valid cards found" }, { status: 404 })
    }

    const unmintedCards = cards.filter((c) => c.minted_at == null)
    if (unmintedCards.length === 0) {
      return NextResponse.json({
        success: true,
        minted: 0,
        message: "All requested cards already minted",
        onChain: true,
      })
    }

    // Persist deterministic token IDs for any cards still missing them
    const tokenAssignments = unmintedCards.map((c) => ({
      id: c.id,
      tokenId: c.token_id ?? playerIdToTokenId(c.player_id),
    }))
    await Promise.all(
      unmintedCards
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

    // Stamp minted_at for cards whose tokenId did NOT appear in result.failed.
    // Conservative on partial failure: if two cards share a tokenId and that
    // tokenId failed once but succeeded once mid-batch, neither row is
    // stamped, and the next retry will re-mint both. On Sepolia an extra
    // mint is harmless; on mainnet this trades off against a more complex
    // per-instance success map.
    const failedTokenIds = new Set<number>(result.failed)
    const cardsToStamp = tokenAssignments
      .filter((t) => !failedTokenIds.has(t.tokenId))
      .map((t) => t.id)
    if (cardsToStamp.length > 0) {
      const { error: stampErr } = await db
        .from("player_cards")
        .update({ minted_at: new Date().toISOString() })
        .in("id", cardsToStamp)
      if (stampErr) {
        logger.warn("/api/mint: stamp minted_at failed", { userId, cardsToStamp: cardsToStamp.length, error: stampErr.message })
      }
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
    return errorResponse(err, "Mint error")
  }
}
