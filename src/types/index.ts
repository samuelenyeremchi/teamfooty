export type Position = "GK" | "DEF" | "MID" | "FWD"
export type Rarity = "elite" | "standard" | "common"
export type CardTier = "elite" | "standard" | "common"

export interface Player {
  id: string
  name: string
  shortName: string
  nationality: string
  nationalityCode: string // ISO 3166-1 alpha-2
  position: Position
  rarity: Rarity
  rating: number // 1-99 overall rating
  maxSupply: number // 500 for elite, 2000-5000 for standard, unlimited for common
  currentSupply: number
  imageUrl?: string
  stats: PlayerStats
}

export interface PlayerStats {
  pace: number
  shooting: number
  passing: number
  dribbling: number
  defending: number
  physical: number
}

export interface PlayerCard {
  id: string // unique card ID (token ID)
  playerId: string
  player: Player
  mintNumber: number // e.g., #42 of 500
  ownerId: string
  isListed: boolean
  listPrice?: number
  acquiredAt: Date
}

export interface Pack {
  id: string
  userId: string
  cards: PlayerCard[]
  claimedAt: Date
  openedAt?: Date
  isOpened: boolean
}

export interface Squad {
  id: string
  userId: string
  starters: {
    gk: PlayerCard | null
    def1: PlayerCard | null
    def2: PlayerCard | null
    def3: PlayerCard | null
    mid1: PlayerCard | null
    mid2: PlayerCard | null
    mid3: PlayerCard | null
    fwd1: PlayerCard | null
  }
  bench: (PlayerCard | null)[]
  captainCardId: string | null
}

export interface User {
  id: string
  displayName: string
  walletAddress: string
  hasClaimed: boolean
  totalPoints: number
  groupStagePoints: number
  knockoutPoints: number
  weightedScore: number
  rank: number
  squad?: Squad
  cards: PlayerCard[]
}

export interface MatchScoring {
  playerId: string
  matchId: string
  minutesPlayed: number
  goals: number
  assists: number
  yellowCards: number
  redCards: number
  ownGoals: number
  cleanSheet: boolean
  saves: number
  goalsConceded: number
  penaltySaves: number
  tacklesWon: number
  interceptions: number
  blocks: number
  clearances: number
  chancesCreated: number
  keyPasses: number
  throughBalls: number
  dribblesCompleted: number
  passCompletionPct: number
  shotsOnTarget: number
  bigChancesMissed: number
  dribbledPast: number
  errorsLeadingToGoal: number
  manOfTheMatch: boolean
  totalPoints: number
  isCaptain: boolean
  finalPoints: number // after captain multiplier
}

export interface LeaderboardEntry {
  rank: number
  userId: string
  displayName: string
  totalPoints: number
  weightedScore: number
  teamName?: string
}

export interface MarketplaceListing {
  id: string
  card: PlayerCard
  seller: { id: string; displayName: string }
  price: number
  listedAt: Date
  offers: MarketplaceOffer[]
}

export interface MarketplaceOffer {
  id: string
  buyer: { id: string; displayName: string }
  amount: number
  createdAt: Date
  expiresAt: Date
  status: "pending" | "accepted" | "declined" | "expired"
}
