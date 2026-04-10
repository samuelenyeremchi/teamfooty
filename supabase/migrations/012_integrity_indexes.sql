-- TeamFooty: Data integrity constraints + performance indexes
-- Run after all previous migrations

-- ============================================
-- UNIQUE constraint: prevent duplicate mint numbers per player
-- ============================================
CREATE UNIQUE INDEX IF NOT EXISTS uq_player_mint
  ON player_cards(player_id, mint_number);

-- ============================================
-- Performance indexes
-- ============================================

-- Composite index for scoring queries (lookup scores by matchday + player)
CREATE INDEX IF NOT EXISTS idx_scores_matchday_player
  ON match_scores(matchday, player_id);

-- Offer expiration index (for filtering/cleanup of expired offers)
CREATE INDEX IF NOT EXISTS idx_offers_expires
  ON offers(expires_at)
  WHERE status = 'pending';

-- Balance transaction history per user
CREATE INDEX IF NOT EXISTS idx_balance_tx_user_date
  ON balance_transactions(user_id, created_at DESC);

-- Open offer expiration index
CREATE INDEX IF NOT EXISTS idx_open_offers_expires
  ON open_offers(expires_at)
  WHERE status = 'open';
