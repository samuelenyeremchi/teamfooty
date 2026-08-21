"use client"

// Recent sales rail — last 24h trades. Vertically scrollable cap of
// 20 entries so the section doesn't take over the dashboard while
// users scan. Click → resolves the sold card via the parent's
// openCardById / openPlayerFloor logic, falling back to a search
// route when the row pre-dates per-player data.

import { ShoppingCart } from "lucide-react"
import { PlayerRank, RANK_TIER } from "@/types"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/ui/empty-state"
import { cn, formatUsdg } from "@/lib/utils"
import { rankTone, rankBgVar, rankFgVar } from "./dashboard-data"

export interface RecentSale {
  cardId?: string
  playerId?: string
  playerName: string
  rating: number
  rank: string
  price: number
  buyer: string
  timeAgo: string
}

interface RecentSalesRailProps {
  sales: RecentSale[]
  loading: boolean
  openingCardId: string | null
  onClick: (sale: RecentSale) => void
}

export function RecentSalesRail({ sales, loading, openingCardId, onClick }: RecentSalesRailProps) {
  return (
    <div className="max-h-[330px] overflow-y-auto -mr-1 pr-1 scrollbar-thin">
      {loading ? (
        Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="grid grid-cols-[32px_1fr_auto] gap-3.5 py-2.5 items-center">
            <Skeleton className="w-8 h-8 rounded-md" />
            <div className="space-y-1">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-2 w-16" />
            </div>
            <Skeleton className="h-4 w-12" />
          </div>
        ))
      ) : sales.length > 0 ? (
        sales.slice(0, 20).map((sale, i, arr) => {
          const tone = rankTone(sale.rank as PlayerRank)
          return (
            <button
              key={sale.cardId || `${sale.playerName}-${i}`}
              onClick={() => onClick(sale)}
              disabled={openingCardId === sale.cardId}
              className={cn(
                "hover-lift w-full grid grid-cols-[32px_1fr_auto] gap-3.5 px-2.5 py-2.5 items-center rounded-md text-left disabled:opacity-50",
                i < arr.length - 1 && "border-b border-border-subtle",
              )}
            >
              <div
                className="w-8 h-8 mono tab rounded-md flex items-center justify-center text-[11px] font-bold"
                style={{ background: rankBgVar[tone], color: rankFgVar[tone] }}
              >
                {RANK_TIER[sale.rank as PlayerRank]}
              </div>
              <div>
                <div className="text-[14px] text-text-primary font-medium">{sale.playerName}</div>
                <div className="text-[11px] text-muted">{sale.buyer} · {sale.timeAgo}</div>
              </div>
              <div className="serif tab text-lg text-text-primary">{formatUsdg(sale.price)}</div>
            </button>
          )
        })
      ) : (
        <EmptyState
          icon={<ShoppingCart />}
          title="No trades yet"
          description="Be the first to buy or sell. Your listings power the USDG rewards pool."
          size="sm"
        />
      )}
    </div>
  )
}
