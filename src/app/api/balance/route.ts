import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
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
  // Parse body up front so the rate-limit can bucket by userId, not IP.
  // Shared IPs otherwise block each other's faucet retries despite the
  // hard one-per-user gate living in the DB.
  const body = await req.json().catch(() => null)
  const action: string | undefined = body && typeof body.action === "string" ? body.action : undefined
  const userId: string | undefined = body && typeof body.userId === "string" ? body.userId : undefined

  const rl = await enforceRateLimit(req, "faucet", userId)
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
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
      const description = `Season Zero one-time $${FAUCET_AMOUNT} faucet`

      // Preferred path: atomic RPC (migration 023). Both the transaction row
      // and the balance update happen in a single DB transaction, and the
      // unique partial index on balance_transactions(user_id) WHERE type='faucet'
      // guarantees only one row can ever exist per user — no TOCTOU race.
      const { data: rpcResult, error: rpcErr } = await db.rpc("claim_season_zero_faucet", {
        p_user_id: userId,
        p_amount: FAUCET_AMOUNT,
        p_description: description,
      })

      let newBalance: number

      if (!rpcErr && rpcResult) {
        const result = rpcResult as { success?: boolean; code?: string; balance?: number }
        if (!result.success) {
          if (result.code === "ALREADY_CLAIMED") {
            return NextResponse.json(
              { error: "Faucet already claimed. Season Zero grants $100 once per account.", code: "ALREADY_CLAIMED" },
              { status: 409 },
            )
          }
          if (result.code === "USER_NOT_FOUND") {
            return NextResponse.json({ error: "User not found" }, { status: 404 })
          }
          return NextResponse.json({ error: "Faucet claim failed", code: result.code }, { status: 400 })
        }
        newBalance = Number(result.balance ?? 0)
      } else {
        // Fallback: RPC not deployed yet. Use insert-then-update and rely on
        // the unique index (from the same migration) to reject double-claims.
        // This path is race-safe IFF the index exists; log loudly if not.
        logger.warn("claim_season_zero_faucet RPC unavailable, using insert-first fallback", {
          error: rpcErr?.message,
          hint: "Apply migration 023_one_time_faucet.sql in Supabase SQL Editor",
        })

        const { error: insertErr } = await db.from("balance_transactions").insert({
          user_id: userId,
          type: "faucet",
          amount: FAUCET_AMOUNT,
          description,
        })

        if (insertErr) {
          // 23505 is Postgres unique_violation — the partial index caught a
          // duplicate claim, which is exactly the protection we want.
          if (insertErr.code === "23505") {
            return NextResponse.json(
              { error: "Faucet already claimed. Season Zero grants $100 once per account.", code: "ALREADY_CLAIMED" },
              { status: 409 },
            )
          }
          logger.error("Faucet transaction insert failed", { error: insertErr.message })
          return NextResponse.json({ error: "Faucet claim failed" }, { status: 500 })
        }

        const { data: user } = await db.from("users").select("balance").eq("id", userId).single()
        if (!user) return NextResponse.json({ error: "User not found" }, { status: 404 })
        newBalance = Number(user.balance || 0) + FAUCET_AMOUNT
        await db.from("users").update({ balance: newBalance }).eq("id", userId)
      }

      // Mint MockUSDC on-chain — await so it completes before function terminates.
      // Failure is logged but doesn't reverse the DB claim; DB is source of truth.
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
