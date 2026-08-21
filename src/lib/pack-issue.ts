// Turning a paid purchase into cards.
//
// Everything from "the money is confirmed" to "the buyer owns eleven
// NFTs" lives here, so the routes above it stay about authorization and
// payment rather than about card mechanics.
//
// ── Ordering, and why it is this way ──
//
//   1. build the pool and check it can fill the pack
//   2. insert the card rows
//   3. compute and persist token ids
//   4. mint on-chain, synchronously
//   5. stamp minted_at on the ones that landed
//
// Step 1 comes before anything is written because a pool that can't
// fill a pack is a refusal, not a half-issued pack. Step 4 is
// synchronous because fire-and-forget minting is what put the database
// and the chain out of step in the first place — a card that exists in
// Postgres and not on-chain can be listed for sale and then fail to
// transfer.
//
// The one thing this file deliberately does NOT do is decide whether
// the buyer is entitled to a pack. That is a payment and an index, and
// it happens before the first line here runs.

import { generatePack } from "./pack-generator"
import { filterPoolForSku, canFillPack } from "./player-pool"
import { ALL_PLAYERS } from "@/data/players"
import { mintCardsForUser } from "./chain"
import { areContractsDeployed } from "./contracts"
import { grantAchievement } from "./achievements"
import { logger } from "./logger"
import type { PackSku } from "./packs"
import type { getServiceClient } from "./supabase-server"

type Db = NonNullable<ReturnType<typeof getServiceClient>>

/**
 * Deterministic token id from a player id.
 *
 * Must match the mint API and the on-chain player registration — the
 * three compute it independently, and a divergence mints cards nobody
 * can trade. Kept as a plain function rather than a lookup so it can't
 * drift with a stale table.
 */
export function playerIdToTokenId(playerId: string): number {
  let hash = 0
  for (let i = 0; i < playerId.length; i++) {
    hash = (hash << 5) - hash + playerId.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

/**
 * The buyer's wallet, from the database.
 *
 * Never from the request body. An earlier version trusted a
 * client-supplied address so the client could skip waiting for Privy's
 * async wallet provisioning; that let a compromised session redirect
 * the mint to any address it liked. The retry loop preserves the same
 * twelve-second window without the trust.
 */
export async function resolveWalletAddress(db: Db, userId: string): Promise<string | null> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const { data: userRow } = await db
      .from("users")
      .select("wallet_address")
      .eq("id", userId)
      .single()
    const wallet = userRow?.wallet_address
    if (typeof wallet === "string" && wallet.startsWith("0x")) return wallet
    if (attempt < 5) await new Promise((r) => setTimeout(r, 2000))
  }
  return null
}

export interface IssuedCard {
  id: string
  playerId: string
  mintNumber: number
}

export interface IssuePackResult {
  ok: boolean
  /** Set when the pack could not be issued at all. */
  error?: string
  code?: "POOL_EXHAUSTED" | "INSERT_FAILED"
  cards: IssuedCard[]
  onChain: {
    minted: number
    failedTokenIds: number[]
    txHashes?: string[]
    error?: string
  }
}

export interface IssuePackArgs {
  db: Db
  userId: string
  sku: PackSku
  /** Ties the cards to the purchase that paid for them. */
  purchaseId?: string
  /** Players currently in circulation, or null when release tracking
   *  isn't configured. See filterPoolForSku — null means "treat
   *  everything as released", which is a development convenience and
   *  must not be the production path. */
  releasedPlayerIds?: Set<string> | null
  uclClubIds?: Set<string>
  soldOutPlayerIds?: Set<string>
  /** Platform-wide pack ordinal, for the "OPENED PACK #N" chip. */
  packOrdinal?: number | null
}

export async function issuePackCards({
  db,
  userId,
  sku,
  purchaseId,
  releasedPlayerIds = null,
  uclClubIds = new Set<string>(),
  soldOutPlayerIds = new Set<string>(),
  packOrdinal = null,
}: IssuePackArgs): Promise<IssuePackResult> {
  const empty: IssuePackResult["onChain"] = { minted: 0, failedTokenIds: [] }

  const pool = filterPoolForSku(sku, {
    all: ALL_PLAYERS,
    releasedPlayerIds,
    uclClubIds,
    soldOutPlayerIds,
  })

  // Refuse before writing anything. A pack that can't be filled from
  // the SKU's pool is not a pack with fewer cards in it.
  if (!canFillPack(sku, pool)) {
    return {
      ok: false,
      code: "POOL_EXHAUSTED",
      error: "Not enough players in circulation to fill this pack.",
      cards: [],
      onChain: empty,
    }
  }

  const pack = generatePack(userId, sku, { pool })

  const cardRows = pack.cards.map((card: { playerId: string; mintNumber: number }) => ({
    player_id: card.playerId,
    owner_id: userId,
    mint_number: card.mintNumber,
    is_listed: false,
    list_price: null,
    token_id: null,
    listable_after: null,
    pack_ordinal: packOrdinal,
  }))

  const { data: insertedCards, error: insertErr } = await db
    .from("player_cards")
    .insert(cardRows)
    .select("id, player_id, mint_number")

  if (insertErr || !insertedCards || insertedCards.length === 0) {
    logger.error("pack issue: card insert failed", {
      userId,
      sku: sku.id,
      purchaseId,
      error: insertErr?.message,
    })
    return {
      ok: false,
      code: "INSERT_FAILED",
      error: insertErr?.message ?? "Cards inserted but no data returned.",
      cards: [],
      onChain: empty,
    }
  }

  // Token ids are persisted before the mint so the DB and the chain
  // stay aligned even if the mint has to be retried later.
  const tokenAssignments = insertedCards.map((c) => ({
    id: c.id as string,
    playerId: c.player_id as string,
    tokenId: playerIdToTokenId(c.player_id as string),
  }))
  await Promise.all(
    tokenAssignments.map((t) => db.from("player_cards").update({ token_id: t.tokenId }).eq("id", t.id)),
  )

  const onChain = await mintIssuedCards(db, userId, tokenAssignments)

  await grantAchievements(db, userId, insertedCards.length)

  return {
    ok: true,
    cards: insertedCards.map((c) => ({
      id: c.id as string,
      playerId: c.player_id as string,
      mintNumber: c.mint_number as number,
    })),
    onChain,
  }
}

async function mintIssuedCards(
  db: Db,
  userId: string,
  tokenAssignments: Array<{ id: string; tokenId: number }>,
): Promise<IssuePackResult["onChain"]> {
  if (!areContractsDeployed()) {
    return { minted: 0, failedTokenIds: [] }
  }

  const wallet = await resolveWalletAddress(db, userId)
  if (!wallet) {
    // The cards exist and are owned in the database; only the chain
    // leg is outstanding, and /api/mint can finish it once Privy's
    // wallet provisioning lands. Failing the purchase here would take
    // the buyer's money and give them nothing.
    logger.warn("pack issue: wallet not synced, on-chain mint deferred", { userId })
    return {
      minted: 0,
      failedTokenIds: tokenAssignments.map((t) => t.tokenId),
      error: "wallet_not_synced",
    }
  }

  const result = await mintCardsForUser(
    wallet,
    tokenAssignments.map((t) => t.tokenId),
  )

  if (!result.success) {
    logger.error("pack issue: on-chain mint partially or fully failed", {
      userId,
      wallet,
      minted: result.minted,
      failed: result.failed,
      error: result.error,
    })
  }

  // Stamp only what landed. Any token id in `failed` leaves every card
  // sharing that id unstamped, so the retry route picks them all up —
  // conservative, because a wrongly-stamped card never gets minted.
  const failedTokenIds = new Set<number>(result.failed)
  const toStamp = tokenAssignments.filter((t) => !failedTokenIds.has(t.tokenId)).map((t) => t.id)
  if (toStamp.length > 0) {
    const { error } = await db
      .from("player_cards")
      .update({ minted_at: new Date().toISOString() })
      .in("id", toStamp)
    if (error) {
      logger.warn("pack issue: stamping minted_at failed", { userId, count: toStamp.length, error: error.message })
    }
  }

  return {
    minted: result.minted,
    failedTokenIds: result.failed,
    txHashes: result.txHashes,
    error: result.error,
  }
}

/** Achievements are best-effort. A ledger hiccup must not fail a
 *  purchase the buyer has already paid for. */
async function grantAchievements(db: Db, userId: string, justIssued: number): Promise<void> {
  await grantAchievement(userId, "first_pack").catch((err) => {
    logger.warn("first_pack achievement grant failed", { userId, error: String(err) })
  })

  const { count } = await db
    .from("player_cards")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", userId)
  const totalOwned = Number(count ?? justIssued)

  if (totalOwned >= 10) await grantAchievement(userId, "collection_10").catch(() => {})
  if (totalOwned >= 22) await grantAchievement(userId, "collection_22").catch(() => {})
}

/**
 * Players currently in circulation, or null when the release table is
 * empty.
 *
 * Null and "empty set" mean opposite things and the difference is
 * load-bearing: an empty set would fill packs with nothing, while null
 * is the documented "release tracking not configured" path that treats
 * every player as released. Production wants rows in the table; a
 * development database with none should still deal packs.
 */
export async function loadReleasedPlayerIds(db: Db): Promise<Set<string> | null> {
  const { data, error } = await db.from("player_releases").select("player_id")
  if (error) {
    logger.warn("pack issue: release lookup failed, treating all players as released", {
      error: error.message,
    })
    return null
  }
  if (!data || data.length === 0) return null
  return new Set(data.map((r) => r.player_id as string))
}
