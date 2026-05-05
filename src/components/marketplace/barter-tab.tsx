"use client"

// Barter tab — three sub-views in one tab:
//
//   - On My Cards (default): live barters wanting players the user
//     owns (the actionable subset)
//   - My Barters: outgoing barters the user has posted
//   - All Barters: search a target player + post a barter, plus
//     directory of every active barter grouped per wanted player
//
// Owns its own sub-tab state. Data + refresh callbacks + downstream
// modal openers come from the parent so the marketplace shell stays
// the single owner of cross-tab state. The BarterNegotiate modal
// renders inline within this component too — it's only triggered
// from inside the barter flows.

import { useState } from "react"
import { Handshake } from "lucide-react"
import { useAuthFetch } from "@/lib/auth-fetch"
import { ALL_PLAYERS, getPlayerById } from "@/data/players"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { BarterSheet } from "@/components/ui/barter-sheet"
import { cn } from "@/lib/utils"
import type { PlayerCard } from "@/types"
import type { BarterOffer } from "./barter-carousel"

type SubTab = "on-mine" | "all" | "mine"

interface BarterTabProps {
  barterOffers: BarterOffer[]
  barterLoadError: string | null
  cards: PlayerCard[]
  userId: string | null
  loadBarterOffers: (wantedPlayerId?: string) => void
  setBarterDetailPlayer: (playerId: string) => void
  setConfirmAction: (a: { title: string; message: string; action: () => void } | null) => void
  // Negotiate-modal opener lifted to the parent so the marketplace-
  // level barterDetailPlayer modal (which also dispatches into
  // negotiate) and this tab share one render of <BarterNegotiate/>.
  setNegotiateOffer: (bo: BarterOffer | null) => void
  // Search state lives in the parent because a deep-link from the
  // URL can pre-fill it before this tab even mounts.
  offerSearch: string
  setOfferSearch: (s: string) => void
  offerPlayer: string | null
  setOfferPlayer: (p: string | null) => void
  offerStatus: string | null
  setOfferStatus: (s: string | null) => void
}

export function BarterTab({
  barterOffers, barterLoadError, cards, userId,
  loadBarterOffers, setBarterDetailPlayer, setConfirmAction, setNegotiateOffer,
  offerSearch, setOfferSearch, offerPlayer, setOfferPlayer, offerStatus, setOfferStatus,
}: BarterTabProps) {
  const authFetch = useAuthFetch()
  const [subTab, setSubTab] = useState<SubTab>("on-mine")

  return (
    <div>
      {/* Sub-tabs — default "On My Cards" (actionable incoming
          barters for players the user owns) so barters land in a
          high-signal list on first view, mirroring the Offers tab's
          default. "All Barters" is the full browse experience;
          "My Barters" is outgoing. */}
      <div className="flex gap-1 bg-background rounded-lg p-1 mb-4">
        <button onClick={() => setSubTab("on-mine")} className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", subTab === "on-mine" ? "bg-card text-foreground" : "text-muted")}>On My Cards</button>
        <button onClick={() => setSubTab("all")} className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", subTab === "all" ? "bg-card text-foreground" : "text-muted")}>All Barters</button>
        <button onClick={() => setSubTab("mine")} className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", subTab === "mine" ? "bg-card text-foreground" : "text-muted")}>My Barters</button>
      </div>

      {subTab === "on-mine" ? (() => {
        // Filter: other people's barters that want a player the
        // current user owns — the subset we can actually fulfil.
        const ownedPlayerIds = new Set(cards.map((c) => c.playerId))
        const incoming = barterOffers.filter(
          (b) =>
            b.proposer_id !== userId &&
            ownedPlayerIds.has(b.wanted_player_id) &&
            b.status === "open",
        )
        return (
          <div className="bg-card border border-card-border rounded-lg p-5">
            <h3 className="text-foreground font-bold mb-3">Barters wanting your players</h3>
            {incoming.length === 0 ? (
              <div className="text-center py-6">
                <p className="text-muted text-sm mb-2">No one is currently offering a barter for any card you own.</p>
                <Button variant="outline" size="sm" onClick={() => setSubTab("all")}>Browse all barters</Button>
              </div>
            ) : (
              <div className="space-y-2">
                {incoming.map((bo) => {
                  const player = getPlayerById(bo.wanted_player_id)
                  return (
                    <div key={bo.id} className="bg-background rounded-xl px-4 py-3 border border-primary/20">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-foreground text-sm font-bold">Wants: {player?.shortName || bo.wanted_player_id}</p>
                          <p className="text-muted text-xs">
                            Offering {bo.offeredCount ?? bo.offered_card_ids.length} card{(bo.offeredCount ?? bo.offered_card_ids.length) === 1 ? "" : "s"}
                            {bo.proposerName ? ` · ${bo.proposerName}` : ""}
                          </p>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => setNegotiateOffer(bo)}>
                          Respond
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })() : subTab === "mine" ? (
        <div className="bg-card border border-card-border rounded-lg p-5">
          <h3 className="text-foreground font-bold mb-3">Your Active Barter Offers</h3>
          {barterOffers.filter((b) => b.proposer_id === userId).length === 0 ? (
            <div className="text-center py-6">
              <p className="text-muted text-sm mb-2">You haven&apos;t created any barter offers yet.</p>
              <Button variant="outline" size="sm" onClick={() => setSubTab("all")}>Browse Barters</Button>
            </div>
          ) : (
            <div className="space-y-2">
              {barterOffers.filter((b) => b.proposer_id === userId).map((bo) => {
                const player = getPlayerById(bo.wanted_player_id)
                return (
                  <div key={bo.id} className="bg-background rounded-xl px-4 py-3 border border-primary/20">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-foreground text-sm font-bold">Want: {player?.shortName || bo.wanted_player_id}</p>
                        <p className="text-muted text-xs">Offering {bo.offeredCount} cards</p>
                        {bo.counter_status === "pending" && <span className="text-amber-400 text-[10px]">Counter-offer received!</span>}
                      </div>
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={() => setNegotiateOffer(bo)}>
                          {bo.counter_status === "pending" ? "View Counter" : "View"}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => {
                          setConfirmAction({ title: "Cancel Barter", message: "Cancel this barter offer? This cannot be undone.", action: async () => {
                            await authFetch("/api/barter", { method: "POST", body: JSON.stringify({ action: "cancel-open-barter", userId, offerId: bo.id }) })
                            loadBarterOffers()
                          }})
                        }}>Cancel</Button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="bg-card border border-card-border rounded-lg p-5 mb-6">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-bold text-foreground">Barter Trading</h3>
              <span className="text-primary text-xs font-bold bg-primary/10 px-2 py-1 rounded-lg">0% Fee</span>
            </div>
            <p className="text-muted text-sm mb-4">Search for a player you want. Specify what cards you&apos;ll trade. Anyone with that card can accept.</p>

            {/* Search for wanted player */}
            <div className="mb-4">
              <label htmlFor="barter-want-search" className="text-muted text-xs block mb-1">I want this player:</label>
              <input id="barter-want-search" type="text" placeholder="Search player name..." value={offerSearch}
                onChange={(e) => { setOfferSearch(e.target.value); setOfferPlayer(null) }}
                className="w-full bg-background border border-card-border rounded-md px-4 py-2.5 text-foreground text-sm placeholder:text-muted focus:outline-none focus:border-primary" />
              {offerSearch.length >= 2 && !offerPlayer && (
                <div className="mt-2 bg-background border border-card-border rounded-md max-h-48 overflow-y-auto">
                  {ALL_PLAYERS.filter((p) => p.name.toLowerCase().includes(offerSearch.toLowerCase()) || p.shortName.toLowerCase().includes(offerSearch.toLowerCase())).slice(0, 8).map((p) => (
                    <button key={p.id} onClick={() => { setOfferPlayer(p.id); setOfferSearch(p.shortName); loadBarterOffers(p.id) }}
                      className="w-full text-left px-4 py-2 hover:bg-foreground/5 flex items-center gap-3 text-sm">
                      <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded text-foreground", p.position === "GK" ? "bg-yellow-500" : p.position === "DEF" ? "bg-blue-500" : p.position === "MID" ? "bg-green-500" : "bg-red-500")}>{p.position}</span>
                      <span className="text-foreground">{p.shortName}</span>
                      <span className="text-muted text-xs">{p.nationality}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Builder lives in a bottom-sheet. Opening the sheet is
                triggered by setting offerPlayer (via the search-result
                tap above). Sheet slides up edge-to-edge to 70vh; tap
                backdrop / X / Esc to close. */}
            <BarterSheet
              open={Boolean(offerPlayer && ALL_PLAYERS.find((p) => p.id === offerPlayer))}
              targetPlayer={ALL_PLAYERS.find((p) => p.id === offerPlayer) ?? null}
              userCards={cards}
              submitLabel="Post barter"
              onClose={() => { setOfferPlayer(null); setOfferSearch("") }}
              onSubmit={async (ids) => {
                if (!userId) return
                setOfferStatus("Creating barter offer...")
                try {
                  const res = await authFetch("/api/barter", {
                    method: "POST",
                    body: JSON.stringify({ action: "create-open-barter", userId, wantedPlayerId: offerPlayer, offeredCardIds: ids }),
                  })
                  const data = await res.json()
                  if (data.success) {
                    setOfferStatus("Barter offer posted! Anyone with this card can accept.")
                    setOfferSearch("")
                    setOfferPlayer(null)
                    loadBarterOffers()
                  } else {
                    setOfferStatus(data.error || "Failed")
                  }
                } catch { setOfferStatus("Failed to create barter offer") }
                setTimeout(() => setOfferStatus(null), 4000)
              }}
            />
            {offerStatus && <p className="text-primary text-sm mt-2 text-center">{offerStatus}</p>}
          </div>

          {/* Barter offers — grouped by player */}
          <div className="bg-card border border-card-border rounded-lg p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-foreground font-bold">Barter Offers</h3>
              <Button size="sm" variant="outline" onClick={() => loadBarterOffers(offerPlayer || undefined)}>Refresh</Button>
            </div>
            {barterLoadError && (
              <p className="text-state-danger text-sm mb-3">{barterLoadError}</p>
            )}
            {barterOffers.length === 0 && !barterLoadError ? (
              <EmptyState
                icon={<Handshake />}
                title="No barter offers yet"
                description="Trade cards directly with other players — no fees, no money, just swap."
                size="sm"
              />
            ) : (() => {
              // Group offers by wanted player
              const grouped = new Map<string, BarterOffer[]>()
              for (const bo of barterOffers) {
                const key = bo.wanted_player_id
                if (!grouped.has(key)) grouped.set(key, [])
                grouped.get(key)!.push(bo)
              }
              return (
                <div className="space-y-2">
                  {[...grouped.entries()].map(([playerId, offers]) => {
                    const player = getPlayerById(playerId)
                    return (
                      <button
                        key={playerId}
                        onClick={() => setBarterDetailPlayer(playerId)}
                        className="w-full bg-background rounded-xl px-4 py-3 flex items-center justify-between hover:bg-foreground/5 transition-colors text-left"
                      >
                        <div className="flex items-center gap-3">
                          {player && <PlayerCardComponent player={player} size="sm" />}
                          <div>
                            <p className="text-foreground text-sm font-bold">{player?.shortName || playerId}</p>
                            <p className="text-muted text-xs">{offers.length} offer{offers.length > 1 ? "s" : ""}</p>
                          </div>
                        </div>
                        <span className="text-muted text-xs">View &rarr;</span>
                      </button>
                    )
                  })}
                </div>
              )
            })()}
          </div>
        </>
      )}

    </div>
  )
}
