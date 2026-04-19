import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { logger } from "@/lib/logger"
import { balanceFaucetSchema, parseBody } from "@/lib/api-schemas"
import { FAUCET_AMOUNT } from "@/lib/utils"
import { mintMockUsdc } from "@/lib/chain"

// GET /api/balance?userId=xxx — get own balance (auth required)
// Returns { balance, faucetClaimed } so the UI can hide the faucet button
// once the one-time Season Zero faucet has already been consumed.
export async function GET(req: NextRequest) {
  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const db = getServiceClient()
  if (!db) return NextResponse.json({ balance: 0, faucetClaimed: false })

  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ balance: 0, faucetClaimed: false })

  // Verify the userId belongs to the authenticated user
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }
  }

  const { data } = await db.from("users").select("balance").eq("id", userId).single()
  const { count: faucetCount } = await db
    .from("balance_transactions")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("type", "faucet")
  return NextResponse.json({
    balance: Number(data?.balance || 0),
    faucetClaimed: (faucetCount ?? 0) > 0,
  })
}

// POST /api/balance — claim faucet (auth required)
export async function POST(req: NextRequest) {
  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json()
    const { action, userId } = body
    if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

    if (action === "faucet") {
      const v = parseBody(balanceFaucetSchema, body)
      if (v.error) return v.error
    }

    // Verify ownership — userId must belong to the authenticated user
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      if (!authUser || authUser.id !== userId) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 })
      }
    }

    if (action === "faucet") {
      // Season Zero faucet is one-time per user. Any prior faucet transaction
      // blocks further claims — even if the user's balance is now zero.
      const { count: priorClaims } = await db
        .from("balance_transactions")
        .select("*", { count: "exact", head: true })
        .eq("user_id", userId)
        .eq("type", "faucet")

      if ((priorClaims ?? 0) > 0) {
        return NextResponse.json(
          { error: "Faucet already claimed. Season Zero grants $100 once per account.", code: "ALREADY_CLAIMED" },
          { status: 409 },
        )
      }

      const { data: user } = await db.from("users").select("balance").eq("id", userId).single()
      if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 })

      const newBalance = Number(user.balance || 0) + FAUCET_AMOUNT
      await db.from("users").update({ balance: newBalance }).eq("id", userId)
      await db.from("balance_transactions").insert({
        user_id: userId,
        type: "faucet",
        amount: FAUCET_AMOUNT,
        description: `Season Zero one-time $${FAUCET_AMOUNT} faucet`,
      })

      // Mint MockUSDC on-chain — await so it completes before function terminates
      const { data: userWallet } = await db.from("users").select("wallet_address").eq("id", userId).single()
      if (userWallet?.wallet_address) {
        try {
          const r = await mintMockUsdc(userWallet.wallet_address, FAUCET_AMOUNT)
          if (!r.success) logger.warn("Faucet on-chain mint failed", { error: r.error })
        } catch (e) {
          logger.warn("Faucet on-chain mint error", { error: String(e) })
        }
      }

      return NextResponse.json({ success: true, balance: newBalance, faucetClaimed: true })
    }

    return NextResponse.json({ error: "Unknown action" }, { status: 400 })
  } catch (err) {
    logger.error("Balance API error", { error: err instanceof Error ? err.message : String(err) })
    return NextResponse.json({ error: err instanceof Error ? err.message : JSON.stringify(err) }, { status: 500 })
  }
}
