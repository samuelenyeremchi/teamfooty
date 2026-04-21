import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"

// POST /api/leagues/join  { inviteCode: string }
//
// Resolves the invite code → league, then upserts a membership row for
// the authenticated caller. Enforces max_members at insert time via a
// count guard (race-safe enough for Day 8; S26/27 moves this into an
// atomic RPC if contention matters).
export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json().catch(() => null)
    const inviteCode = typeof body?.inviteCode === "string" ? body.inviteCode.trim().toLowerCase() : ""
    if (!inviteCode) return NextResponse.json({ error: "inviteCode required" }, { status: 400 })

    let userId: string | null = null
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: row } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      userId = row?.id ?? null
    }
    if (!userId) return NextResponse.json({ error: "Unknown user" }, { status: 403 })

    // Resolve invite. Two sources: leagues.invite_code (the league's
    // canonical code) or league_invites.code (single-use tokens). Try
    // canonical first because it's more common.
    const { data: league } = await db
      .from("leagues")
      .select("id, name, mode, max_members, invite_code")
      .eq("invite_code", inviteCode)
      .maybeSingle()

    let resolvedLeague = league
    let usedInviteId: string | null = null
    if (!resolvedLeague) {
      const { data: invite } = await db
        .from("league_invites")
        .select("id, league_id, used_at, expires_at")
        .eq("code", inviteCode)
        .maybeSingle()
      if (!invite) return NextResponse.json({ error: "Invalid invite code" }, { status: 404 })
      if (invite.used_at) return NextResponse.json({ error: "Invite already used" }, { status: 409 })
      if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
        return NextResponse.json({ error: "Invite expired" }, { status: 410 })
      }
      const { data: lg } = await db
        .from("leagues")
        .select("id, name, mode, max_members, invite_code")
        .eq("id", invite.league_id)
        .single()
      resolvedLeague = lg ?? null
      usedInviteId = invite.id
    }

    if (!resolvedLeague) return NextResponse.json({ error: "League not found" }, { status: 404 })

    // Capacity check. Non-atomic but enforced again by unique PK below;
    // worst case a handful of extra members slip in during a burst.
    const { count } = await db
      .from("league_members")
      .select("*", { count: "exact", head: true })
      .eq("league_id", resolvedLeague.id)
    if ((count ?? 0) >= resolvedLeague.max_members) {
      return NextResponse.json({ error: "League is full" }, { status: 409 })
    }

    const { error: memErr } = await db
      .from("league_members")
      .insert({ league_id: resolvedLeague.id, user_id: userId, role: "member" })

    if (memErr) {
      // 23505 = already a member. Treat as idempotent success so the UI
      // doesn't need a separate "already joined" path.
      if (memErr.code === "23505") {
        return NextResponse.json({ success: true, alreadyMember: true, leagueId: resolvedLeague.id })
      }
      return supabaseErrorResponse(memErr, "League join failed", { leagueId: resolvedLeague.id, userId })
    }

    // Burn the single-use invite (if that's what got us here).
    if (usedInviteId) {
      await db
        .from("league_invites")
        .update({ used_at: new Date().toISOString(), used_by: userId })
        .eq("id", usedInviteId)
    }

    return NextResponse.json({
      success: true,
      leagueId: resolvedLeague.id,
      name: resolvedLeague.name,
      mode: resolvedLeague.mode,
    })
  } catch (err) {
    return errorResponse(err, "League join error")
  }
}
