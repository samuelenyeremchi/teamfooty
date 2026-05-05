"use client"

// Open Offers tab — three sub-views in one tab:
//
//   - On My Cards (default): incoming offers — card-specific +
//     open offers for players the user owns
//   - My Offers: outgoing offers (card-specific + open) with
//     edit / cancel entry points
//   - Browse: search for any player + create a new open offer,
//     plus the directory of all live open offers grouped per player
//
// Owns its own sub-tab state. Data + refresh callbacks + the
// downstream modal openers (selected listing, offer detail player,
// confirm action) come from the parent so the marketplace shell
// stays the single owner of cross-tab state.

import { useState } from "react"
import { Inbox, SendHorizontal } from "lucide-react"
import { useAuthFetch } from "@/lib/auth-fetch"
import { getPlayerById, ALL_PLAYERS } from "@/data/players"
import { PlayerCardComponent } from "@/components/ui/player-card"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { cn, formatRelativeExpiry } from "@/lib/utils"
import { RANK_LABELS, type PlayerCard } from "@/types"
import {
  cancelOffer,
  cancelOpenOffer,
  createOpenOffer,
  type ListingData,
  type OpenOffer,
  type IncomingCardOffer,
  type IncomingOpenOffer,
  type OutgoingCardOffer,
  type OutgoingOpenOffer,
} from "@/lib/marketplace"

type SubTab = "on-mine" | "mine" | "browse"

interface OpenOffersTabProps {
  // Inbound (incoming offer feeds)
  myIncomingCardOffers: IncomingCardOffer[]
  myIncomingOpenOffers: IncomingOpenOffer[]
  // Outbound (offers the user has placed)
  myOutgoingCardOffers: OutgoingCardOffer[]
  myOutgoingOpenOffers: OutgoingOpenOffer[]
  // Browse directory (every active open offer)
  openOffers: OpenOffer[]
  // User context
  cards: PlayerCard[]
  userId: string | null
  // Refresh callbacks — called after writes so the parent's state
  // matches the server
  loadMyIncomingOffers: () => void
  loadMyOutgoingOffers: () => void
  loadOpenOffers: (playerId?: string) => void
  // Modal openers managed by the parent
  setSelectedListing: (l: ListingData) => void
  setOfferDetailPlayer: (playerId: string) => void
  setConfirmAction: (a: { title: string; message: string; action: () => void } | null) => void
  // Browse pre-fill (deep-link from URL: ?player=X)
  initialOfferSearch: string
  initialOfferPlayer: string | null
}

export function OpenOffersTab({
  myIncomingCardOffers, myIncomingOpenOffers,
  myOutgoingCardOffers, myOutgoingOpenOffers,
  openOffers,
  cards, userId,
  loadMyIncomingOffers, loadMyOutgoingOffers, loadOpenOffers,
  setSelectedListing, setOfferDetailPlayer, setConfirmAction,
  initialOfferSearch, initialOfferPlayer,
}: OpenOffersTabProps) {
  const authFetch = useAuthFetch()
  const [subTab, setSubTab] = useState<SubTab>("on-mine")
  const [offerSearch, setOfferSearch] = useState(initialOfferSearch)
  const [offerPlayer, setOfferPlayer] = useState<string | null>(initialOfferPlayer)
  const [offerPrice, setOfferPrice] = useState("")
  const [offerQty, setOfferQty] = useState("1")
  const [offerStatus, setOfferStatus] = useState<string | null>(null)

  return (
    <div>
      {/* Sub-tabs — Browse first since most users come here to look
          around; "On My Cards" / "My Offers" are secondary actions
          once they've participated. */}
      <div className="flex gap-1 bg-background rounded-lg p-1 mb-4">
        <button
          onClick={() => setSubTab("browse")}
          className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", subTab === "browse" ? "bg-card text-foreground" : "text-muted")}
        >
          Browse
        </button>
        <button
          onClick={() => { setSubTab("on-mine"); loadMyIncomingOffers() }}
          className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", subTab === "on-mine" ? "bg-card text-foreground" : "text-muted")}
        >
          On My Cards
        </button>
        <button
          onClick={() => { setSubTab("mine"); loadMyOutgoingOffers() }}
          className={cn("flex-1 py-1.5 rounded-md text-xs font-semibold", subTab === "mine" ? "bg-card text-foreground" : "text-muted")}
        >
          My Offers
        </button>
      </div>

      {/* "On My Cards" — incoming offers (card-specific + open offers for players I own) */}
      {subTab === "on-mine" ? (
        <div className="bg-card border border-card-border rounded-lg p-5 space-y-4">
          {myIncomingCardOffers.length === 0 && myIncomingOpenOffers.length === 0 ? (
            <EmptyState
              icon={<Inbox />}
              title="No offers on your cards yet"
              description="When buyers bid on your cards — or on players you hold — they'll land here."
              size="sm"
            />
          ) : (
            <>
              {myIncomingCardOffers.length > 0 && (() => {
                // Group by card so sellers see per-card offer stacks
                const byCard = new Map<string, IncomingCardOffer[]>()
                for (const o of myIncomingCardOffers) {
                  const arr = byCard.get(o.cardId) || []
                  arr.push(o); byCard.set(o.cardId, arr)
                }
                return (
                  <div>
                    <h3 className="text-foreground font-bold mb-2 text-sm">Offers on your cards</h3>
                    <div className="space-y-2">
                      {[...byCard.entries()].map(([cardId, offersForCard]) => {
                        const top = offersForCard.reduce((m, o) => (o.amount > m.amount ? o : m), offersForCard[0])
                        const player = getPlayerById(top.playerId)
                        return (
                          <button
                            key={cardId}
                            onClick={() => {
                              const card = cards.find((c) => c.id === cardId)
                              if (card) setSelectedListing({
                                cardId, playerId: card.playerId, sellerId: userId!, sellerName: "You",
                                price: card.listPrice ?? 0, mintNumber: card.mintNumber,
                                offerCount: offersForCard.length, highestOffer: top.amount, listExpiresAt: null,
                                card,
                              } as ListingData)
                            }}
                            className="w-full bg-background rounded-xl px-4 py-3 flex items-center justify-between hover:bg-foreground/5 transition-colors text-left"
                          >
                            <div className="flex items-center gap-3">
                              {player && <PlayerCardComponent player={player} size="sm" />}
                              <div>
                                <p className="text-foreground text-sm font-bold">{player?.shortName || top.playerId}</p>
                                <p className="text-muted text-xs">
                                  {offersForCard.length} offer{offersForCard.length > 1 ? "s" : ""}
                                  {top.cardIsListed ? ` · listed $${top.cardListPrice?.toFixed(2)}` : " · not listed"}
                                </p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p className="text-primary font-bold text-sm">Top: ${top.amount.toFixed(2)}</p>
                              <p className="text-muted text-[11px]">{top.buyerName}</p>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })()}

              {myIncomingOpenOffers.length > 0 && (() => {
                const byPlayer = new Map<string, IncomingOpenOffer[]>()
                for (const o of myIncomingOpenOffers) {
                  const arr = byPlayer.get(o.playerId) || []
                  arr.push(o); byPlayer.set(o.playerId, arr)
                }
                return (
                  <div>
                    <h3 className="text-foreground font-bold mb-2 text-sm">Open offers for players you own</h3>
                    <div className="space-y-2">
                      {[...byPlayer.entries()].map(([playerId, offers]) => {
                        const player = getPlayerById(playerId)
                        const top = offers.reduce((m, o) => (o.pricePerCard > m.pricePerCard ? o : m), offers[0])
                        return (
                          <button key={playerId} onClick={() => setOfferDetailPlayer(playerId)}
                            className="w-full bg-background rounded-xl px-4 py-3 flex items-center justify-between hover:bg-foreground/5 transition-colors text-left">
                            <div className="flex items-center gap-3">
                              {player && <PlayerCardComponent player={player} size="sm" />}
                              <div>
                                <p className="text-foreground text-sm font-bold">{player?.shortName || playerId}</p>
                                <p className="text-muted text-xs">{offers.length} open offer{offers.length > 1 ? "s" : ""}</p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p className="text-primary font-bold text-sm">Top: ${top.pricePerCard.toFixed(2)}</p>
                              <p className="text-muted text-[11px]">
                                {top.expiresAt ? formatRelativeExpiry(top.expiresAt) : "per card"}
                              </p>
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })()}
            </>
          )}
        </div>
      ) : subTab === "mine" ? (
        <div className="bg-card border border-card-border rounded-lg p-5 space-y-4">
          {myOutgoingCardOffers.length === 0 && myOutgoingOpenOffers.length === 0 ? (
            <div className="text-center py-6">
              <p className="text-muted text-sm mb-2">You don&apos;t have any active offers.</p>
              <Button variant="outline" size="sm" onClick={() => setSubTab("browse")}>Browse & make one</Button>
            </div>
          ) : (
            <>
              {myOutgoingCardOffers.length > 0 && (
                <div>
                  <h3 className="text-foreground font-bold mb-2 text-sm">Your offers on specific cards</h3>
                  <div className="space-y-2">
                    {myOutgoingCardOffers.map((o) => {
                      const player = getPlayerById(o.playerId)
                      return (
                        <div key={o.id} className="bg-background rounded-xl px-4 py-3 flex items-center justify-between border border-primary/20">
                          <div>
                            <p className="text-foreground text-sm font-bold">{player?.shortName || o.playerId}</p>
                            <p className="text-muted text-xs">
                              Offered ${o.amount.toFixed(2)}
                              {o.cardIsListed ? ` · listed $${o.cardListPrice?.toFixed(2)}` : " · not listed"}
                            </p>
                          </div>
                          <div className="flex gap-2">
                            <Button size="sm" variant="outline" onClick={() => {
                              // Open the card modal so they can edit/cancel the offer inline
                              const playerRef = getPlayerById(o.playerId)
                              if (!playerRef) return
                              setSelectedListing({
                                cardId: o.cardId, playerId: o.playerId,
                                sellerId: o.sellerId || "",
                                sellerName: "Seller",
                                price: o.cardListPrice ?? 0,
                                mintNumber: 0,
                                offerCount: 0, highestOffer: null,
                                card: {
                                  id: o.cardId, playerId: o.playerId, player: playerRef, mintNumber: 0,
                                  ownerId: o.sellerId || "", isListed: o.cardIsListed,
                                  listPrice: o.cardListPrice ?? undefined, acquiredAt: new Date(),
                                },
                              } as ListingData)
                            }}>Edit</Button>
                            <Button size="sm" variant="outline" onClick={() => {
                              setConfirmAction({ title: "Cancel Offer", message: "Cancel this offer?", action: async () => {
                                if (!userId) return
                                await cancelOffer(authFetch, o.cardId, userId)
                                loadMyOutgoingOffers()
                              }})
                            }}>Cancel</Button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
              {myOutgoingOpenOffers.length > 0 && (
                <div>
                  <h3 className="text-foreground font-bold mb-2 text-sm">Your open offers</h3>
                  <div className="space-y-2">
                    {myOutgoingOpenOffers.map((oo) => {
                      const player = getPlayerById(oo.playerId)
                      return (
                        <div key={oo.id} className="bg-background rounded-xl px-4 py-3 flex items-center justify-between border border-primary/20">
                          <div>
                            <p className="text-foreground text-sm font-bold">{player?.shortName || oo.playerId}</p>
                            <p className="text-muted text-xs">
                              ${oo.pricePerCard.toFixed(2)} × {oo.remaining || oo.quantity}
                              {oo.expiresAt ? ` · ${formatRelativeExpiry(oo.expiresAt)}` : ""}
                            </p>
                          </div>
                          <div className="flex gap-2">
                            <Button size="sm" variant="outline" onClick={() => setOfferDetailPlayer(oo.playerId)}>Edit</Button>
                            <Button size="sm" variant="outline" onClick={() => {
                              setConfirmAction({ title: "Cancel Offer", message: "Cancel this offer? Your reserved balance will be refunded.", action: async () => {
                                if (!userId) return
                                await cancelOpenOffer(authFetch, oo.id, userId)
                                loadMyOutgoingOffers()
                                loadOpenOffers()
                              }})
                            }}>Cancel</Button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          <div className="bg-card border border-card-border rounded-lg p-5 mb-6">
            <h3 className="text-lg font-bold text-foreground mb-3">Make an Offer</h3>
            <p className="text-muted text-sm mb-4">Search for any player and make an offer. Anyone who owns that card can accept.</p>

            {/* Player search */}
            <div className="mb-4">
              <input
                type="text"
                placeholder="Search player name..."
                value={offerSearch}
                onChange={(e) => { setOfferSearch(e.target.value); setOfferPlayer(null) }}
                className="w-full bg-background border border-card-border rounded-md px-4 py-2.5 text-foreground text-sm placeholder:text-muted focus:outline-none focus:border-primary"
              />
              {offerSearch.length >= 2 && !offerPlayer && (
                <div className="mt-2 bg-background border border-card-border rounded-md max-h-48 overflow-y-auto">
                  {ALL_PLAYERS.filter((p) => p.name.toLowerCase().includes(offerSearch.toLowerCase()) || p.shortName.toLowerCase().includes(offerSearch.toLowerCase())).slice(0, 10).map((p) => (
                    <button
                      key={p.id}
                      onClick={() => { setOfferPlayer(p.id); setOfferSearch(p.shortName); loadOpenOffers(p.id) }}
                      className="w-full text-left px-4 py-2 hover:bg-foreground/5 flex items-center gap-3 text-sm"
                    >
                      <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded text-foreground", p.position === "GK" ? "bg-yellow-500" : p.position === "DEF" ? "bg-blue-500" : p.position === "MID" ? "bg-green-500" : "bg-red-500")}>{p.position}</span>
                      <span className="text-foreground">{p.shortName}</span>
                      <span className="text-muted text-xs">{p.nationality}</span>
                      <span className={cn("text-xs ml-auto", p.rank === "world-class" ? "text-yellow-400" : p.rank === "elite" ? "text-purple-400" : p.rank === "first-team" ? "text-blue-400" : "text-slate-400")}>{RANK_LABELS[p.rank]}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Selected player preview */}
            {offerPlayer && (() => {
              const selectedPlayer = ALL_PLAYERS.find((p) => p.id === offerPlayer)
              return selectedPlayer ? (
                <div className="flex items-center gap-4 mb-4 bg-background rounded-xl p-3">
                  <PlayerCardComponent player={selectedPlayer} size="sm" />
                  <div>
                    <p className="text-foreground font-bold">{selectedPlayer.name}</p>
                    <p className="text-muted text-sm">{selectedPlayer.position} / {selectedPlayer.nationality}</p>
                    <p className={cn("text-xs font-bold", selectedPlayer.rank === "world-class" ? "text-yellow-400" : selectedPlayer.rank === "elite" ? "text-purple-400" : selectedPlayer.rank === "first-team" ? "text-blue-400" : "text-slate-400")}>
                      {RANK_LABELS[selectedPlayer.rank]}
                    </p>
                  </div>
                </div>
              ) : null
            })()}

            {/* Offer form */}
            {offerPlayer && (
              <div className="flex gap-3 items-end">
                <div className="flex-1">
                  <label htmlFor="open-offer-price" className="text-muted text-xs block mb-1">Price per card ($)</label>
                  <input id="open-offer-price" type="number" step="0.01" min="0.01" value={offerPrice} onChange={(e) => setOfferPrice(e.target.value)} placeholder="5.00"
                    className="w-full bg-background border border-card-border rounded-md px-4 py-2.5 text-foreground text-sm focus:outline-none focus:border-primary" />
                </div>
                <div className="w-20">
                  <label htmlFor="open-offer-qty" className="text-muted text-xs block mb-1">Qty</label>
                  <input id="open-offer-qty" type="number" min="1" max="5" value={offerQty} onChange={(e) => setOfferQty(e.target.value)}
                    className="w-full bg-background border border-card-border rounded-md px-4 py-2.5 text-foreground text-sm focus:outline-none focus:border-primary" />
                </div>
                <Button size="sm" onClick={async () => {
                  if (!userId || !offerPrice) return
                  setOfferStatus("Placing order...")
                  const result = await createOpenOffer(authFetch, offerPlayer, parseFloat(offerPrice), parseInt(offerQty) || 1, userId)
                  setOfferStatus(result.success ? "Offer placed!" : (result.error || "Failed"))
                  if (result.success) { setOfferPrice(""); setOfferQty("1"); setOfferPlayer(null); setOfferSearch(""); loadOpenOffers() }
                  setTimeout(() => setOfferStatus(null), 3000)
                }}>
                  Make Offer
                </Button>
              </div>
            )}
            {offerPlayer && offerPrice && (
              <p className="text-muted text-xs mt-2">Total: ${(parseFloat(offerPrice || "0") * parseInt(offerQty || "1")).toFixed(2)} (reserved from balance)</p>
            )}
            {offerStatus && <p className="text-primary text-sm mt-2">{offerStatus}</p>}
          </div>
          {/* Active offers — grouped by player */}
          <div className="bg-card border border-card-border rounded-lg p-5">
            <h3 className="text-lg font-bold text-foreground mb-4">All open offers</h3>
            {openOffers.length === 0 ? (
              <EmptyState
                icon={<SendHorizontal />}
                title="No open offers yet"
                description="Search for a player and place the first bid. Offers sit until a holder accepts or they expire."
                size="sm"
              />
            ) : (() => {
              // Group by player
              const grouped = new Map<string, OpenOffer[]>()
              for (const oo of openOffers) {
                const key = oo.player_id
                if (!grouped.has(key)) grouped.set(key, [])
                grouped.get(key)!.push(oo)
              }
              return (
                <div className="space-y-2">
                  {[...grouped.entries()].map(([playerId, offers]) => {
                    const player = getPlayerById(playerId)
                    const topOffer = offers.reduce((max, o) => Number(o.price_per_card) > Number(max.price_per_card) ? o : max, offers[0])
                    return (
                      <button key={playerId} onClick={() => setOfferDetailPlayer(playerId)}
                        className="w-full bg-background rounded-xl px-4 py-3 flex items-center justify-between hover:bg-foreground/5 transition-colors text-left">
                        <div className="flex items-center gap-3">
                          {player && <PlayerCardComponent player={player} size="sm" />}
                          <div>
                            <p className="text-foreground text-sm font-bold">{player?.shortName || playerId}</p>
                            <p className="text-muted text-xs">{offers.length} offer{offers.length > 1 ? "s" : ""}</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-primary font-bold text-sm">Top: ${Number(topOffer.price_per_card).toFixed(2)}</p>
                          <p className="text-muted text-[11px]">per card</p>
                        </div>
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
