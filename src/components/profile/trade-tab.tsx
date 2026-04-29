"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { useAppStore } from "@/lib/store"
import { useAuthFetch } from "@/lib/auth-fetch"
import { cn } from "@/lib/utils"
import { getPlayerById } from "@/data/players"
import { RANK_COLORS } from "@/types"

// Trade tab on the Profile page.
//
// This is the inventory-management surface that filled the gap when
// the composite card modal collapsed to inspect-only (PR1). Listings,
// incoming offers, my outgoing offers, and barters all live here as
// summary cards — counts + a few preview entries — with a single
// deep-link out to the relevant marketplace tab where the actual
// action UI lives. No duplicated transactional UI; the trade tab is a
// "what needs my attention?" surface.
//
// Listings come from the local store (already in memory). Offer
// counts hit the existing marketplace POST actions
// (get-my-incoming-offers, get-my-outgoing-offers). Barters skip a
// count for v0 — there's no `get-my-barters` action yet and the
// barter tab is a small surface anyway.

interface IncomingOffer {
  id: string
  type: "open_offer"
  playerId: string
  buyerId: string
  buyerName: string
  pricePerCard: number
  quantity: number
  filled: number
  remaining: number
  expiresAt: string | null
  createdAt: string
}

interface OutgoingOffer {
  id: string
  type: "open_offer"
  playerId: string
  pricePerCard: number
  quantity: number
  filled: number
  remaining: number
  expiresAt: string | null
  createdAt: string
}

export function TradeTab() {
  const { cards, userId } = useAppStore()
  const authFetch = useAuthFetch()
  const [incoming, setIncoming] = useState<IncomingOffer[] | null>(null)
  const [outgoing, setOutgoing] = useState<OutgoingOffer[] | null>(null)
  const [loading, setLoading] = useState(true)

  // Listings count comes off the store — already hydrated when the
  // profile page loads.
  const myListings = useMemo(
    () => cards.filter((c) => c.isListed),
    [cards],
  )

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    ;(async () => {
      const [incRes, outRes] = await Promise.all([
        authFetch("/api/marketplace", {
          method: "POST",
          body: JSON.stringify({ action: "get-my-incoming-offers", userId }),
        }).then((r) => r.json()).catch(() => ({ offers: [] })),
        authFetch("/api/marketplace", {
          method: "POST",
          body: JSON.stringify({ action: "get-my-outgoing-offers", userId }),
        }).then((r) => r.json()).catch(() => ({ offers: [] })),
      ])
      if (cancelled) return
      setIncoming(incRes?.offers ?? [])
      setOutgoing(outRes?.offers ?? [])
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [authFetch, userId])

  return (
    <div className="space-y-3">
      <Section
        title="My Listings"
        count={myListings.length}
        href="/marketplace?tab=my-cards"
        cta="Manage"
        loading={false}
        empty="You haven't listed any cards yet."
      >
        {myListings.slice(0, 3).map((c) => (
          <Row
            key={c.id}
            playerId={c.playerId}
            primary={c.player.shortName}
            secondary={`${c.player.position} · ${c.player.nationality}`}
            value={c.listPrice != null ? `$${Number(c.listPrice).toFixed(2)}` : "—"}
          />
        ))}
      </Section>

      <Section
        title="Incoming Offers"
        count={incoming?.length ?? null}
        href="/marketplace?tab=open-offers"
        cta="Review"
        loading={loading}
        empty="No buyers have offered on your players yet."
      >
        {(incoming ?? []).slice(0, 3).map((o) => {
          const player = getPlayerById(o.playerId)
          if (!player) return null
          return (
            <Row
              key={o.id}
              playerId={o.playerId}
              primary={player.shortName}
              secondary={`from ${o.buyerName}`}
              value={`$${o.pricePerCard.toFixed(2)} × ${o.remaining}`}
            />
          )
        })}
      </Section>

      <Section
        title="My Offers"
        count={outgoing?.length ?? null}
        href="/marketplace?tab=open-offers"
        cta="Manage"
        loading={loading}
        empty="You haven't placed any offers yet."
      >
        {(outgoing ?? []).slice(0, 3).map((o) => {
          const player = getPlayerById(o.playerId)
          if (!player) return null
          return (
            <Row
              key={o.id}
              playerId={o.playerId}
              primary={player.shortName}
              secondary={`${o.filled}/${o.quantity} filled`}
              value={`$${o.pricePerCard.toFixed(2)}`}
            />
          )
        })}
      </Section>

      <Section
        title="Barters"
        count={null}
        href="/marketplace?tab=barter"
        cta="Browse"
        loading={false}
        empty=""
      >
        <p className="text-muted text-sm py-1">
          Open barter proposals + your outgoing barters live on the marketplace barter tab.
        </p>
      </Section>
    </div>
  )
}

// One section card. Header shows a count chip when known; deep-link
// CTA on the right. Children render below the header as the section's
// preview rows (or empty-state copy).
function Section({
  title, count, href, cta, loading, empty, children,
}: {
  title: string
  count: number | null
  href: string
  cta: string
  loading: boolean
  empty: string
  children: React.ReactNode
}) {
  const isEmpty = !loading && Array.isArray(children) && (children as React.ReactNode[]).filter(Boolean).length === 0

  return (
    <div className="bg-card border border-card-border rounded-md p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-baseline gap-2">
          <h3 className="text-foreground font-semibold text-sm">{title}</h3>
          {count != null && count > 0 && (
            <span className="mono tab text-[11px] text-primary font-bold">
              {count}
            </span>
          )}
          {loading && (
            <span className="mono text-[10px] text-muted/70">Loading…</span>
          )}
        </div>
        <Link
          href={href}
          className="flex items-center gap-1 text-xs text-foreground/85 hover:text-primary transition-colors"
        >
          {cta}
          <ArrowRight className="w-3 h-3" strokeWidth={2.4} />
        </Link>
      </div>
      <div className="space-y-1">
        {loading ? (
          <p className="text-muted text-xs py-1">…</p>
        ) : isEmpty && empty ? (
          <p className="text-muted text-xs py-1">{empty}</p>
        ) : (
          children
        )}
      </div>
    </div>
  )
}

// One preview row inside a Section. Player name + secondary line +
// value column on the right.
function Row({
  playerId, primary, secondary, value,
}: {
  playerId: string
  primary: string
  secondary: string
  value: string
}) {
  const player = getPlayerById(playerId)
  const rank = player ? RANK_COLORS[player.rank] : null
  return (
    <div className="flex items-center justify-between gap-3 px-2 py-1.5 rounded-sm bg-background/40">
      <div className="min-w-0">
        <p className={cn("text-sm font-semibold truncate", rank?.text ?? "text-foreground")}>
          {primary}
        </p>
        <p className="text-muted text-[10px] truncate">{secondary}</p>
      </div>
      <span className="mono tab text-xs text-foreground/85 font-semibold shrink-0">
        {value}
      </span>
    </div>
  )
}
