import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { getAdminWalletClient, getPublicClient } from "@/lib/chain"
import { CONTRACTS } from "@/lib/contracts"
import { logger } from "@/lib/logger"

export const maxDuration = 60

// POST /api/admin/remint-cards — mint all missing cards on-chain
// Self-healing: auto-registers unregistered players before minting
export async function POST(req: NextRequest) {
  const { secret } = await req.json().catch(() => ({ secret: "" }))
  if (secret !== process.env.CRON_SECRET && secret !== process.env.ADMIN_PRIVATE_KEY?.slice(0, 10)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const client = getAdminWalletClient()
  if (!client) return NextResponse.json({ error: "ADMIN_PRIVATE_KEY not configured" }, { status: 500 })

  try {
    const { data: cards, error } = await db
      .from("player_cards")
      .select("id, token_id, owner_id, player_id")
      .not("token_id", "is", null)

    if (error) throw error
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
    let registered = 0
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

        // Try adminMint, auto-register if needed
        try {
          await client.writeContract({
            address: CONTRACTS.playerCards.address,
            abi: CONTRACTS.playerCards.abi,
            functionName: "adminMint",
            args: [wallet as `0x${string}`, BigInt(card.token_id), BigInt(1)],
          })
        } catch (mintErr) {
          const msg = mintErr instanceof Error ? mintErr.message : String(mintErr)
          if (msg.includes("Player not registered")) {
            // Auto-register and retry
            const regHash = await client.writeContract({
              address: CONTRACTS.playerCards.address,
              abi: CONTRACTS.playerCards.abi,
              functionName: "registerPlayers",
              args: [[BigInt(card.token_id)], [BigInt(10000)]],
            })
            await publicClient.waitForTransactionReceipt({ hash: regHash })
            await client.writeContract({
              address: CONTRACTS.playerCards.address,
              abi: CONTRACTS.playerCards.abi,
              functionName: "adminMint",
              args: [wallet as `0x${string}`, BigInt(card.token_id), BigInt(1)],
            })
            registered++
          } else {
            throw mintErr
          }
        }

        reminted++
        logger.info("Reminted card", { cardId: card.id, tokenId: card.token_id, wallet })
      } catch (err) {
        failed++
        logger.error("Remint failed", { cardId: card.id, tokenId: card.token_id, error: err instanceof Error ? err.message : String(err) })
      }
    }

    return NextResponse.json({ success: true, totalCards: cards.length, reminted, registered, skipped, failed })
  } catch (err) {
    logger.error("Remint error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
