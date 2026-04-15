import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { generatePack } from "@/lib/pack-generator"

export const maxDuration = 60
import { verifyAuth } from "@/lib/api-auth"
import { getAdminWalletClient, getPublicClient } from "@/lib/chain"
import { CONTRACTS, areContractsDeployed } from "@/lib/contracts"
import { logger } from "@/lib/logger"

// Deterministic token ID from player ID (must match mint API + register-players logic)
function playerIdToTokenId(playerId: string): number {
  let hash = 0
  for (let i = 0; i < playerId.length; i++) {
    hash = ((hash << 5) - hash) + playerId.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

// Server-side minting: set token_ids in DB + mint on-chain if possible
async function mintCardsServerSide(
  db: ReturnType<typeof getServiceClient>,
  userId: string,
  cards: { id: string; player_id: string }[]
) {
  if (!db) return

  // 1. Generate and store deterministic token IDs
  const tokenUpdates = cards.map((c) => ({ id: c.id, playerId: c.player_id, tokenId: playerIdToTokenId(c.player_id) }))
  for (const u of tokenUpdates) {
    await db.from("player_cards").update({ token_id: u.tokenId }).eq("id", u.id)
  }

  // 2. Look up wallet address from DB (retry once after 3s if not found — wallet may still be syncing)
  let wallet: string | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data: userRow } = await db.from("users").select("wallet_address").eq("id", userId).single()
    wallet = userRow?.wallet_address || null
    if (wallet && wallet.startsWith("0x")) break
    if (attempt === 0) {
      logger.info("Pack mint: wallet not in DB yet, retrying in 3s...", { userId })
      await new Promise((r) => setTimeout(r, 3000))
    }
  }
  if (!wallet || !wallet.startsWith("0x")) {
    logger.warn("Pack mint: no wallet after retry, skipping on-chain", { userId })
    return // Token IDs saved; remint-cards admin endpoint can fix later
  }

  // 3. Mint on-chain — with self-healing player registration
  if (!areContractsDeployed()) return
  const client = getAdminWalletClient()
  if (!client) return

  const tokenIds = tokenUpdates.map((u) => BigInt(u.tokenId))
  try {
    await client.writeContract({
      address: CONTRACTS.playerCards.address,
      abi: CONTRACTS.playerCards.abi,
      functionName: "mintPack",
      args: [wallet as `0x${string}`, tokenIds],
    })
    logger.info("Pack minted on-chain via mintPack", { userId, wallet, count: tokenIds.length })
  } catch (packErr) {
    // mintPack may fail if hasClaimed is already true — fall back to adminMint per card
    logger.warn("mintPack failed, trying adminMint per card", { error: packErr instanceof Error ? packErr.message : String(packErr) })
    const publicClient = getPublicClient()
    for (const u of tokenUpdates) {
      try {
        await client.writeContract({
          address: CONTRACTS.playerCards.address,
          abi: CONTRACTS.playerCards.abi,
          functionName: "adminMint",
          args: [wallet as `0x${string}`, BigInt(u.tokenId), BigInt(1)],
        })
      } catch (mintErr) {
        const msg = mintErr instanceof Error ? mintErr.message : String(mintErr)
        if (msg.includes("Player not registered")) {
          try {
            const regHash = await client.writeContract({
              address: CONTRACTS.playerCards.address,
              abi: CONTRACTS.playerCards.abi,
              functionName: "registerPlayers",
              args: [[BigInt(u.tokenId)], [BigInt(10000)]],
            })
            await publicClient.waitForTransactionReceipt({ hash: regHash })
            await client.writeContract({
              address: CONTRACTS.playerCards.address,
              abi: CONTRACTS.playerCards.abi,
              functionName: "adminMint",
              args: [wallet as `0x${string}`, BigInt(u.tokenId), BigInt(1)],
            })
            logger.info("Auto-registered + minted player", { tokenId: u.tokenId })
          } catch (regErr) {
            logger.warn("Auto-register+mint failed", { tokenId: u.tokenId, error: regErr instanceof Error ? regErr.message : String(regErr) })
          }
        } else {
          logger.warn("adminMint failed", { tokenId: u.tokenId, error: msg })
        }
      }
    }
  }
}

// POST /api/pack — claim a free pack
// Creates 11 player_cards rows in Supabase
export async function POST(req: NextRequest) {
  const db = getServiceClient()
  if (!db) {
    logger.error("Pack API: DB client unavailable", { hint: "Check SUPABASE_SERVICE_ROLE_KEY env var" })
    return NextResponse.json({ error: "Database not configured. Missing SUPABASE_SERVICE_ROLE_KEY." }, { status: 500 })
  }

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json()
    const userId = body?.userId
    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
    }

    // Check if already claimed
    const { data: user, error: userErr } = await db
      .from("users")
      .select("id, has_claimed_pack")
      .eq("id", userId)
      .single()

    if (userErr) {
      return NextResponse.json({ error: `User lookup failed: ${userErr.message}. userId=${userId}` }, { status: 500 })
    }
    if (!user) return NextResponse.json({ error: `User not found for id=${userId}` }, { status: 404 })
    if (user.has_claimed_pack) return NextResponse.json({ error: "Pack already claimed" }, { status: 400 })

    // Atomically mark as claimed BEFORE inserting cards
    // This prevents race conditions where two simultaneous requests both pass the check above
    const { data: claimed, error: claimErr } = await db
      .from("users")
      .update({ has_claimed_pack: true, updated_at: new Date().toISOString() })
      .eq("id", userId)
      .eq("has_claimed_pack", false) // Only succeeds if not yet claimed
      .select("id")

    if (claimErr || !claimed || claimed.length === 0) {
      return NextResponse.json({ error: "Pack already claimed" }, { status: 400 })
    }

    // Get total packs for rarity curve
    const { count: totalPacks } = await db
      .from("users")
      .select("id", { count: "exact", head: true })
      .eq("has_claimed_pack", true)

    // Generate pack
    const pack = generatePack(userId, totalPacks || 0)

    // Insert cards — let Supabase generate UUIDs
    // Marketplace lockout on new cards (disabled for testing — set to 0)
    const lockoutUntil = null

    const cardRows = pack.cards.map((card: { playerId: string; mintNumber: number }) => ({
      player_id: card.playerId,
      owner_id: userId,
      mint_number: card.mintNumber,
      is_listed: false,
      list_price: null,
      token_id: null,
      listable_after: lockoutUntil,
    }))

    const { data: insertedCards, error: insertErr } = await db
      .from("player_cards")
      .insert(cardRows)
      .select("id, player_id, mint_number")

    if (insertErr) {
      // Roll back the claim flag so user can retry
      await db.from("users").update({ has_claimed_pack: false }).eq("id", userId)
      return NextResponse.json({ error: `Failed to insert cards: ${insertErr.message || JSON.stringify(insertErr)}` }, { status: 500 })
    }

    if (!insertedCards || insertedCards.length === 0) {
      await db.from("users").update({ has_claimed_pack: false }).eq("id", userId)
      return NextResponse.json({ error: "Cards inserted but no data returned" }, { status: 500 })
    }

    // Mint cards server-side (set token_ids + mint on-chain if wallet available)
    // Fire-and-forget — don't block the response, but DO log failures
    mintCardsServerSide(db, userId, insertedCards.map((c) => ({ id: c.id, player_id: c.player_id })))
      .catch((e) => logger.error("Server-side mint failed", { userId, error: e instanceof Error ? e.message : String(e) }))

    // Return the pack data with REAL Supabase UUIDs
    return NextResponse.json({
      success: true,
      pack: {
        id: pack.id,
        cards: insertedCards.map((c) => ({
          id: c.id,              // Real Supabase UUID
          playerId: c.player_id,
          mintNumber: c.mint_number,
        })),
      },
    })
  } catch (err: unknown) {
    logger.error("Pack claim error", { error: err instanceof Error ? err.message : String(err) })
    const message = err instanceof Error ? err.message
      : typeof err === "object" && err !== null && "message" in err ? String((err as { message: unknown }).message)
      : typeof err === "object" ? JSON.stringify(err)
      : String(err)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}

// GET /api/pack — get user's cards from DB
export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ cards: [] })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ cards: [] })

  try {
    const { data: cards } = await db
      .from("player_cards")
      .select("id, player_id, mint_number, is_listed, list_price, token_id, acquired_at")
      .eq("owner_id", userId)
      .order("acquired_at", { ascending: false })

    return NextResponse.json({ cards: cards || [] })
  } catch (err) {
    logger.error("Pack GET error", { userId, error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ cards: [] })
  }
}
