import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { logger } from "@/lib/logger"

// POST /api/mint — mint cards on-chain after pack claim
// Calls mintPack() on the TeamFootyCards ERC-1155 contract using the admin wallet.
// Falls back gracefully (records token IDs only) when ADMIN_PRIVATE_KEY is not configured.

export async function POST(req: NextRequest) {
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

    // Resolve wallet address — use input if provided and not "pending", otherwise look up from DB
    let walletAddress: string | null = null
    if (walletAddressInput && walletAddressInput !== "pending") {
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

    // Skip already-minted cards
    const unminted = cards.filter((c) => !c.token_id)
    if (unminted.length === 0) {
      return NextResponse.json({ success: true, message: "All cards already minted", minted: 0 })
    }

    // Generate deterministic token IDs (same player ID → same token ID in ERC-1155)
    const tokenUpdates = unminted.map((card) => {
      let hash = 0
      for (let i = 0; i < card.player_id.length; i++) {
        hash = ((hash << 5) - hash) + card.player_id.charCodeAt(i)
        hash |= 0
      }
      return { id: card.id, tokenId: Math.abs(hash) }
    })

    // Update cards with token IDs in DB
    for (const update of tokenUpdates) {
      await db
        .from("player_cards")
        .update({ token_id: update.tokenId })
        .eq("id", update.id)
    }

    const tokenIds = tokenUpdates.map((u) => u.tokenId)

    // Attempt on-chain minting if admin private key and wallet address are available
    const adminPrivateKey = process.env.ADMIN_PRIVATE_KEY
    if (!adminPrivateKey) {
      return NextResponse.json({
        success: true,
        minted: unminted.length,
        tokenIds,
        message: "Cards recorded (on-chain minting skipped: ADMIN_PRIVATE_KEY not configured)",
        onChain: false,
      })
    }

    if (!walletAddress || !walletAddress.startsWith("0x")) {
      return NextResponse.json({
        success: true,
        minted: unminted.length,
        tokenIds,
        message: "Cards recorded (on-chain minting skipped: no wallet address for user)",
        onChain: false,
      })
    }

    // Dynamic import so viem is only loaded server-side when needed
    const { createWalletClient, http } = await import("viem")
    const { privateKeyToAccount } = await import("viem/accounts")
    const { CONTRACTS, BASE_SEPOLIA } = await import("@/lib/contracts")

    const formattedKey = adminPrivateKey.startsWith("0x")
      ? (adminPrivateKey as `0x${string}`)
      : (`0x${adminPrivateKey}` as `0x${string}`)

    const account = privateKeyToAccount(formattedKey)
    const walletClient = createWalletClient({
      account,
      chain: BASE_SEPOLIA,
      transport: http(),
    })

    // Try mintPack first (one tx for all cards), fall back to individual adminMint
    let txHash: string
    try {
      txHash = await walletClient.writeContract({
        address: CONTRACTS.playerCards.address,
        abi: CONTRACTS.playerCards.abi,
        functionName: "mintPack",
        args: [walletAddress as `0x${string}`, tokenIds.map(BigInt)],
      })
    } catch (packErr) {
      // mintPack may fail if hasClaimed is already true — fall back to adminMint per card
      logger.warn("mintPack failed, falling back to adminMint", { error: packErr instanceof Error ? packErr.message : String(packErr) })
      let lastHash = ""
      for (const tid of tokenIds) {
        try {
          lastHash = await walletClient.writeContract({
            address: CONTRACTS.playerCards.address,
            abi: CONTRACTS.playerCards.abi,
            functionName: "adminMint",
            args: [walletAddress as `0x${string}`, BigInt(tid), BigInt(1)],
          })
        } catch (mintErr) {
          logger.warn("adminMint failed for token", { tokenId: tid, error: mintErr instanceof Error ? mintErr.message : String(mintErr) })
        }
      }
      txHash = lastHash
    }

    return NextResponse.json({
      success: true,
      minted: unminted.length,
      tokenIds,
      txHash,
      message: "Cards minted on-chain",
      onChain: true,
    })
  } catch (err) {
    logger.error("Mint error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
