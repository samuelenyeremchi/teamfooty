import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"

// POST /api/leagues/[id]/barter  { cardId: uuid, toUser: uuid }
//
// Day 8 stub. Settles a league barter instantly (no negotiation flow yet) —
// the caller is the FROM user, the card flips owner, a league_trades row
// records the swap. UX for counter-offers / threads lands post-sprint and
// will extend this endpoint rather than replace it.
//
// Both users must be league members. The card must belong to the FROM
// user (the caller). Barters work in both casual and open modes.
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
    if (!cardId || !toUser) return NextResponse.json({ error: "cardId and toUser required" }, { status: 400 })

    let fromUser: string | null = null
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: row } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      fromUser = row?.id ?? null
    }
    if (!fromUser) return NextResponse.json({ error: "Unknown caller" }, { status: 403 })
    if (fromUser === toUser) return NextResponse.json({ error: "Can't barter with yourself" }, { status: 400 })

    // Both parties must be league members.
    const { data: members } = await db
      .from("league_members")
      .select("user_id")
      .eq("league_id", leagueId)
      .in("user_id", [fromUser, toUser])
    if ((members?.length ?? 0) < 2) {
      return NextResponse.json({ error: "Both users must be league members" }, { status: 403 })
    }

    // Caller must own the card AND it must live in this league.
    const { data: card } = await db
      .from("league_cards")
      .select("id, league_id, owner_id")
      .eq("id", cardId)
      .maybeSingle()
    if (!card || card.league_id !== leagueId) return NextResponse.json({ error: "Card not in this league" }, { status: 404 })
    if (card.owner_id !== fromUser) return NextResponse.json({ error: "Not your card" }, { status: 403 })

    // Flip ownership + clear any listing state (mirror main-marketplace pattern).
    const { error: updErr } = await db
      .from("league_cards")
      .update({ owner_id: toUser, is_listed: false, list_price: null })
      .eq("id", cardId)
    if (updErr) return supabaseErrorResponse(updErr, "League barter update failed", { leagueId, cardId })

    const { data: trade, error: tradeErr } = await db
      .from("league_trades")
      .insert({
        league_id: leagueId,
        card_id: cardId,
        from_user: fromUser,
        to_user: toUser,
        type: "barter",
      })
      .select("id, settled_at")
      .single()
    if (tradeErr) return supabaseErrorResponse(tradeErr, "League barter log failed", { leagueId, cardId })

    return NextResponse.json({ success: true, tradeId: trade.id, settledAt: trade.settled_at }, { status: 201 })
  } catch (err) {
    return errorResponse(err, "League barter error", { leagueId })
  }
}
