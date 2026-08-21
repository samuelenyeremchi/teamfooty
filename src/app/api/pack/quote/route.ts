// POST /api/pack/quote — reserve a pack and say what to pay.
//
// Step one of a two-step purchase. There is no custody and no
// privileged role on USDG, so the server cannot pull funds: the buyer
// has to send the payment themselves. That makes the flow
//
//   quote  →  buyer pays from their wallet  →  claim with the tx hash
//
// and this is the quote. It reserves the buyer's slot (the once-per-
// account index, or the row-locked weekly booster supply) and returns
// the exact address, token and amount to send. Nothing is minted and
// no money moves here.
//
// Reserving BEFORE payment rather than after is deliberate. The
// Transfer Booster is capped at ~10% of active users and drops at a
// known moment; letting people pay first and allocating after would
// mean refunding whoever pressed buy 341st. A reservation that expires
// costs nobody anything.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { PACK_SKUS, isPackOnSale, packClosesAt, type PackSkuId } from "@/lib/packs"
import { weekKey, isDropOpen, dropOpensAt } from "@/lib/week-key"
import {
  getPaymentTarget,
  isPaymentConfigured,
  usdgToUnits,
} from "@/lib/chain-payments"
import { resolveWalletAddress } from "@/lib/pack-issue"
import { errorResponse } from "@/lib/api-errors"
import { logger } from "@/lib/logger"
import { launchGate } from "@/lib/launch-gate"
import { LAUNCH_AT } from "@/lib/utils"

function isPackSkuId(v: unknown): v is PackSkuId {
  return typeof v === "string" && v in PACK_SKUS
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const userId: string | undefined =
    body && typeof body.userId === "string" ? body.userId : undefined
  const skuId: unknown = body?.sku

  const rl = await enforceRateLimit(req, "pack", userId)
  if (rl) return rl

  // Closed until 1 September. This is the way IN to a purchase, so it
  // is the right place to stop one — the claim step is deliberately
  // left open so anyone who has already paid can still collect. A gate
  // that takes money and then refuses to hand over the cards is worse
  // than no gate.
  const closed = launchGate()
  if (closed) return NextResponse.json(closed, { status: 503 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })
  }

  const db = getServiceClient()
  if (!db) {
    return NextResponse.json({ error: "Database not configured." }, { status: 500 })
  }

  try {
    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
    if (!isPackSkuId(skuId)) {
      return NextResponse.json(
        { error: `Unknown pack: ${String(skuId)}`, available: Object.keys(PACK_SKUS) },
        { status: 400 },
      )
    }

    // The session must own the account it is buying for.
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

    // Intro packs are a launch window, not a permanent entitlement.
    //
    // Enforced here rather than only in the shop UI because the UI is
    // a suggestion. A closed SKU that still quotes is a SKU that is
    // still on sale to anyone who can send a POST, which is exactly
    // the population that farms it.
    const sku = PACK_SKUS[skuId]
    if (!isPackOnSale(sku, LAUNCH_AT, new Date())) {
      const closedAt = packClosesAt(sku, LAUNCH_AT)
      return NextResponse.json(
        {
          error:
            `The ${sku.label} was a launch offer and has closed. New cards come from the ` +
            `Thursday Transfer Booster drop, or from other players on the marketplace.`,
          code: "SKU_CLOSED",
          closedAt: closedAt?.toISOString() ?? null,
        },
        { status: 410 },
      )
    }

    if (!isPaymentConfigured()) {
      // Selling packs with no verifiable destination would mean issuing
      // them on an unbacked claim. Refuse rather than fall back to free.
      logger.error("pack quote: payments not configured", { sku: skuId })
      return NextResponse.json(
        { error: "Packs aren't on sale yet on this deployment." },
        { status: 503 },
      )
    }

    const target = getPaymentTarget()

    // The buyer pays from this wallet and no other — the claim step
    // checks the payment's sender against it. Quoting it back is what
    // lets the client show "pay from …" before anything is signed.
    const wallet = await resolveWalletAddress(db, userId)
    if (!wallet) {
      return NextResponse.json(
        { error: "Your wallet isn't ready yet. Give it a few seconds and try again." },
        { status: 409 },
      )
    }

    // ---- Reserve ----
    //
    // Capped and uncapped SKUs reserve differently: the Transfer
    // Booster has to lock the week's supply row, which the generic
    // path can't do.

    let purchaseId: string
    let remaining: number | null = null

    if (sku.weeklyCapFraction != null) {
      if (!isDropOpen()) {
        return NextResponse.json(
          {
            error: "This week's drop hasn't opened yet.",
            opensAt: dropOpensAt().toISOString(),
          },
          { status: 409 },
        )
      }

      const { data, error } = await db.rpc("claim_booster_slot", {
        p_user_id: userId,
        p_week_key: weekKey(),
        p_price: sku.price,
      })
      if (error) throw new Error(`claim_booster_slot: ${error.message}`)

      const result = data as { ok: boolean; code?: string; purchaseId?: string; remaining?: number }
      if (!result?.ok) {
        const status = result?.code === "SOLD_OUT" ? 409 : 400
        return NextResponse.json({ error: boosterMessage(result?.code), code: result?.code }, { status })
      }
      purchaseId = result.purchaseId as string
      remaining = result.remaining ?? null
    } else {
      const { data, error } = await db.rpc("reserve_pack_purchase", {
        p_user_id: userId,
        p_sku: sku.id,
        p_price: sku.price,
      })
      if (error) throw new Error(`reserve_pack_purchase: ${error.message}`)

      const result = data as { ok: boolean; code?: string; purchaseId?: string; resumed?: boolean }
      if (!result?.ok) {
        return NextResponse.json(
          {
            error:
              result?.code === "ALREADY_OWNED"
                ? `You've already bought the ${sku.label}.`
                : "That pack can't be reserved right now.",
            code: result?.code,
          },
          { status: 409 },
        )
      }
      purchaseId = result.purchaseId as string
    }

    return NextResponse.json({
      purchaseId,
      sku: {
        id: sku.id,
        label: sku.label,
        cards: sku.cards,
        description: sku.description,
      },
      payment: {
        // Amount in both forms: the number to show, and the exact
        // integer to put in the transaction. Letting the client derive
        // the second from the first is how a rounding disagreement
        // turns into a payment that fails verification.
        priceUsdg: sku.price,
        amountUnits: usdgToUnits(sku.price).toString(),
        decimals: target.decimals,
        token: target.token,
        to: target.treasury,
        chainId: target.chainId,
        from: wallet,
      },
      remaining,
    })
  } catch (err) {
    return errorResponse(err, "Pack quote error", { userId, sku: String(skuId) })
  }
}

function boosterMessage(code?: string): string {
  switch (code) {
    case "SOLD_OUT":
      return "This week's Transfer Boosters are gone. The next drop is Thursday."
    case "ALREADY_CLAIMED_THIS_WEEK":
      return "You've already got this week's Transfer Booster."
    case "WEEK_NOT_OPEN":
      return "This week's drop hasn't been opened yet."
    default:
      return "That pack can't be reserved right now."
  }
}
