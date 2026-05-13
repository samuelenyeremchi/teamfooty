// /api/tf/tickets — Forge ticket inventory + purchase.
//
// GET  ?userId=xxx                    → current inventory
// POST { userId, tier, quantity }     → buy `quantity` tickets of `tier`
//                                       with $TF (debits balance,
//                                       increments forge_tickets row)
//
// Both auth-gated with ownership verification matching /api/balance,
// /api/tf, and /api/tf/streak. Purchase rate-limit uses the
// generic mutation preset (60/min) — well above any realistic shop
// rhythm.

import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { getTicketInventory, purchaseTickets } from "@/lib/tickets"
import { errorResponse } from "@/lib/api-errors"
import type { TicketTier } from "@/lib/tf-display"

async function verifyOwnership(req: NextRequest, userId: string) {
  const auth = await verifyAuth(req)
  if (!auth.authenticated) {
    return { ok: false as const, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) }
  }
  const db = getServiceClient()
  if (!db) {
    return { ok: false as const, response: NextResponse.json({ error: "DB not configured" }, { status: 500 }) }
  }
  if (auth.privyId && auth.privyId !== "unverified") {
    const { data: authUser } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
    if (!authUser || authUser.id !== userId) {
      return { ok: false as const, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) }
    }
  }
  return { ok: true as const }
}

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("userId")
  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })

  const check = await verifyOwnership(req, userId)
  if (!check.ok) return check.response

  try {
    const inventory = await getTicketInventory(userId)
    return NextResponse.json({ inventory })
  } catch (err) {
    return errorResponse(err, "Ticket inventory read failed", { userId })
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const userId: string | undefined = body && typeof body.userId === "string" ? body.userId : undefined
  const tier: TicketTier | undefined = body && typeof body.tier === "string" ? body.tier as TicketTier : undefined
  const quantity: number | undefined = body && typeof body.quantity === "number" ? body.quantity : undefined

  if (!userId) return NextResponse.json({ error: "userId required" }, { status: 400 })
  if (!tier || !["wood", "bronze", "silver"].includes(tier)) {
    return NextResponse.json({ error: "Invalid tier" }, { status: 400 })
  }
  if (!quantity || quantity <= 0) {
    return NextResponse.json({ error: "Quantity must be positive" }, { status: 400 })
  }

  const rl = await enforceRateLimit(req, "mutation", userId)
  if (rl) return rl

  const check = await verifyOwnership(req, userId)
  if (!check.ok) return check.response

  try {
    const result = await purchaseTickets(userId, tier, quantity)
    if (!result.success) {
      const status = result.insufficient ? 402 : 500
      return NextResponse.json(result, { status })
    }
    return NextResponse.json(result)
  } catch (err) {
    return errorResponse(err, "Ticket purchase failed", { userId, tier, quantity })
  }
}
