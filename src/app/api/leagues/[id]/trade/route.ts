import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"

// POST /api/leagues/[id]/trade  { cardId, toUser, amountUsdc, onchainTxHash }
//
// Cash trade inside an Open-mode league. The actual MockUSDC transfer
// happens client-side before this endpoint is called — we just record
// the settlement. Casual-mode leagues reject cash trades hard.
//
// Day 8 stub: we trust the provided onchainTxHash and don't verify it
// against the chain yet. The verify step lands post-sprint alongside
// a retry sweep (mirrors the main-marketplace on_chain_status pattern).
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const rl = await enforceRateLimit(req, "trade")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id: leagueId } = await ctx.params
  if (!leagueId) return NextResponse.json({ error: "league id required" }, { status: 400 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json().catch(() => null)
    const cardId = typeof body?.cardId === "string" ? body.cardId : ""
    const toUser = typeof body?.toUser === "string" ? body.toUser : ""
    const amountUsdc = Number(body?.amountUsdc)
    const onchainTxHash = typeof body?.onchainTxHash === "string" ? body.onchainTxHash : ""

    if (!cardId || !toUser) return NextResponse.json({ error: "cardId and toUser required" }, { status: 400 })
    if (!Number.isFinite(amountUsdc) || amountUsdc <= 0) {
      return NextResponse.json({ error: "amountUsdc must be positive" }, { status: 400 })
    }
    if (!onchainTxHash.startsWith("0x") || onchainTxHash.length < 10) {
      return NextResponse.json({ error: "onchainTxHash required (0x-prefixed)" }, { status: 400 })
    }

    let fromUser: string | null = null
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: row } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      fromUser = row?.id ?? null
    }
    if (!fromUser) return NextResponse.json({ error: "Unknown caller" }, { status: 403 })
    if (fromUser === toUser) return NextResponse.json({ error: "Can't trade with yourself" }, { status: 400 })

    // Mode gate. Hard reject in casual — the whole point is that casual
    // leagues stay barter-only, so no silent fallthrough.
    const { data: league } = await db
      .from("leagues")
      .select("id, mode")
      .eq("id", leagueId)
      .maybeSingle()
    if (!league) return NextResponse.json({ error: "League not found" }, { status: 404 })
    if (league.mode !== "open") {
      return NextResponse.json({ error: "Cash trades are disabled in casual leagues" }, { status: 400 })
    }

    // Both parties must be members.
    const { data: members } = await db
      .from("league_members")
      .select("user_id")
      .eq("league_id", leagueId)
      .in("user_id", [fromUser, toUser])
    if ((members?.length ?? 0) < 2) {
      return NextResponse.json({ error: "Both users must be league members" }, { status: 403 })
    }

    // Card lives in this league and belongs to the caller.
    const { data: card } = await db
      .from("league_cards")
      .select("id, league_id, owner_id")
      .eq("id", cardId)
      .maybeSingle()
    if (!card || card.league_id !== leagueId) return NextResponse.json({ error: "Card not in this league" }, { status: 404 })
    if (card.owner_id !== fromUser) return NextResponse.json({ error: "Not your card" }, { status: 403 })

    const { error: updErr } = await db
      .from("league_cards")
      .update({ owner_id: toUser, is_listed: false, list_price: null })
      .eq("id", cardId)
    if (updErr) return supabaseErrorResponse(updErr, "League cash-trade update failed", { leagueId, cardId })

    const { data: trade, error: tradeErr } = await db
      .from("league_trades")
      .insert({
        league_id: leagueId,
        card_id: cardId,
        from_user: fromUser,
        to_user: toUser,
        type: "cash",
        amount_usdc: amountUsdc,
        onchain_tx_hash: onchainTxHash,
      })
      .select("id, settled_at")
      .single()
    if (tradeErr) return supabaseErrorResponse(tradeErr, "League cash-trade log failed", { leagueId, cardId })

    return NextResponse.json({ success: true, tradeId: trade.id, settledAt: trade.settled_at }, { status: 201 })
  } catch (err) {
    return errorResponse(err, "League trade error", { leagueId })
  }
}
