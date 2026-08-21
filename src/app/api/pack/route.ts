// POST /api/pack — claim a pack against a confirmed payment.
// GET  /api/pack — the caller's cards.
//
// Step two of the purchase. `/api/pack/quote` reserved the slot and
// said what to pay; the buyer sent USDG from their own wallet; this
// route proves it and issues the cards.
//
// ── Everything the client says here is a claim ──
//
// The request carries a purchase id and a transaction hash. Neither is
// trusted:
//
//   * the purchase must belong to the authenticated account
//   * the payment is read off the chain, not off the request — token,
//     recipient, sender and amount all checked against the receipt
//   * the hash is claimed by a unique index, so one payment buys one
//     pack no matter how many times it is quoted
//
// The last one can't be done on-chain. A replayed hash is a genuinely
// valid transaction every time it's verified; only our own records can
// say it has already been spent. `settle_pack_purchase` claims it and
// flips the status in one statement, so two concurrent claims can't
// both win.
//
// ── Failure is not the same as refusal ──
//
// A payment that hasn't confirmed yet leaves the purchase pending so
// the buyer can retry. A payment that reverted, came from the wrong
// wallet or underpaid is rejected without consuming the reservation.
// Only a verified payment moves the row to `paid`, and only then are
// cards written.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { PACK_SKUS, type PackSkuId } from "@/lib/packs"
import { verifyUsdgPayment, isPaymentConfigured } from "@/lib/chain-payments"
import { issuePackCards, loadReleasedPlayerIds, resolveWalletAddress } from "@/lib/pack-issue"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"
import { logger } from "@/lib/logger"

export const maxDuration = 60

interface PurchaseRow {
  id: string
  user_id: string
  sku: PackSkuId
  price_usdg: string | number
  status: string
  week_key: string | null
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const userId: string | undefined =
    body && typeof body.userId === "string" ? body.userId : undefined
  const purchaseId: string | undefined =
    body && typeof body.purchaseId === "string" ? body.purchaseId : undefined
  const txHash: string | undefined =
    body && typeof body.txHash === "string" ? body.txHash : undefined

  const rl = await enforceRateLimit(req, "pack", userId)
  if (rl) return rl

  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
  }

  const db = getServiceClient()
  if (!db) {
    logger.error("Pack API: DB client unavailable", { hint: "Check SUPABASE_SERVICE_ROLE_KEY" })
    return NextResponse.json({ error: "Database not configured." }, { status: 500 })
  }

  try {
    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
    if (!purchaseId || !txHash) {
      return NextResponse.json(
        {
          error: "purchaseId and txHash are required. Call /api/pack/quote first.",
        },
        { status: 400 },
      )
    }
    if (!isPaymentConfigured()) {
      return NextResponse.json(
        { error: "Packs aren't on sale yet on this deployment." },
        { status: 503 },
      )
    }

    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db
        .from("users")
        .select("id")
        .eq("privy_id", auth.privyId)
        .single()
      if (!authUser || authUser.id !== userId) {
        return NextResponse.json({ error: "User ID mismatch" }, { status: 403 })
      }
    }

    // ---- The purchase must be this buyer's, and still open ----

    const { data: purchaseRaw, error: purchaseErr } = await db
      .from("pack_purchases")
      .select("id, user_id, sku, price_usdg, status, week_key")
      .eq("id", purchaseId)
      .maybeSingle()

    if (purchaseErr) {
      return supabaseErrorResponse(purchaseErr, "Purchase lookup failed", { purchaseId })
    }
    const purchase = purchaseRaw as PurchaseRow | null
    if (!purchase) {
      return NextResponse.json({ error: "No such purchase." }, { status: 404 })
    }
    // Checked rather than filtered in the query, so quoting somebody
    // else's purchase id reads as forbidden rather than not-found.
    if (purchase.user_id !== userId) {
      logger.warn("pack claim: purchase belongs to another account", { purchaseId, userId })
      return NextResponse.json({ error: "That purchase isn't yours." }, { status: 403 })
    }
    if (purchase.status !== "pending") {
      return NextResponse.json(
        { error: `This purchase is already ${purchase.status}.`, status: purchase.status },
        { status: 409 },
      )
    }

    const sku = PACK_SKUS[purchase.sku]
    if (!sku) {
      return NextResponse.json({ error: `Unknown SKU: ${purchase.sku}` }, { status: 500 })
    }

    // ---- Prove the payment ----
    //
    // The wallet comes from the database. Taking it from the request
    // would let anyone claim a pack by quoting a stranger's payment.

    const wallet = await resolveWalletAddress(db, userId)
    if (!wallet) {
      return NextResponse.json(
        { error: "Your wallet isn't ready yet. Try again in a moment." },
        { status: 409 },
      )
    }

    const priceUsdg = Number(purchase.price_usdg)
    const verification = await verifyUsdgPayment({
      txHash,
      expectedFrom: wallet,
      priceUsdg,
    })

    if (!verification.ok) {
      // `no_receipt` is retryable — the transaction may simply not have
      // confirmed yet — so the reservation is left alone. Everything
      // else is a rejection of this attempt, not of the purchase; the
      // buyer can pay again against the same quote.
      const retryable = verification.reason === "no_receipt"
      logger.info("pack claim: payment rejected", {
        purchaseId,
        userId,
        reason: verification.reason,
        paid: verification.paidUnits.toString(),
        required: verification.requiredUnits.toString(),
      })
      return NextResponse.json(
        {
          error: verification.message ?? "That payment couldn't be verified.",
          code: verification.reason,
          retryable,
        },
        { status: retryable ? 202 : 400 },
      )
    }

    // ---- Claim the payment and mark it paid, atomically ----

    const { data: settleRaw, error: settleErr } = await db.rpc("settle_pack_purchase", {
      p_purchase_id: purchaseId,
      p_tx_hash: txHash.toLowerCase(),
    })
    if (settleErr) throw new Error(`settle_pack_purchase: ${settleErr.message}`)

    const settle = settleRaw as { ok: boolean; code?: string; status?: string }
    if (!settle?.ok) {
      if (settle?.code === "TX_ALREADY_SPENT") {
        logger.warn("pack claim: payment hash replayed", { purchaseId, userId, txHash })
        return NextResponse.json(
          { error: "That payment has already been used for a pack.", code: settle.code },
          { status: 409 },
        )
      }
      return NextResponse.json(
        { error: "This purchase has already been settled.", code: settle?.code },
        { status: 409 },
      )
    }

    // ---- Issue the cards ----
    //
    // Past this line the buyer has paid. A failure here must not look
    // like a refusal: the purchase stays `paid` so it can be reissued
    // or refunded, and the response says so.

    const released = await loadReleasedPlayerIds(db)
    const uclClubIds = sku.pool === "ucl" ? await loadUclClubIds(db) : new Set<string>()

    const { count: totalPacks } = await db
      .from("pack_purchases")
      .select("id", { count: "exact", head: true })
      .in("status", ["paid", "minted"])

    const issued = await issuePackCards({
      db,
      userId,
      sku,
      purchaseId,
      releasedPlayerIds: released,
      uclClubIds,
      soldOutPlayerIds: new Set(),
      packOrdinal: totalPacks ?? null,
    })

    if (!issued.ok) {
      logger.error("pack claim: paid but not issued", {
        purchaseId,
        userId,
        code: issued.code,
        error: issued.error,
      })
      return NextResponse.json(
        {
          error: issued.error ?? "Your payment went through but the pack couldn't be dealt.",
          code: issued.code,
          purchaseId,
          paid: true,
        },
        { status: 500 },
      )
    }

    const { error: markErr } = await db.rpc("mark_pack_minted", {
      p_purchase_id: purchaseId,
      p_mint_tx: issued.onChain.txHashes?.[0] ?? null,
    })
    if (markErr) {
      // The cards exist and are owned. A status that lags is a
      // reporting problem, not a customer-facing one.
      logger.warn("pack claim: mark_pack_minted failed", { purchaseId, error: markErr.message })
    }

    return NextResponse.json({
      success: true,
      purchaseId,
      pack: { sku: sku.id, cards: issued.cards },
      onChain: issued.onChain,
    })
  } catch (err) {
    return errorResponse(err, "Pack claim error", { userId, purchaseId })
  }
}

/** Clubs in this season's UCL, for the UCL Pack's pool.
 *
 *  An empty set is NOT "everyone eligible" — filterPoolForSku returns
 *  no pool, canFillPack refuses, and the buyer is told so. Silently
 *  widening a premium pack's pool to the whole league would be worse
 *  than refusing to sell it. */
async function loadUclClubIds(
  db: NonNullable<ReturnType<typeof getServiceClient>>,
): Promise<Set<string>> {
  const { data, error } = await db
    .from("competitions")
    .select("participating_clubs")
    .eq("id", "s2627-carlos")
    .maybeSingle()

  if (error || !data) {
    logger.warn("pack claim: UCL club list unavailable", { error: error?.message })
    return new Set()
  }
  const clubs = (data as { participating_clubs: unknown }).participating_clubs
  if (!Array.isArray(clubs)) return new Set()
  return new Set(clubs.map((c) => String(c)))
}

// GET /api/pack — the caller's cards.
export async function GET(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ cards: [] })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ cards: [] })

  try {
    const { data: cards } = await db
      .from("player_cards")
      .select(
        "id, player_id, mint_number, is_listed, list_price, list_expires_at, token_id, acquired_at, captained_count, captain_bonus_points, motm_count, best_round_points, best_round_opponent, qualified_to_knockouts_at, acquisition_price, pack_ordinal",
      )
      .eq("owner_id", userId)
      .order("acquired_at", { ascending: false })

    return NextResponse.json({ cards: cards || [] })
  } catch (err) {
    logger.error("Pack GET error", {
      userId,
      error: err instanceof Error ? err.message : String(err),
    })
    return NextResponse.json({ cards: [] })
  }
}
