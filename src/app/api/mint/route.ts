import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"

// POST /api/mint — queue cards for on-chain minting
// Called after pack claim when user has a wallet
// In production, this triggers a backend signer to call mintPack() on-chain
// For now, it records the mint request and marks cards with token IDs

export async function POST(req: NextRequest) {
  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  try {
    const { userId, cardIds, walletAddress } = await req.json()
    if (!userId || !cardIds || !walletAddress) {
      return NextResponse.json({ error: "userId, cardIds, and walletAddress required" }, { status: 400 })
    }

    // Verify userId belongs to authenticated user
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 })
      }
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

    // Skip already-minted cards
    const unminted = cards.filter((c) => !c.token_id)
    if (unminted.length === 0) {
      return NextResponse.json({ success: true, message: "All cards already minted", minted: 0 })
    }

    // Generate token IDs (player-based hash — same player always gets same token ID)
    const tokenUpdates = unminted.map((card) => {
      let hash = 0
      for (let i = 0; i < card.player_id.length; i++) {
        hash = ((hash << 5) - hash) + card.player_id.charCodeAt(i)
        hash |= 0
      }
      return { id: card.id, tokenId: Math.abs(hash) }
    })

    // Update cards with token IDs (marks them as "to be minted")
    for (const update of tokenUpdates) {
      await db
        .from("player_cards")
        .update({ token_id: update.tokenId })
        .eq("id", update.id)
    }

    // In production: queue a backend job that calls mintPack() on the contract
    // using the platform's admin wallet. The admin wallet is the contract owner
    // and is the only account that can call mintPack().

    return NextResponse.json({
      success: true,
      minted: unminted.length,
      tokenIds: tokenUpdates.map((u) => u.tokenId),
      message: "Cards queued for on-chain minting",
    })
  } catch (err) {
    console.error("Mint error:", err)
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
