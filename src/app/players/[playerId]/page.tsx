import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getPlayerById } from "@/data/players"
import { PlayerDetail } from "@/components/players/player-detail"

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  title: "TeamFooty player profile",
}

// Dedicated per-player page. Reached from the composite-card-modal's
// "See more" CTA on the key-stats slide. Shows the full bio, every
// comp's relevant stats, and a per-fixture match log graph (the
// content that used to live on the standalone "log" modal slide).
export default async function PlayerDetailPage({
  params,
}: {
  params: Promise<{ playerId: string }>
}) {
  const { playerId } = await params
  const player = getPlayerById(playerId)
  if (!player) notFound()
  return <PlayerDetail player={player} />
}
