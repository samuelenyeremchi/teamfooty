"use client"

import { useEffect, useState } from "react"
import type {
  GroupStanding,
  Group,
  KnockoutNode,
  MatchFixture,
  TeamRef,
  Tournament,
} from "@/types/fixtures"

interface TournamentResponse {
  tournament: Tournament
  teams: TeamRef[]
  groups: Group[]
  matches: MatchFixture[]
  bracket: KnockoutNode[]
  standings: GroupStanding[]
}

interface UseTournamentResult {
  data: TournamentResponse | null
  loading: boolean
  error: Error | null
}

// useTournament — single fetch of /api/tournament.
//
// The endpoint serves the active reference bundle today (WC '22),
// mock-tournament next, real WC '26 last. The contract doesn't change
// between sources so this hook stays the same.

export function useTournament(): UseTournamentResult {
  const [data, setData] = useState<TournamentResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<Error | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch("/api/tournament")
      .then((res) => {
        if (!res.ok) throw new Error(`tournament fetch ${res.status}`)
        return res.json() as Promise<TournamentResponse>
      })
      .then((d) => {
        if (cancelled) return
        setData(d)
        setError(null)
      })
      .catch((e) => {
        if (cancelled) return
        setError(e instanceof Error ? e : new Error(String(e)))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  return { data, loading, error }
}
