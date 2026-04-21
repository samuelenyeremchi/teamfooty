import { NextRequest, NextResponse } from "next/server"
import { getServiceClient } from "@/lib/supabase-server"
import { verifyAuth } from "@/lib/api-auth"
import { enforceRateLimit } from "@/lib/rate-limit"
import { errorResponse, supabaseErrorResponse } from "@/lib/api-errors"

// POST /api/leagues — create a private league
//
// Day 8 primitive. UX lands post-sprint — right now this just flips the
// data into existence so the schema + API contract can stabilize. Returns
// 201 with { league, inviteCode } on success so a client can paste the
// share link straight out of the response.
//
// Mode is locked at creation:
//   * casual — barter only; league_trades.type='cash' rejected elsewhere
//   * open   — cash trades allowed (via MockUSDC on Base Sepolia)
export async function POST(req: NextRequest) {
  const rl = await enforceRateLimit(req, "mutation")
  if (rl) return rl

  const db = getServiceClient()
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const auth = await verifyAuth(req)
  if (!auth.authenticated) return NextResponse.json({ error: auth.error || "Unauthorized" }, { status: 401 })

  try {
    const body = await req.json().catch(() => null)
    const name = typeof body?.name === "string" ? body.name.trim() : ""
    const mode = body?.mode === "open" ? "open" : "casual"
    const maxMembers = Number.isFinite(body?.maxMembers) ? Math.trunc(body.maxMembers) : 20
    const isPublic = body?.isPublic === true

    if (!name || name.length < 3 || name.length > 60) {
      return NextResponse.json({ error: "name must be 3-60 chars" }, { status: 400 })
    }
    if (maxMembers < 2 || maxMembers > 500) {
      return NextResponse.json({ error: "maxMembers must be 2-500" }, { status: 400 })
    }

    // Resolve caller's users.id from Privy ID.
    let creatorId: string | null = null
    if (auth.privyId && auth.privyId !== "unverified") {
      const { data: row } = await db.from("users").select("id").eq("privy_id", auth.privyId).single()
      creatorId = row?.id ?? null
    }
    if (!creatorId) return NextResponse.json({ error: "Unknown creator" }, { status: 403 })

    // Slug is a URL-safe variant of the name; uniqueness enforced at DB
    // level, so on collision we append a short suffix.
    const baseSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
    const slug = `${baseSlug || "league"}-${Math.random().toString(36).slice(2, 6)}`

    const { data: league, error: insErr } = await db
      .from("leagues")
      .insert({
        name,
        slug,
        created_by: creatorId,
        mode,
        max_members: maxMembers,
        is_public: isPublic,
      })
      .select("id, name, slug, mode, invite_code, max_members, is_public, created_at")
      .single()

    if (insErr || !league) {
      return supabaseErrorResponse(insErr ?? { message: "League insert returned null" }, "League create failed", { creatorId })
    }

    // Owner membership row. Best-effort; if it fails, surface the error
    // but leave the league in place — the owner can self-join via invite.
    const { error: memErr } = await db
      .from("league_members")
      .insert({ league_id: league.id, user_id: creatorId, role: "owner" })
    if (memErr) {
      return supabaseErrorResponse(memErr, "Owner-member insert failed", { leagueId: league.id, creatorId })
    }

    return NextResponse.json(
      {
        league: {
          id: league.id,
          name: league.name,
          slug: league.slug,
          mode: league.mode,
          maxMembers: league.max_members,
          isPublic: league.is_public,
          inviteCode: league.invite_code,
          createdAt: league.created_at,
        },
      },
      { status: 201 },
    )
  } catch (err) {
    return errorResponse(err, "League create error")
  }
}
