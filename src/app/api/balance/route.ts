import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"

// GET /api/balance?userId=xxx — read own balance (auth required).
//
// ⚠ TRANSITIONAL. `users.balance` is a Postgres NUMERIC left over from
// the play-money era. Under USDG settlement the authoritative balance is
// the user's on-chain USDG balance, and this should become a chain read
// once the escrow contract lands. Kept for now so the marketplace keeps
// working during the migration.
//
// `faucetClaimed` is retained in the response shape (always true) so
// older clients don't render a faucet button for a retired endpoint.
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
  return NextResponse.json({
    balance: Number(data?.balance || 0),
    faucetClaimed: true,
  })
}

// POST /api/balance — retired.
//
// This endpoint existed for one thing: the one-time $100 onboarding
// faucet that seeded a user's play-money `users.balance` and minted
// matching MockUSDC on-chain.
//
// Both halves are gone. Settlement is real USDG, which we cannot mint
// (Paxos issues it, we hold no privileged role), and the S26/27 rebuild
// is all-paid — no free credit at any point in the funnel. See
// docs/REBUILD_S2627.md, "Audience + pricing posture".
//
// Returns 410 rather than 404 so any stale client still calling it gets
// a signal that the capability was deliberately removed, not misrouted.
// The route file stays because GET (balance read) is still live.
export async function POST() {
  return NextResponse.json(
    {
      error: "The onboarding faucet has been retired. All packs are purchased with USDG.",
      code: "FAUCET_RETIRED",
    },
    { status: 410 },
  )
}
