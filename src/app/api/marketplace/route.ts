import { NextRequest, NextResponse } from "next/server"
import { getServiceClient, getAnonClient } from "@/lib/supabase-server"
import { getPlayerById } from "@/data/players"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { notifyCardSold, notifyCardBought, notifyOfferReceived, notifyOfferAccepted } from "@/lib/notifications"
import { logger } from "@/lib/logger"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"
import { adjustBartersForRemovedCard } from "@/lib/barter-cleanup"
import { marketplaceSchemas, parseBody } from "@/lib/api-schemas"
import { MARKETPLACE_FEE_RATE, PRIZE_POOL_FEE_SHARE, MAX_CARDS_PER_USER } from "@/lib/utils"
import { transferMockUsdc, transferCard, mintCardToUser, getAdminAddress, getPublicClient } from "@/lib/chain"
import { CONTRACTS, areContractsDeployed } from "@/lib/contracts"
import type { SupabaseClient } from "@supabase/supabase-js"

// Allow up to 60s for on-chain operations (Vercel default is 10s)
export const maxDuration = 60

// Bounds for listing/offer expiry. The qty+unit picker on the client
// produces fractional days (1 hour = 1/24, 1 month = 30) so a range
// check is the right fit; out-of-range values get coerced to the
// default rather than rejected. 1 hour minimum keeps spam offers from
// burning into the index for too short a window; 365-day cap lets the
// "12 months" picker pick the upper end without clamping.
const MIN_DURATION_DAYS = 1 / 24
const MAX_DURATION_DAYS = 365
const DEFAULT_DURATION_DAYS = 7

function resolveExpiresAt(durationDays: unknown): string {
  const n = typeof durationDays === "number" ? durationDays : Number(durationDays)
  const d = Number.isFinite(n) && n >= MIN_DURATION_DAYS && n <= MAX_DURATION_DAYS
    ? n
    : DEFAULT_DURATION_DAYS
  return new Date(Date.now() + d * 24 * 60 * 60 * 1000).toISOString()
}

/** Aggregated outcome of a trade's on-chain half (NFT + USDC). Persisted on
 *  the trade row so failures are retryable, mirroring migration 020's pattern
 *  for barter. */
type OnChainSettleResult = {
  success: boolean
  txHashes: string[]
  errors: string[]
}

// On-chain NFT transfer: move ERC-1155 card from seller → buyer.
//
// Strategy: try the transfer first. If it reverts with InsufficientBalance
// (the seller doesn't actually hold the token on-chain, e.g. their pack mint
// silently failed), mint to the seller and retry the transfer. This avoids
// the "check balance, then act" pattern that kept tripping over public RPC
// stale reads on Base Sepolia.
//
// Only fall back to mint-to-buyer if both the seller-mint AND the retry fail
// — that's a genuine impossibility (supply exhausted, contract paused, owner
// mismatch), not a flaky RPC.
async function settleCardTransfer(
  db: SupabaseClient,
  cardId: string,
  fromUserId: string,
  toUserId: string,
): Promise<{ status: string; detail?: string; txHash?: string; success: boolean }> {
  const { data: card } = await db.from("player_cards").select("token_id").eq("id", cardId).single()
  if (!card?.token_id) return { status: "skipped", detail: "token_id is null", success: false }

  const { data: users } = await db.from("users").select("id, wallet_address").in("id", [fromUserId, toUserId])
  const fromWallet = users?.find((u) => u.id === fromUserId)?.wallet_address
  const toWallet = users?.find((u) => u.id === toUserId)?.wallet_address
  if (!toWallet) return { status: "skipped", detail: "buyer wallet missing", success: false }
  if (!fromWallet) return { status: "skipped", detail: "seller wallet missing", success: false }

  if (!getAdminAddress()) return { status: "skipped", detail: "no admin client", success: false }

  // Attempt 1: just transfer. Most of the time the seller already has the NFT
  // (from pack mint or listing JIT mint) and this is the only chain call.
  const first = await transferCard(fromWallet, toWallet, card.token_id)
  if (first.success) {
    return { status: "transferred", detail: `seller=${fromWallet} buyer=${toWallet}`, txHash: first.txHash, success: true }
  }

  // Insufficient-balance recovery: the seller's on-chain copy is missing.
  // Mint one to them and retry the transfer.
  if (isInsufficientBalanceError(first.error)) {
    logger.info("settleCardTransfer: transfer reverted with InsufficientBalance, minting to seller and retrying", {
      cardId, tokenId: card.token_id, fromWallet, firstTxHash: first.txHash,
    })
    const mint = await mintCardToUser(fromWallet, card.token_id)
    if (!mint.success) {
      logger.error("settleCardTransfer: mint-to-seller failed during recovery", {
        cardId, tokenId: card.token_id, fromWallet, error: mint.error,
      })
      return await mintDirectToBuyer(toWallet, card.token_id, `mint-to-seller failed: ${mint.error}`)
    }
    const retry = await transferCard(fromWallet, toWallet, card.token_id)
    if (retry.success) {
      return { status: "transferred_after_mint", detail: `seller=${fromWallet} buyer=${toWallet}`, txHash: retry.txHash, success: true }
    }
    logger.error("settleCardTransfer: retry transfer reverted after mint-to-seller", {
      cardId, tokenId: card.token_id, fromWallet, toWallet,
      retryError: retry.error, retryTxHash: retry.txHash, mintTxHash: mint.txHash,
    })
    return await mintDirectToBuyer(toWallet, card.token_id, `retry transfer failed: ${retry.error}`)
  }

  // Some other revert (paused, owner mismatch, invalid receiver). Not
  // recoverable by minting to the seller — surface it.
  logger.error("settleCardTransfer: adminTransfer failed with non-balance error; last-resort mint-to-buyer", {
    cardId, tokenId: card.token_id, fromWallet, toWallet,
    transferError: first.error, txHash: first.txHash,
  })
  return await mintDirectToBuyer(toWallet, card.token_id, `transfer failed: ${first.error}`)
}

// Detect the OZ ERC-1155 "ERC1155InsufficientBalance" custom error, no matter
// how viem wraps it in the message string.
function isInsufficientBalanceError(err: string | undefined): boolean {
  if (!err) return false
  return /ERC1155InsufficientBalance|InsufficientBalance/i.test(err)
}

// Last-resort fallback. Inflates `totalMinted` against `maxSupply` and leaves
// a stale copy in the seller's wallet — call only when a real transfer is
// genuinely impossible.
async function mintDirectToBuyer(
  toWallet: string,
  tokenId: number,
  reason: string,
): Promise<{ status: string; detail?: string; txHash?: string; success: boolean }> {
  const r = await mintCardToUser(toWallet, tokenId)
  if (r.success) return { status: "minted_to_buyer", detail: reason, txHash: r.txHash, success: true }
  return { status: "error", detail: `${reason}; mint-to-buyer also failed: ${r.error}`, txHash: r.txHash, success: false }
}

// On-chain trade settlement: split the buyer's USDC three ways —
//   (1) seller            gets price * 0.94
//   (2) rewards pool      gets price * MARKETPLACE_FEE_RATE * REWARDS_FEE_SHARE   (5%)
//   (3) platform treasury gets price * MARKETPLACE_FEE_RATE * PLATFORM_FEE_SHARE  (1%)
// All three legs use MockUSDC's `adminTransfer` (which is what
// `transferMockUsdc` wraps) so we don't need the buyer to pre-approve
// any contract — the testnet shortcut. In S26/27 with real USDC, the
// buyer would approve the pool + treasury once and we'd switch to
// pull-style transfers.
//
// The pool's per-comp split (Vicente's 30% / each stat comp 10% / 20%
// to platform overflow during WC) does NOT happen here — it happens
// on-chain in TeamFootyRewardsPool.settleCycle() at end-of-final, off
// of the snapshot pool balance. This trade leg just funds the single
// pool address.
async function settleTrade(db: SupabaseClient, buyerId: string, sellerId: string, price: number): Promise<{
  success: boolean
  txHashes: string[]
  errors: string[]
}> {
  const txHashes: string[] = []
  const errors: string[] = []

  // Match the RPC's rounding so the on-chain numbers reconcile with
  // trades.platform_fee / trades.prize_pool_contribution exactly.
  const platformFee   = Math.round(price * MARKETPLACE_FEE_RATE * 100) / 100
  const prizeShare    = Math.round(platformFee * PRIZE_POOL_FEE_SHARE * 100) / 100
  const platformShare = Math.round((platformFee - prizeShare) * 100) / 100
  const sellerAmount  = Math.round((price - platformFee) * 100) / 100

  const { data: users } = await db.from("users").select("id, wallet_address").in("id", [buyerId, sellerId])
  const buyerWallet = users?.find((u) => u.id === buyerId)?.wallet_address
  const sellerWallet = users?.find((u) => u.id === sellerId)?.wallet_address

  if (!buyerWallet || !sellerWallet) {
    logger.warn("settleTrade: missing wallets", { buyerWallet: !!buyerWallet, sellerWallet: !!sellerWallet })
    return { success: false, txHashes, errors: [`missing wallet: buyer=${!!buyerWallet} seller=${!!sellerWallet}`] }
  }

  // ── Leg 1: seller share (the only mandatory leg). ──
  const sellerLeg = await transferMockUsdc(buyerWallet, sellerWallet, sellerAmount)
  if (sellerLeg.txHash) txHashes.push(sellerLeg.txHash)
  if (!sellerLeg.success) {
    errors.push(`seller: ${sellerLeg.error ?? "failed"}`)
    return { success: false, txHashes, errors }
  }

  // ── Legs 2 + 3 are fire-and-forget (noWait: true). Each receipt-
  //    wait costs ~5s on Sepolia; with the seller leg + the NFT leg
  //    already waiting, three more waits would push past Vercel's
  //    maxDuration and surface as a non-JSON timeout page on the
  //    client. The seller leg is the one that materially affects the
  //    user; fee-leg failures are recoverable via an admin sweep
  //    against the trades table.

  // ── Leg 2: rewards-pool share (5% of price). Funds the single
  //          TeamFootyRewardsPool contract; per-comp split happens
  //          on-chain at end-of-cycle, not here. Skipped (warn-only)
  //          if the pool contract isn't deployed on this environment. ──
  const rewardsPoolAddress = CONTRACTS.rewardsPool.address
  if (rewardsPoolAddress && rewardsPoolAddress !== "0x0000000000000000000000000000000000000000" && prizeShare > 0) {
    const poolLeg = await transferMockUsdc(buyerWallet, rewardsPoolAddress, prizeShare, { noWait: true })
    if (poolLeg.txHash) txHashes.push(poolLeg.txHash)
    if (!poolLeg.success) {
      errors.push(`pool: ${poolLeg.error ?? "failed"}`)
    }
  } else {
    logger.warn("settleTrade: rewards-pool address unset, skipping pool fee leg", { prizeShare })
  }

  // ── Leg 3: platform-treasury share (1% of price). Same pattern:
  //          graceful skip if PLATFORM_TREASURY_ADDRESS isn't configured. ──
  const treasuryAddress = process.env.PLATFORM_TREASURY_ADDRESS
  if (treasuryAddress && treasuryAddress.startsWith("0x") && platformShare > 0) {
    const treasuryLeg = await transferMockUsdc(buyerWallet, treasuryAddress, platformShare, { noWait: true })
    if (treasuryLeg.txHash) txHashes.push(treasuryLeg.txHash)
    if (!treasuryLeg.success) {
      errors.push(`treasury: ${treasuryLeg.error ?? "failed"}`)
    }
  } else {
    logger.warn("settleTrade: PLATFORM_TREASURY_ADDRESS unset, skipping treasury fee leg", { platformShare })
  }

  // The trade is "successful" if the seller leg landed. Fee-leg
  // failures are non-blocking — the DB already credited
  // platform_fee + prize_pool_contribution to the trade row, so
  // any orphaned USDC sitting in buyer wallets can be reconciled
  // later by an admin sweep.
  return { success: errors.length === 0, txHashes, errors }
}

/** Run both legs of a trade's on-chain settlement and aggregate the result.
 *  `cardFromId`/`cardToId` are the card-transfer direction; `usdcFromId`/
 *  `usdcToId` are the USDC direction (usually the mirror image). */
async function settleTradeOnChain(
  db: SupabaseClient,
  cardId: string,
  sellerId: string,
  buyerId: string,
  price: number,
): Promise<OnChainSettleResult> {
  const out: OnChainSettleResult = { success: true, txHashes: [], errors: [] }

  // NFT leg. settleCardTransfer already handles the mint-recovery paths,
  // so success=false here means every recovery attempt also failed.
  try {
    const nft = await settleCardTransfer(db, cardId, sellerId, buyerId)
    if (nft.txHash) out.txHashes.push(nft.txHash)
    if (!nft.success) {
      out.success = false
      out.errors.push(`nft: ${nft.status}${nft.detail ? ` (${nft.detail})` : ""}`)
    }
  } catch (e) {
    out.success = false
    out.errors.push(`nft threw: ${String(e)}`)
  }

  // USDC legs (3 of them: seller / pool / treasury). Sequential after
  // NFT to avoid admin-wallet nonce races. settleTrade returns its own
  // arrays of tx hashes + errors so we just merge into `out`.
  try {
    const trade = await settleTrade(db, buyerId, sellerId, price)
    out.txHashes.push(...trade.txHashes)
    if (!trade.success) {
      out.success = false
      for (const err of trade.errors) out.errors.push(`usdc: ${err}`)
    }
  } catch (e) {
    out.success = false
    out.errors.push(`usdc threw: ${String(e)}`)
  }

  return out
}

/** Write the on-chain settlement outcome back onto the trade row so retries
 *  and audits can find failed settlements. Mirrors recordOnChainResult in
 *  the barter route. */
async function recordTradeOnChainResult(
  db: SupabaseClient,
  tradeId: string | undefined,
  result: OnChainSettleResult,
) {
  if (!tradeId) return
  await db.from("trades").update({
    on_chain_status: result.success ? "settled" : "failed",
    on_chain_tx_hashes: result.txHashes.length ? result.txHashes : null,
    on_chain_error: result.errors.length ? result.errors.join(" | ").slice(0, 2000) : null,
    on_chain_settled_at: result.success ? new Date().toISOString() : null,
  }).eq("id", tradeId)
}

// ============================================
// GET /api/marketplace — fetch active listings (public)
// ============================================
export async function GET(req: NextRequest) {
  const db = getAnonClient() || getServiceClient()
  if (!db) return NextResponse.json({ listings: [], stats: {} })

  try {
    const now = new Date().toISOString()
    const { data: cards } = await db
      .from("player_cards")
      .select("id, player_id, owner_id, list_price, mint_number, acquired_at, token_id, list_expires_at")
      .eq("is_listed", true)
      .not("list_price", "is", null)
      // Treat list_expires_at as "not set = no expiry"; drop only the ones
      // whose expiry is in the past.
      .or(`list_expires_at.is.null,list_expires_at.gt.${now}`)
      .order("list_price", { ascending: false })
      .limit(100)

    if (!cards || cards.length === 0) {
      return NextResponse.json({ listings: [], stats: { totalListings: 0, totalVolume: 0, totalTrades: 0, prizePool: 0, platformRevenue: 0 } })
    }

    const ownerIds = [...new Set(cards.map((c) => c.owner_id))]
    const { data: users } = await db.from("users").select("id, display_name").in("id", ownerIds)
    const userMap = new Map(users?.map((u) => [u.id, u.display_name]) || [])

    // Aggregate top offer per PLAYER (offers are player-scoped now). One
    // query over open_offers covering every player with a live listing.
    const playerIds = [...new Set(cards.map((c) => c.player_id))]
    const { data: openOffersForListedPlayers } = playerIds.length > 0
      ? await db.from("open_offers")
          .select("player_id, price_per_card")
          .in("player_id", playerIds)
          .eq("status", "open")
          .or(`expires_at.is.null,expires_at.gt.${now}`)
      : { data: [] }

    const offersByPlayer = new Map<string, { count: number; highest: number }>()
    for (const o of openOffersForListedPlayers || []) {
      const amt = Number(o.price_per_card)
      const e = offersByPlayer.get(o.player_id)
      if (e) { e.count++; e.highest = Math.max(e.highest, amt) }
      else offersByPlayer.set(o.player_id, { count: 1, highest: amt })
    }

    const listings = cards.map((c) => {
      const player = getPlayerById(c.player_id)
      if (!player) return null
      const oi = offersByPlayer.get(c.player_id)
      return {
        cardId: c.id, playerId: c.player_id, sellerId: c.owner_id,
        sellerName: userMap.get(c.owner_id) || "Unknown",
        price: Number(c.list_price), mintNumber: c.mint_number,
        offerCount: oi?.count || 0, highestOffer: oi?.highest || null,
        listExpiresAt: c.list_expires_at ?? null,
        player: { name: player.name, shortName: player.shortName, nationality: player.nationality, nationalityCode: player.nationalityCode, position: player.position, rarity: player.rank, rating: player.rating, stats: player.stats },
      }
    }).filter(Boolean)

    // Sum trade volume + the two halves of the 5% fee (prize-pool share +
    // platform-revenue share = platform_fee). Computing both here keeps
    // the GET handler self-contained even if the platform_revenue running-
    // total table hasn't been migrated in yet.
    const { data: tradeData } = await db.from("trades").select("price, platform_fee, prize_pool_contribution")
    const totalVolume = tradeData?.reduce((s, t) => s + Number(t.price), 0) || 0
    const prizePool = tradeData?.reduce((s, t) => s + Number(t.prize_pool_contribution), 0) || 0
    const platformRevenue = tradeData?.reduce(
      (s, t) => s + (Number(t.platform_fee) - Number(t.prize_pool_contribution)),
      0,
    ) || 0

    return NextResponse.json({
      listings,
      stats: {
        totalListings: listings.length,
        totalVolume: Math.round(totalVolume * 100) / 100,
        totalTrades: tradeData?.length || 0,
        prizePool: Math.round(prizePool * 100) / 100,
        platformRevenue: Math.round(platformRevenue * 100) / 100,
      },
    })
  } catch (err) {
    // Don't surface internal details to the public GET — clients just need
    // to know the fetch failed. Still structured-log it for debugging.
    const { message } = (() => {
      if (err instanceof Error) return { message: err.message }
      if (typeof err === "object" && err !== null) {
        const e = err as Record<string, unknown>
        return { message: typeof e.message === "string" ? e.message : JSON.stringify(err) }
      }
      return { message: String(err) }
    })()
    logger.error("Marketplace GET error", { error: message })
    return NextResponse.json({ listings: [], stats: {} }, { status: 500 })
  }
}

// Read-only actions that don't require authentication
const PUBLIC_POST_ACTIONS = new Set(["get-open-offers"])

// ============================================
// POST /api/marketplace — authenticated actions (+ public reads)
// ============================================
export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "trade")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "Database not configured" }, { status: 500 })

  try {
    const body = await req.json()
    const { action, userId } = body

    // Only require auth for non-public actions
    if (!PUBLIC_POST_ACTIONS.has(action)) {
      const auth = await verifyAuth(req)
      if (!auth.authenticated) {
        return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
      }

      if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

      // Validate body shape for actions that handle money
      const schema = marketplaceSchemas[action as keyof typeof marketplaceSchemas]
      if (schema) {
        const v = parseBody(schema, body)
        if (v.error) return v.error
      }

      // If Privy verification returned a real privyId, verify the userId belongs to that Privy user
      if (auth.privyId && auth.privyId !== "unverified") {
        const { data: user } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
        if (!user || user.id !== userId) {
          return NextResponse.json({ error: "User ID mismatch — you can only act on your own behalf" }, { status: 403 })
        }
      }
    }

    switch (action) {
      case "list": {
        const { cardId, price, durationDays } = body
        if (!cardId || !price || price < 0.01 || price > 99999.99) return NextResponse.json({ error: "cardId and price ($0.01 - $99,999.99) required" }, { status: 400 })
        const expiresAt = resolveExpiresAt(durationDays)

        // Verify caller owns this card + check lockout + ensure token_id exists
        const { data: card } = await db.from("player_cards").select("owner_id, is_listed, listable_after, token_id").eq("id", cardId).single()
        if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })
        if (card.owner_id !== userId) return NextResponse.json({ error: "You don't own this card" }, { status: 403 })
        if (card.is_listed) return NextResponse.json({ error: "Card already listed" }, { status: 400 })

        // 48-hour marketplace lockout for newly claimed cards
        if (card.listable_after && new Date(card.listable_after) > new Date()) {
          const hoursLeft = Math.ceil((new Date(card.listable_after).getTime() - Date.now()) / (1000 * 60 * 60))
          return NextResponse.json({ error: `Card is locked for ${hoursLeft} more hour${hoursLeft === 1 ? "" : "s"} after claiming` }, { status: 400 })
        }

        // Block listing if card has no token_id (on-chain mint hasn't run yet)
        if (!card.token_id) {
          return NextResponse.json({ error: "Card is still being minted. Please wait a moment and try again." }, { status: 400 })
        }

        // Block listing if seller has no wallet synced
        const { data: seller } = await db.from("users").select("wallet_address").eq("id", userId).single()
        if (!seller?.wallet_address) {
          return NextResponse.json({ error: "Wallet not synced yet. Please wait a moment and try again." }, { status: 400 })
        }

        // Ensure seller actually holds the NFT on-chain before listing.
        // If not, just-in-time mint so the eventual buyer sees a real transfer.
        if (areContractsDeployed()) {
          const publicClient = getPublicClient()
          let needsMint = false
          try {
            const balance = await publicClient.readContract({
              address: CONTRACTS.playerCards.address,
              abi: CONTRACTS.playerCards.abi,
              functionName: "balanceOf",
              args: [seller.wallet_address as `0x${string}`, BigInt(card.token_id)],
            })
            needsMint = Number(balance) === 0
          } catch (balanceErr) {
            // Read failed — allow listing; the buy-time settle path will mint if needed.
            logger.warn("On-chain balance check failed at listing", { cardId, error: balanceErr instanceof Error ? balanceErr.message : String(balanceErr) })
          }
          if (needsMint) {
            const r = await mintCardToUser(seller.wallet_address, card.token_id)
            if (!r.success) {
              logger.warn("Just-in-time listing mint failed", { cardId, error: r.error, txHash: r.txHash })
              return NextResponse.json(
                { error: `Failed to prepare card for listing: ${r.error ?? "unknown"}`, txHash: r.txHash },
                { status: 500 },
              )
            }
            logger.info("Just-in-time mint for listing", { cardId, tokenId: card.token_id, wallet: seller.wallet_address, txHash: r.txHash })
          }
        }

        await db.from("player_cards")
          .update({ is_listed: true, list_price: price, list_expires_at: expiresAt })
          .eq("id", cardId)
        return NextResponse.json({ success: true, expiresAt })
      }

      case "update-price": {
        const { cardId, price, durationDays } = body
        if (!cardId || !price || price < 0.01 || price > 99999.99) {
          return NextResponse.json({ error: "cardId and price ($0.01 - $99,999.99) required" }, { status: 400 })
        }
        const { data: card } = await db.from("player_cards").select("owner_id, is_listed").eq("id", cardId).single()
        if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })
        if (card.owner_id !== userId) return NextResponse.json({ error: "You don't own this card" }, { status: 403 })
        if (!card.is_listed) return NextResponse.json({ error: "Card is not currently listed" }, { status: 400 })

        // durationDays is optional on update — if omitted, leave expiry alone
        const update: { list_price: number; list_expires_at?: string } = { list_price: price }
        if (durationDays !== undefined) update.list_expires_at = resolveExpiresAt(durationDays)
        await db.from("player_cards").update(update).eq("id", cardId)
        return NextResponse.json({ success: true, expiresAt: update.list_expires_at })
      }

      case "cancel": {
        const { cardId } = body
        // Verify ownership
        const { data: card } = await db.from("player_cards").select("owner_id").eq("id", cardId).single()
        if (!card || card.owner_id !== userId) return NextResponse.json({ error: "Not your card" }, { status: 403 })

        // Only clear the listing — offers are player-scoped (stored in
        // open_offers) and survive this card being un-listed. Buyers still
        // want the player regardless of whose listing they first saw.
        await db.from("player_cards")
          .update({ is_listed: false, list_price: null, list_expires_at: null })
          .eq("id", cardId)
        return NextResponse.json({ success: true })
      }

      case "buy": {
        const { cardId, sellerId, price } = body
        if (!cardId || !sellerId || !price) return NextResponse.json({ error: "Missing fields" }, { status: 400 })

        if (sellerId === userId) return NextResponse.json({ error: "Can't buy your own card" }, { status: 400 })

        // Atomic purchase via Postgres RPC — handles all race conditions in a single transaction
        const { data: rpcResult, error: rpcErr } = await db.rpc("execute_card_purchase", {
          p_buyer_id:       userId,
          p_card_id:        cardId,
          p_expected_price: price,
          p_max_cards:      30,
        })

        if (rpcErr) {
          // Structured error so schema drift / cast issues / missing
          // columns surface as code + message + hint rather than the
          // opaque "Purchase failed" blank the user used to see. In prod
          // the body omits details/hint (handled by helper).
          return supabaseErrorResponse(rpcErr, "execute_card_purchase RPC error", {
            cardId, buyerId: userId,
          })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string; trade_id?: string; seller_id?: string; player_id?: string }

        if (!result?.success) {
          const statusMap: Record<string, number> = {
            CARD_NOT_FOUND: 404, NOT_LISTED: 400, OWN_CARD: 400,
            PRICE_CHANGED: 409, INSUFFICIENT_BALANCE: 400, CARD_LIMIT: 400,
          }
          const status = statusMap[result?.code || ""] || 400
          return NextResponse.json({ error: result?.error || "Purchase failed" }, { status })
        }

        // Post-purchase side effects (fire-and-forget — not in the critical path)
        const playerName = getPlayerById(result.player_id || "")?.shortName || "card"
        adjustBartersForRemovedCard(db, cardId).catch((e) => logger.warn("Post-buy barter cleanup failed", { cardId, error: String(e) }))
        const buyCardCtx = { cardId, playerId: result.player_id, playerName }
        await notifyCardSold(result.seller_id || sellerId, playerName, price, buyCardCtx).catch((e) => logger.warn("Post-buy seller notification failed", { error: String(e) }))
        await notifyCardBought(userId, playerName, price, buyCardCtx).catch((e) => logger.warn("Post-buy buyer notification failed", { error: String(e) }))

        // Flag the trade row pending on-chain so a crash before settle still
        // leaves a breadcrumb the retry sweep can pick up.
        if (result.trade_id) {
          await db.from("trades").update({
            on_chain_status: "pending",
            on_chain_attempt_count: 1,
          }).eq("id", result.trade_id)
        }

        // On-chain settlement — NFT first (most critical), then USDC.
        // Result is recorded on the trade row so failures are retryable.
        const onChain = await settleTradeOnChain(db, cardId, result.seller_id || sellerId, userId, price)
        await recordTradeOnChainResult(db, result.trade_id, onChain)
        if (!onChain.success) {
          logger.error("Buy DB committed but on-chain failed — retry pending", { tradeId: result.trade_id, errors: onChain.errors })
        }

        return NextResponse.json({ success: true, tradeId: result.trade_id, onChain })
      }

      // ------------------------------------------------------------------
      // OFFERS (player-level)
      //
      // An "offer" is a buyer saying "I'll pay $X for any copy of player P,
      // expiring in N days." All offer actions operate on `open_offers`.
      // The card-specific `offers` table is legacy — new writes never touch
      // it, so cancelling/selling a specific listing never orphans an offer.
      // The frontend still passes cardId for discoverability (resolve the
      // player from the card you clicked), but the offer itself is
      // player-scoped.
      // ------------------------------------------------------------------
      case "offer": {
        const { cardId, playerId: playerIdFromBody, amount, durationDays } = body
        if (!amount || amount < 0.01) return NextResponse.json({ error: "Amount too low" }, { status: 400 })
        if (!cardId && !playerIdFromBody) return NextResponse.json({ error: "cardId or playerId required" }, { status: 400 })

        // Resolve player id. If client sent a cardId (typical — user clicked a
        // specific listing), pull the player off that card.
        let resolvedPlayerId: string | null = typeof playerIdFromBody === "string" ? playerIdFromBody : null
        let targetCardOwnerId: string | null = null
        if (cardId) {
          const { data: card } = await db.from("player_cards").select("owner_id, player_id").eq("id", cardId).single()
          if (!card) return NextResponse.json({ error: "Card not found" }, { status: 404 })
          if (card.owner_id === userId) return NextResponse.json({ error: "Can't offer on your own card" }, { status: 400 })
          resolvedPlayerId = resolvedPlayerId || card.player_id
          targetCardOwnerId = card.owner_id
        }
        if (!resolvedPlayerId) return NextResponse.json({ error: "Could not resolve playerId" }, { status: 400 })

        // One open offer per (buyer, player). If the buyer already has one
        // active, tell them to use update-offer instead.
        const { data: existing } = await db.from("open_offers")
          .select("id").eq("buyer_id", userId).eq("player_id", resolvedPlayerId)
          .eq("status", "open").maybeSingle()
        if (existing) return NextResponse.json({ error: "You already have an active offer on this player — update or cancel it first" }, { status: 400 })

        const expiresAt = resolveExpiresAt(durationDays)
        const { error: insErr } = await db.from("open_offers").insert({
          buyer_id: userId,
          player_id: resolvedPlayerId,
          price_per_card: amount,
          quantity: 1,
          filled: 0,
          status: "open",
          expires_at: expiresAt,
        })
        if (insErr) return supabaseErrorResponse(insErr, "Marketplace offer insert failed", { userId, playerId: resolvedPlayerId })

        // Notify the seller who sparked this (if it was a listing-sourced offer).
        if (targetCardOwnerId) {
          const player = getPlayerById(resolvedPlayerId)
          await notifyOfferReceived(targetCardOwnerId, player?.shortName || "card", amount, {
            cardId: cardId || undefined,
            playerId: resolvedPlayerId,
            playerName: player?.shortName,
          }).catch((e) => logger.warn("Offer notification failed", { error: String(e) }))
        }
        return NextResponse.json({ success: true, expiresAt })
      }

      case "update-offer": {
        // Updates the buyer's open offer on a player. Accepts either cardId
        // (client resolves player from it) or playerId directly.
        const { cardId, playerId: playerIdFromBody, amount, durationDays } = body
        if (!amount || amount < 0.01) return NextResponse.json({ error: "Amount too low" }, { status: 400 })

        let resolvedPlayerId: string | null = typeof playerIdFromBody === "string" ? playerIdFromBody : null
        if (!resolvedPlayerId && cardId) {
          const { data: card } = await db.from("player_cards").select("player_id").eq("id", cardId).single()
          resolvedPlayerId = card?.player_id ?? null
        }
        if (!resolvedPlayerId) return NextResponse.json({ error: "Could not resolve playerId" }, { status: 400 })

        const { data: existing } = await db.from("open_offers")
          .select("id")
          .eq("buyer_id", userId).eq("player_id", resolvedPlayerId)
          .eq("status", "open").maybeSingle()
        if (!existing) return NextResponse.json({ error: "No active offer to update" }, { status: 404 })

        const update: { price_per_card: number; expires_at?: string } = { price_per_card: amount }
        if (durationDays !== undefined) update.expires_at = resolveExpiresAt(durationDays)
        await db.from("open_offers").update(update).eq("id", existing.id)
        return NextResponse.json({ success: true, expiresAt: update.expires_at })
      }

      case "cancel-offer": {
        // Cancels the buyer's active offer on a player.
        const { cardId, playerId: playerIdFromBody, offerId } = body
        if (!cardId && !playerIdFromBody && !offerId) {
          return NextResponse.json({ error: "cardId, playerId, or offerId required" }, { status: 400 })
        }

        let resolvedPlayerId: string | null = typeof playerIdFromBody === "string" ? playerIdFromBody : null
        if (!resolvedPlayerId && !offerId && cardId) {
          const { data: card } = await db.from("player_cards").select("player_id").eq("id", cardId).single()
          resolvedPlayerId = card?.player_id ?? null
        }

        let offerIdToCancel = offerId as string | undefined
        if (!offerIdToCancel) {
          if (!resolvedPlayerId) return NextResponse.json({ error: "Could not resolve playerId" }, { status: 400 })
          const { data: existing } = await db.from("open_offers")
            .select("id").eq("buyer_id", userId).eq("player_id", resolvedPlayerId)
            .eq("status", "open").maybeSingle()
          if (!existing) return NextResponse.json({ error: "No active offer to cancel" }, { status: 404 })
          offerIdToCancel = existing.id
        }

        await db.from("open_offers")
          .update({ status: "cancelled" })
          .eq("id", offerIdToCancel!)
          .eq("buyer_id", userId)
        return NextResponse.json({ success: true })
      }

      case "get-my-offer-for-card": {
        // Resolves card → player, then returns the caller's open offer on
        // that player (if any). Kept under this name for backward compat
        // with the card modal which passes cardId.
        const { cardId, playerId: playerIdFromBody } = body
        if (!cardId && !playerIdFromBody) return NextResponse.json({ error: "cardId or playerId required" }, { status: 400 })

        let resolvedPlayerId: string | null = typeof playerIdFromBody === "string" ? playerIdFromBody : null
        if (!resolvedPlayerId && cardId) {
          const { data: card } = await db.from("player_cards").select("player_id").eq("id", cardId).single()
          resolvedPlayerId = card?.player_id ?? null
        }
        if (!resolvedPlayerId) return NextResponse.json({ offer: null })

        const now = new Date().toISOString()
        const { data: offer } = await db.from("open_offers")
          .select("id, player_id, buyer_id, price_per_card, expires_at, created_at")
          .eq("player_id", resolvedPlayerId)
          .eq("buyer_id", userId)
          .eq("status", "open")
          .or(`expires_at.is.null,expires_at.gt.${now}`)
          .maybeSingle()

        if (!offer) return NextResponse.json({ offer: null })
        return NextResponse.json({
          offer: {
            id: offer.id,
            cardId: cardId ?? null,
            playerId: offer.player_id,
            buyerId: offer.buyer_id,
            amount: Number(offer.price_per_card),
            status: "pending",
            expiresAt: offer.expires_at,
            createdAt: offer.created_at,
          },
        })
      }

      case "get-my-outgoing-offers": {
        const now = new Date().toISOString()
        const { data: openOffers } = await db.from("open_offers")
          .select("id, player_id, price_per_card, quantity, filled, status, expires_at, created_at")
          .eq("buyer_id", userId)
          .eq("status", "open")
          .or(`expires_at.is.null,expires_at.gt.${now}`)
          .order("created_at", { ascending: false })

        const enrichedOpenOffers = (openOffers || []).map((o) => ({
          type: "open_offer" as const,
          id: o.id,
          playerId: o.player_id,
          pricePerCard: Number(o.price_per_card),
          quantity: o.quantity,
          filled: o.filled,
          remaining: o.quantity - o.filled,
          expiresAt: o.expires_at,
          createdAt: o.created_at,
        }))

        // cardOffers is kept in the response shape for the client's sake,
        // but it's always empty now — all offers are player-level.
        return NextResponse.json({ cardOffers: [], openOffers: enrichedOpenOffers })
      }

      case "get-my-incoming-offers": {
        const now = new Date().toISOString()

        const { data: myCards } = await db.from("player_cards")
          .select("id, player_id, is_listed, list_price")
          .eq("owner_id", userId)
        const myPlayerIds = [...new Set((myCards || []).map((c) => c.player_id))]

        const { data: openOffers } = myPlayerIds.length > 0
          ? await db.from("open_offers")
              .select("id, buyer_id, player_id, price_per_card, quantity, filled, status, expires_at, created_at")
              .in("player_id", myPlayerIds)
              .eq("status", "open")
              .or(`expires_at.is.null,expires_at.gt.${now}`)
              .order("price_per_card", { ascending: false })
          : { data: [] }

        const buyerIds = [...new Set((openOffers || []).map((o) => o.buyer_id))]
        const { data: buyers } = buyerIds.length > 0
          ? await db.from("users").select("id, display_name").in("id", buyerIds)
          : { data: [] }
        const buyerMap = new Map((buyers || []).map((b) => [b.id, b.display_name]))

        const shapedOpenOffers = (openOffers || []).map((o) => ({
          type: "open_offer" as const,
          id: o.id,
          playerId: o.player_id,
          buyerId: o.buyer_id,
          buyerName: buyerMap.get(o.buyer_id) || "Unknown",
          pricePerCard: Number(o.price_per_card),
          quantity: o.quantity,
          filled: o.filled,
          remaining: o.quantity - o.filled,
          expiresAt: o.expires_at,
          createdAt: o.created_at,
        }))

        return NextResponse.json({ cardOffers: [], openOffers: shapedOpenOffers })
      }

      case "accept-offer": {
        // Seller accepts an open offer by filling it with their specific card.
        // Thin wrapper over the fill_open_offer RPC — kept under this name
        // because that's what the card modal's "Accept" button calls.
        const { offerId, cardId } = body
        if (!offerId || !cardId) return NextResponse.json({ error: "offerId and cardId required" }, { status: 400 })

        const { data: rpcResult, error: rpcErr } = await db.rpc("fill_open_offer", {
          p_seller_id: userId,
          p_offer_id: offerId,
          p_card_id: cardId,
          p_fee_rate: MARKETPLACE_FEE_RATE,
          p_prize_share: PRIZE_POOL_FEE_SHARE,
        })
        if (rpcErr) {
          return supabaseErrorResponse(rpcErr, "fill_open_offer RPC error (accept-offer path)", {
            offerId, cardId,
          })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string; trade_id?: string; buyer_id?: string; player_id?: string; price?: number }
        if (!result?.success) {
          const statusMap: Record<string, number> = {
            NOT_FOUND: 404, NOT_OPEN: 400, ALREADY_FILLED: 400,
            CARD_NOT_FOUND: 404, NOT_OWNER: 403, CARD_LIMIT: 400,
            INSUFFICIENT_BALANCE: 400, EXPIRED: 400,
          }
          const status = statusMap[result?.code || ""] || 400
          return NextResponse.json({ error: result?.error || "Accept failed" }, { status })
        }

        const buyerId = result.buyer_id!
        const price = Number(result.price || 0)
        const playerName = getPlayerById(result.player_id || "")?.shortName || "card"
        const offerAcceptCtx = { cardId, playerId: result.player_id, playerName }
        await notifyOfferAccepted(buyerId, playerName, price, offerAcceptCtx).catch((e) => logger.warn("Offer-accept notification failed", { error: String(e) }))
        await notifyCardSold(userId, playerName, price, offerAcceptCtx).catch((e) => logger.warn("Offer-accept seller notification failed", { error: String(e) }))

        if (result.trade_id) {
          await db.from("trades").update({
            on_chain_status: "pending",
            on_chain_attempt_count: 1,
          }).eq("id", result.trade_id)
        }

        const onChain = await settleTradeOnChain(db, cardId, userId, buyerId, price)
        await recordTradeOnChainResult(db, result.trade_id, onChain)
        if (!onChain.success) {
          logger.error("Offer-accept DB committed but on-chain failed — retry pending", { tradeId: result.trade_id, errors: onChain.errors })
        }

        return NextResponse.json({ success: true, tradeId: result.trade_id, onChain })
      }

      // decline-offer kept as a no-op for old client builds — UI no longer
      // surfaces it, buyers can cancel their own offers and sellers just
      // ignore what they don't want.
      case "decline-offer": {
        return NextResponse.json({ success: true })
      }

      case "get-offers": {
        // Seller-side view: "what offers exist on the player of this card?"
        // All open offers for the player, sorted by price DESC. Includes my
        // own historical rows (e.g. my card's player happens to be offered
        // by someone). The modal uses this to let the seller pick whose
        // offer to fill.
        const { cardId } = body
        if (!cardId) return NextResponse.json({ error: "cardId required" }, { status: 400 })

        const { data: card } = await db.from("player_cards").select("player_id").eq("id", cardId).single()
        if (!card?.player_id) return NextResponse.json({ offers: [] })

        const now = new Date().toISOString()
        const { data } = await db.from("open_offers")
          .select("id, player_id, buyer_id, price_per_card, expires_at, created_at")
          .eq("player_id", card.player_id)
          .eq("status", "open")
          .or(`expires_at.is.null,expires_at.gt.${now}`)
          .order("price_per_card", { ascending: false })

        const buyerIds = [...new Set((data || []).map((o) => o.buyer_id))]
        const { data: buyers } = buyerIds.length > 0
          ? await db.from("users").select("id, display_name").in("id", buyerIds)
          : { data: [] }
        const buyerMap = new Map((buyers || []).map((b) => [b.id, b.display_name]))

        return NextResponse.json({
          offers: (data || []).map((o) => ({
            id: o.id,
            cardId, // client-provided context, not from the offer row
            playerId: o.player_id,
            buyerId: o.buyer_id,
            amount: Number(o.price_per_card),
            status: "pending",
            expiresAt: o.expires_at,
            createdAt: o.created_at,
            buyerName: buyerMap.get(o.buyer_id) || "Unknown",
          })),
        })
      }

      // ============================================
      // OPEN OFFERS (player-level buy orders)
      // "I want to buy ANY Mbappé card for $5"
      // ============================================

      case "create-open-offer": {
        const { playerId, pricePerCard, quantity } = body
        if (!playerId || !pricePerCard || pricePerCard < 0.01) return NextResponse.json({ error: "playerId and pricePerCard required" }, { status: 400 })
        const qty = quantity || 1

        const { data: rpcResult, error: rpcErr } = await db.rpc("create_open_offer", {
          p_buyer_id: userId,
          p_player_id: playerId,
          p_price_per_card: pricePerCard,
          p_quantity: qty,
        })

        if (rpcErr) {
          logger.error("create_open_offer RPC error", { error: rpcErr.message, userId })
          // Surface the actual error — common causes: RPC not deployed, balance issues
          const msg = rpcErr.message?.includes("function") ? "Open offer RPC not found — run migration 015" : rpcErr.message || "Failed to create offer"
          return NextResponse.json({ error: msg }, { status: 500 })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string }
        if (!result?.success) {
          const statusMap: Record<string, number> = { INSUFFICIENT_BALANCE: 400, DUPLICATE: 400 }
          return NextResponse.json({ error: result?.error || "Failed" }, { status: statusMap[result?.code || ""] || 400 })
        }

        return NextResponse.json({ success: true })
      }

      case "cancel-open-offer": {
        const { offerId: ooId } = body

        const { data: rpcResult, error: rpcErr } = await db.rpc("cancel_open_offer", {
          p_user_id: userId,
          p_offer_id: ooId,
        })

        if (rpcErr) {
          logger.error("cancel_open_offer RPC error", { error: rpcErr.message, userId })
          return NextResponse.json({ error: "Failed to cancel offer. Please try again." }, { status: 500 })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string }
        if (!result?.success) {
          const statusMap: Record<string, number> = { NOT_FOUND: 404, NOT_OWNER: 403, ALREADY_CLOSED: 400 }
          return NextResponse.json({ error: result?.error || "Failed" }, { status: statusMap[result?.code || ""] || 400 })
        }

        return NextResponse.json({ success: true })
      }

      case "fill-open-offer": {
        const { offerId: fillId, cardId: fillCardId } = body

        const { data: rpcResult, error: rpcErr } = await db.rpc("fill_open_offer", {
          p_seller_id: userId,
          p_offer_id: fillId,
          p_card_id: fillCardId,
          p_fee_rate: MARKETPLACE_FEE_RATE,
          p_prize_share: PRIZE_POOL_FEE_SHARE,
        })

        if (rpcErr) {
          return supabaseErrorResponse(rpcErr, "fill_open_offer RPC error (fill path)", {
            userId, offerId: fillId, cardId: fillCardId,
          })
        }

        const result = rpcResult as { success?: boolean; error?: string; code?: string; trade_id?: string; buyer_id?: string; player_id?: string; price?: number }
        if (!result?.success) {
          const statusMap: Record<string, number> = {
            NOT_FOUND: 404, NOT_OPEN: 400, ALREADY_FILLED: 400,
            CARD_NOT_FOUND: 404, NOT_OWNER: 403, PLAYER_MISMATCH: 400,
          }
          return NextResponse.json({ error: result?.error || "Fill failed" }, { status: statusMap[result?.code || ""] || 400 })
        }

        // Post-fill side effects (fire-and-forget)
        adjustBartersForRemovedCard(db, fillCardId).catch((e) => logger.warn("Post-fill barter cleanup failed", { error: String(e) }))
        const fillPlayer = getPlayerById(result.player_id || "")
        const fillCtx = { cardId: fillCardId, playerId: result.player_id, playerName: fillPlayer?.shortName }
        await notifyCardSold(userId, fillPlayer?.shortName || "card", result.price || 0, fillCtx).catch((e) => logger.warn("Post-fill seller notification failed", { error: String(e) }))
        await notifyCardBought(result.buyer_id || "", fillPlayer?.shortName || "card", result.price || 0, fillCtx).catch((e) => logger.warn("Post-fill buyer notification failed", { error: String(e) }))

        if (result.trade_id) {
          await db.from("trades").update({
            on_chain_status: "pending",
            on_chain_attempt_count: 1,
          }).eq("id", result.trade_id)
        }

        let onChain: OnChainSettleResult = { success: true, txHashes: [], errors: [] }
        if (result.buyer_id && result.price) {
          onChain = await settleTradeOnChain(db, fillCardId, userId, result.buyer_id, result.price)
        }
        await recordTradeOnChainResult(db, result.trade_id, onChain)
        if (!onChain.success) {
          logger.error("Fill DB committed but on-chain failed — retry pending", { tradeId: result.trade_id, errors: onChain.errors })
        }

        return NextResponse.json({ success: true, tradeId: result.trade_id, onChain })
      }

      case "get-open-offers": {
        const { playerId: ooPlayerId } = body
        let ooQuery = db.from("open_offers").select("*").eq("status", "open").gt("expires_at", new Date().toISOString())
        if (ooPlayerId) ooQuery = ooQuery.eq("player_id", ooPlayerId)
        const { data: openOffers } = await ooQuery.order("price_per_card", { ascending: false }).limit(50)

        const ooBuyerIds = [...new Set((openOffers || []).map((o: { buyer_id: string }) => o.buyer_id))]
        const { data: ooBuyers } = ooBuyerIds.length > 0
          ? await db.from("users").select("id, display_name").in("id", ooBuyerIds) : { data: [] }
        const ooBuyerMap = new Map(ooBuyers?.map((b: { id: string; display_name: string }) => [b.id, b.display_name]) || [])

        return NextResponse.json({
          offers: (openOffers || []).map((o: { buyer_id: string; quantity: number; filled: number }) => ({
            ...o, buyerName: ooBuyerMap.get(o.buyer_id) || "Unknown", remaining: o.quantity - o.filled,
          })),
        })
      }

      // ============================================
      // RETRY on-chain settlement for a trade whose DB swap committed but
      // whose NFT/USDC transfers failed. Callable by either buyer or seller.
      // Idempotent — already-settled trades return early with a flag.
      // ============================================
      case "retry-on-chain-trade": {
        const { tradeId } = body
        if (!tradeId) return NextResponse.json({ error: "tradeId required" }, { status: 400 })

        const { data: trade } = await db.from("trades")
          .select("id, card_id, seller_id, buyer_id, price, on_chain_status, on_chain_attempt_count")
          .eq("id", tradeId).single()
        if (!trade) return NextResponse.json({ error: "Trade not found" }, { status: 404 })
        if (trade.on_chain_status === "settled") {
          return NextResponse.json({ success: true, alreadySettled: true })
        }
        if (trade.seller_id !== userId && trade.buyer_id !== userId) {
          return NextResponse.json({ error: "Not a participant in this trade" }, { status: 403 })
        }

        await db.from("trades").update({
          on_chain_status: "pending",
          on_chain_attempt_count: (trade.on_chain_attempt_count ?? 0) + 1,
        }).eq("id", tradeId)

        const onChain = await settleTradeOnChain(
          db, trade.card_id, trade.seller_id, trade.buyer_id, Number(trade.price),
        )
        await recordTradeOnChainResult(db, tradeId, onChain)

        return NextResponse.json({ success: onChain.success, onChain })
      }

      default:
        return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    }
  } catch (err) {
    return errorResponse(err, "Marketplace POST error")
  }
}
