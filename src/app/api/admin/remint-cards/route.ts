import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { mintCardToUser, getPublicClient } from "@/lib/chain"
import { CONTRACTS, areContractsDeployed } from "@/lib/contracts"
import { logger } from "@/lib/logger"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"
import { isAdminSecretValid, logAdminAction, auditAdminCall } from "@/lib/admin-auth"
import { enforceRateLimit } from "@/lib/rate-limit"

export const maxDuration = 60

// POST /api/admin/remint-cards — reconciliation pass over the player_cards
// table. For every card with a token_id, if its DB owner doesn't hold the
// NFT on-chain, mint one to them. Auto-registers unregistered players.
//
// Use this when a pack-claim mint silently failed (eg. wallet wasn't synced)
// or when migrating from a stale chain state.
export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "admin")
  if (rl) return rl

  const body = await req.json().catch(() => ({ secret: "" }))
  const secret = body?.secret
  const endpoint = "/api/admin/remint-cards"

  if (!isAdminSecretValid(secret)) {
    await logAdminAction({ req, endpoint, payload: null, secret, status: 401, error: "Unauthorized" })
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  return auditAdminCall({ req, endpoint, body, secret }, async () => {
    const db = getServiceClient()
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
    if (!areContractsDeployed()) return NextResponse.json({ error: "Cards contract not deployed" }, { status: 500 })

    try {
      const { data: cards, error } = await db
        .from("player_cards")
        .select("id, token_id, owner_id, player_id")
        .not("token_id", "is", null)

      if (error) return supabaseErrorResponse(error, "remint-cards: select player_cards failed")
      if (!cards || cards.length === 0) {
        return NextResponse.json({ success: true, message: "No cards to remint", reminted: 0 })
      }

      const ownerIds = [...new Set(cards.map((c) => c.owner_id))]
      const { data: users } = await db.from("users").select("id, wallet_address").in("id", ownerIds)

      const walletMap = new Map<string, string>()
      for (const u of users || []) {
        if (u.wallet_address?.startsWith("0x")) walletMap.set(u.id, u.wallet_address)
      }

      const publicClient = getPublicClient()
      let reminted = 0
      let skipped = 0
      let failed = 0

      for (const card of cards) {
        const wallet = walletMap.get(card.owner_id)
        if (!wallet) { skipped++; continue }

        try {
          const balance = await publicClient.readContract({
            address: CONTRACTS.playerCards.address,
            abi: CONTRACTS.playerCards.abi,
            functionName: "balanceOf",
            args: [wallet as `0x${string}`, BigInt(card.token_id)],
          })
          if (Number(balance) > 0) { skipped++; continue }
        } catch (e) {
          // Read failed — try to mint anyway
          logger.warn("remint: balanceOf failed, attempting mint", { cardId: card.id, error: e instanceof Error ? e.message : String(e) })
        }

        const r = await mintCardToUser(wallet, card.token_id)
        if (r.success) {
          reminted++
          logger.info("Reminted card", { cardId: card.id, tokenId: card.token_id, wallet, txHash: r.txHash })
        } else {
          failed++
          logger.error("Remint failed", { cardId: card.id, tokenId: card.token_id, error: r.error, txHash: r.txHash })
        }
      }

      return NextResponse.json({ success: true, totalCards: cards.length, reminted, skipped, failed })
    } catch (err) {
      return errorResponse(err, "Remint error")
    }
  })
}
