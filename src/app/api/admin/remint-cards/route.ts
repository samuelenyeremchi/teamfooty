import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { getAdminWalletClient } from "@/lib/chain"
import { CONTRACTS } from "@/lib/contracts"
import { logger } from "@/lib/logger"

// POST /api/admin/remint-cards — re-mint cards on-chain for users whose mint silently failed
// (e.g. pack claimed before register-players was called on the contract)
// Requires CRON_SECRET or first 10 chars of ADMIN_PRIVATE_KEY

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
    // Find all cards with token_id set (claimed) where the owner has a wallet address
    const { data: cards, error } = await db
      .from("player_cards")
      .select("id, token_id, owner_id, player_id")
      .not("token_id", "is", null)

    if (error) throw error
    if (!cards || cards.length === 0) {
      return NextResponse.json({ success: true, message: "No cards to remint", reminted: 0 })
    }

    // Get wallet addresses for all owners
    const ownerIds = [...new Set(cards.map((c) => c.owner_id))]
    const { data: users } = await db
      .from("users")
      .select("id, wallet_address")
      .in("id", ownerIds)

    const walletMap = new Map<string, string>()
    for (const u of users || []) {
      if (u.wallet_address?.startsWith("0x")) {
        walletMap.set(u.id, u.wallet_address)
      }
    }

    // Check on-chain balance for each user/token pair and mint if missing
    const publicClient = (await import("viem")).createPublicClient({
      chain: (await import("@/lib/contracts")).BASE_SEPOLIA,
      transport: (await import("viem")).http(),
    })

    let reminted = 0
    let skipped = 0
    let failed = 0
    const results: Array<{ cardId: string; tokenId: number; wallet: string; status: string }> = []

    for (const card of cards) {
      const wallet = walletMap.get(card.owner_id)
      if (!wallet) {
        skipped++
        continue
      }

      try {
        // Check on-chain balance
        const balance = await publicClient.readContract({
          address: CONTRACTS.playerCards.address,
          abi: CONTRACTS.playerCards.abi,
          functionName: "balanceOf",
          args: [wallet as `0x${string}`, BigInt(card.token_id)],
        })

        if (Number(balance) > 0) {
          skipped++
          continue // Already minted on-chain
        }

        // Mint the missing card
        const txHash = await client.writeContract({
          address: CONTRACTS.playerCards.address,
          abi: CONTRACTS.playerCards.abi,
          functionName: "adminMint",
          args: [wallet as `0x${string}`, BigInt(card.token_id), BigInt(1)],
        })

        reminted++
        results.push({ cardId: card.id, tokenId: card.token_id, wallet, status: `minted: ${txHash}` })
        logger.info("Reminted card on-chain", { cardId: card.id, tokenId: card.token_id, wallet, txHash })
      } catch (err) {
        failed++
        results.push({ cardId: card.id, tokenId: card.token_id, wallet, status: `failed: ${err instanceof Error ? err.message : String(err)}` })
        logger.error("Remint failed for card", { cardId: card.id, error: err instanceof Error ? err.message : String(err) })
      }
    }

    return NextResponse.json({
      success: true,
      totalCards: cards.length,
      reminted,
      skipped,
      failed,
      results,
    })
  } catch (err) {
    logger.error("Remint cards error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
