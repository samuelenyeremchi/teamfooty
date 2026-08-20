import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { generatePack } from "@/lib/pack-generator"
import { ALL_PLAYERS } from "@/data/players"
import { filterPoolForSku, canFillPack } from "@/lib/player-pool"
import { PACK_SKUS } from "@/lib/packs"

export const maxDuration = 60
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { mintCardsForUser } from "@/lib/chain"
import { areContractsDeployed } from "@/lib/contracts"
import { logger } from "@/lib/logger"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"
import { grantAchievement } from "@/lib/achievements"

// Deterministic token ID from player ID (must match mint API + register-players logic)
function playerIdToTokenId(playerId: string): number {
  let hash = 0
  for (let i = 0; i < playerId.length; i++) {
    hash = ((hash << 5) - hash) + playerId.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

// Wait up to ~12s for the user's wallet to appear in the DB. Privy embedded
// wallets are provisioned async after sign-in, and can take a few seconds.
// Resolve the user's canonical wallet address from the DB.
//
// Earlier this function trusted a `walletFromBody` short-circuit so the
// client could skip the DB-sync wait by passing its own Privy-known
// address. That trust opened a foot-gun: a caller (compromised session,
// XSS) could redirect the on-chain mint to ANY 0x address. Combined
// with JIT-mint-on-list in the marketplace, the result was on-chain
// token duplication — DB stayed correct, but the chain accumulated
// extra copies at attacker-chosen wallets. Harmless on Sepolia; real
// money on mainnet.
//
// Body input is now ignored. The DB is the only source of truth for
// where mints land. Retry loop preserves the original 12s window so
// async Privy wallet provisioning still has time to land before we
// bail out.
async function resolveWalletAddress(
  db: NonNullable<ReturnType<typeof getServiceClient>>,
  userId: string,
): Promise<string | null> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const { data: userRow } = await db.from("users").select("wallet_address").eq("id", userId).single()
    const wallet = userRow?.wallet_address
    if (wallet?.startsWith("0x")) return wallet
    await new Promise((r) => setTimeout(r, 2000))
  }
  return null
}

// POST /api/pack — issue a Starter Pack
// Creates 11 player_cards rows in Supabase
export async function POST(req: NextRequest) {
  // Parse body up front so the rate-limit can bucket by userId, not IP.
  // Shared IPs (incognito + main browser, office wifi, mobile CGNAT)
  // were 429'ing each other on back-to-back claims despite being
  // different accounts.
  const body = await req.json().catch(() => null)
  const userId: string | undefined = body && typeof body.userId === "string" ? body.userId : undefined
  // Body's walletAddress is no longer trusted (see resolveWalletAddress
  // comment). Kept here as a no-op so old clients sending it don't get
  // a 400 from a body-shape mismatch.

  const rl = await enforceRateLimit(req, "pack", userId)
  if (rl) return rl

  const db = getServiceClient()
  if (!db) {
    logger.error("Pack API: DB client unavailable", { hint: "Check SUPABASE_SERVICE_ROLE_KEY env var" })
    return NextResponse.json({ error: "Database not configured. Missing SUPABASE_SERVICE_ROLE_KEY." }, { status: 500 })
  }

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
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

    if (userErr) return supabaseErrorResponse(userErr, "Pack user lookup failed", { userId })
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

    // Get total packs for rarity curve. We just flipped this user's
    // has_claimed_pack to true above, so this count includes them —
    // i.e. it IS this user's platform-wide pack ordinal.
    const { count: totalPacks } = await db
      .from("users")
      .select("id", { count: "exact", head: true })
      .eq("has_claimed_pack", true)

    // Generate pack.
    //
    // ⚠ TRANSITIONAL: the candidate pool is the whole roster, minus
    // nothing. Release waves and sold-out filtering are resolved by
    // filterPoolForSku() but nothing populates their inputs yet —
    // there is no release table and supply isn't read back from chain.
    // Passing `releasedPlayerIds: null` is the documented
    // "release tracking not configured" path, which keeps dev and demo
    // working. Wire the real inputs before selling packs for money.
    const sku = PACK_SKUS.starter
    const pool = filterPoolForSku(sku, {
      all: ALL_PLAYERS,
      releasedPlayerIds: null,
      uclClubIds: new Set(),
      soldOutPlayerIds: new Set(),
    })
    if (!canFillPack(sku, pool)) {
      return NextResponse.json(
        { error: "Not enough players in circulation to fill a pack" },
        { status: 503 },
      )
    }
    const pack = generatePack(userId, sku, { pool })

    // Insert cards — let Supabase generate UUIDs
    // Marketplace lockout on new cards (disabled for testing — set to 0)
    const lockoutUntil = null

    // pack_ordinal travels with the card across trades — set once at
    // insertion. Powers the "OPENED PACK #N" chip for early packs.
    const packOrdinal = totalPacks || null

    const cardRows = pack.cards.map((card: { playerId: string; mintNumber: number }) => ({
      player_id: card.playerId,
      owner_id: userId,
      mint_number: card.mintNumber,
      is_listed: false,
      list_price: null,
      token_id: null,
      listable_after: lockoutUntil,
      pack_ordinal: packOrdinal,
    }))

    const { data: insertedCards, error: insertErr } = await db
      .from("player_cards")
      .insert(cardRows)
      .select("id, player_id, mint_number")

    if (insertErr) {
      // Roll back the claim flag so user can retry
      await db.from("users").update({ has_claimed_pack: false }).eq("id", userId)
      return supabaseErrorResponse(insertErr, "Pack card insert failed", { userId, cardCount: cardRows.length })
    }

    if (!insertedCards || insertedCards.length === 0) {
      await db.from("users").update({ has_claimed_pack: false }).eq("id", userId)
      return NextResponse.json({ error: "Cards inserted but no data returned" }, { status: 500 })
    }

    // Compute deterministic token IDs and persist them so the on-chain mint
    // and DB stay aligned even if the chain call needs to be retried later.
    const tokenAssignments = insertedCards.map((c) => ({
      id: c.id,
      playerId: c.player_id,
      tokenId: playerIdToTokenId(c.player_id),
    }))
    await Promise.all(
      tokenAssignments.map((t) =>
        db.from("player_cards").update({ token_id: t.tokenId }).eq("id", t.id),
      ),
    )

    // Mint on-chain *synchronously*. The DB-and-chain divergence we kept
    // chasing came from this being fire-and-forget. Wait for receipts so
    // the seller actually owns the NFT before they can ever list it.
    let mintStatus: { success: boolean; minted: number; failed: number[]; error?: string } = {
      success: false, minted: 0, failed: tokenAssignments.map((t) => t.tokenId),
    }

    if (areContractsDeployed()) {
      const wallet = await resolveWalletAddress(db, userId)
      if (!wallet) {
        // Cards exist in DB but no wallet to mint to. Don't fail the claim
        // (user can re-trigger via /api/mint when wallet appears), but flag it.
        logger.warn("Pack claim: wallet still not synced after wait, skipping on-chain mint", { userId })
        mintStatus = { success: false, minted: 0, failed: tokenAssignments.map((t) => t.tokenId), error: "wallet_not_synced" }
      } else {
        const result = await mintCardsForUser(wallet, tokenAssignments.map((t) => t.tokenId))
        mintStatus = result
        if (!result.success) {
          logger.error("Pack on-chain mint partially or fully failed", {
            userId, wallet, minted: result.minted, failed: result.failed, error: result.error,
          })
        } else {
          logger.info("Pack minted on-chain", { userId, wallet, count: result.minted, txHashes: result.txHashes })
        }
        // Stamp minted_at so /api/mint sees these as already minted on retry
        // (idempotency — see migration 057). Conservative on partial failure:
        // any tokenId in result.failed leaves all cards sharing that tokenId
        // unstamped so the retry route covers them.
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
            logger.warn("Pack: stamp minted_at failed", { userId, cardsToStamp: cardsToStamp.length, error: stampErr.message })
          }
        }
      }
    }

    // First-pack achievement. Idempotent: subsequent pack claims
    // (after the eventual cap-reset re-grant in S26/27) won't
    // re-credit. Collection-size milestones fire from /api/cards
    // post-mint, not here.
    await grantAchievement(userId, "first_pack").catch((err) => {
      logger.warn("first_pack achievement grant failed", { userId, error: String(err) })
    })

    // Collection-size achievements — if this user now owns ≥ 10 or
    // ≥ 22 cards, fire the milestone. Idempotent at the achievements
    // ledger level; running on every pack claim is fine.
    const ownedCount = insertedCards.length // the pack just inserted
    // Add their previously-owned count to the new pack's contribution.
    const { count: existingCount } = await db
      .from("player_cards")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", userId)
    const totalOwned = Number(existingCount ?? ownedCount)
    if (totalOwned >= 10) {
      await grantAchievement(userId, "collection_10").catch(() => { /* noop */ })
    }
    if (totalOwned >= 22) {
      await grantAchievement(userId, "collection_22").catch(() => { /* noop */ })
    }

    return NextResponse.json({
      success: true,
      pack: {
        id: pack.id,
        cards: insertedCards.map((c) => ({
          id: c.id,
          playerId: c.player_id,
          mintNumber: c.mint_number,
        })),
      },
      onChain: {
        minted: mintStatus.minted,
        failedTokenIds: mintStatus.failed,
        error: mintStatus.error,
      },
    })
  } catch (err) {
    return errorResponse(err, "Pack claim error", { userId })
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
      .select("id, player_id, mint_number, is_listed, list_price, list_expires_at, token_id, acquired_at, captained_count, captain_bonus_points, motm_count, best_round_points, best_round_opponent, qualified_to_knockouts_at, acquisition_price, pack_ordinal")
      .eq("owner_id", userId)
      .order("acquired_at", { ascending: false })

    return NextResponse.json({ cards: cards || [] })
  } catch (err) {
    logger.error("Pack GET error", { userId, error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ cards: [] })
  }
}
