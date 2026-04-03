// Supabase Database types
// These match the SQL schema in supabase/migrations/

export type Database = {
  public: {
    Tables: {
      users: {
        Row: {
          id: string
          privy_id: string
          wallet_address: string | null
          display_name: string
          avatar_url: string | null
          has_claimed_pack: boolean
          total_points: number
          group_stage_points: number
          knockout_points: number
          weighted_score: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          privy_id: string
          wallet_address?: string | null
          display_name: string
          avatar_url?: string | null
          has_claimed_pack?: boolean
          total_points?: number
          group_stage_points?: number
          knockout_points?: number
          weighted_score?: number
        }
        Update: Partial<Database["public"]["Tables"]["users"]["Insert"]>
      }
      player_cards: {
        Row: {
          id: string
          player_id: string
          owner_id: string
          mint_number: number
          is_listed: boolean
          list_price: number | null
          acquired_at: string
          token_id: number | null
        }
        Insert: {
          id?: string
          player_id: string
          owner_id: string
          mint_number: number
          is_listed?: boolean
          list_price?: number | null
          token_id?: number | null
        }
        Update: Partial<Database["public"]["Tables"]["player_cards"]["Insert"]>
      }
      squads: {
        Row: {
          id: string
          user_id: string
          gk_card_id: string | null
          def1_card_id: string | null
          def2_card_id: string | null
          def3_card_id: string | null
          mid1_card_id: string | null
          mid2_card_id: string | null
          mid3_card_id: string | null
          fwd1_card_id: string | null
          bench1_card_id: string | null
          bench2_card_id: string | null
          bench3_card_id: string | null
          captain_card_id: string | null
          updated_at: string
        }
        Insert: {
          id?: string
          user_id: string
          gk_card_id?: string | null
          def1_card_id?: string | null
          def2_card_id?: string | null
          def3_card_id?: string | null
          mid1_card_id?: string | null
          mid2_card_id?: string | null
          mid3_card_id?: string | null
          fwd1_card_id?: string | null
          bench1_card_id?: string | null
          bench2_card_id?: string | null
          bench3_card_id?: string | null
          captain_card_id?: string | null
        }
        Update: Partial<Database["public"]["Tables"]["squads"]["Insert"]>
      }
      match_scores: {
        Row: {
          id: string
          player_id: string
          match_id: string
          matchday: number
          minutes_played: number
          goals: number
          assists: number
          yellow_cards: number
          red_cards: number
          own_goals: number
          clean_sheet: boolean
          saves: number
          goals_conceded: number
          penalty_saves: number
          tackles_won: number
          interceptions: number
          blocks: number
          clearances: number
          chances_created: number
          key_passes: number
          through_balls: number
          dribbles_completed: number
          pass_completion_pct: number
          shots_on_target: number
          big_chances_missed: number
          dribbled_past: number
          errors_leading_to_goal: number
          man_of_the_match: boolean
          total_points: number
          created_at: string
        }
        Insert: Omit<Database["public"]["Tables"]["match_scores"]["Row"], "id" | "created_at">
        Update: Partial<Database["public"]["Tables"]["match_scores"]["Insert"]>
      }
      trades: {
        Row: {
          id: string
          card_id: string
          seller_id: string
          buyer_id: string
          price: number
          platform_fee: number
          prize_pool_contribution: number
          traded_at: string
        }
        Insert: {
          id?: string
          card_id: string
          seller_id: string
          buyer_id: string
          price: number
          platform_fee: number
          prize_pool_contribution: number
        }
        Update: Partial<Database["public"]["Tables"]["trades"]["Insert"]>
      }
    }
  }
}
