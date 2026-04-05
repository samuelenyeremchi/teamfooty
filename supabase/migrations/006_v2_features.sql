-- TeamFooty V2: Evolution history, barter, burns, anti-sybil, 30-card cap

-- ============================================
-- CARD EVOLUTION HISTORY
-- ============================================
CREATE TABLE IF NOT EXISTS rank_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id TEXT NOT NULL,
  rank TEXT NOT NULL,
  season TEXT NOT NULL,        -- e.g. "World Cup 2026", "2026/27 Season"
  effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_rank_history_player ON rank_history(player_id);

-- ============================================
-- BARTER TRADES (card-for-card, fee-free)
-- ============================================
CREATE TABLE IF NOT EXISTS barter_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposer_id UUID NOT NULL REFERENCES users(id),
  target_card_id UUID NOT NULL REFERENCES player_cards(id),
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '24 hours'),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Cards offered in the barter (proposer's cards)
CREATE TABLE IF NOT EXISTS barter_offer_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barter_offer_id UUID NOT NULL REFERENCES barter_offers(id) ON DELETE CASCADE,
  card_id UUID NOT NULL REFERENCES player_cards(id)
);

CREATE INDEX IF NOT EXISTS idx_barter_offers_target ON barter_offers(target_card_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_barter_offers_proposer ON barter_offers(proposer_id);

ALTER TABLE barter_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE barter_offer_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Barter offers viewable by everyone" ON barter_offers FOR SELECT USING (true);
CREATE POLICY "System can manage barter offers" ON barter_offers FOR ALL WITH CHECK (true);
CREATE POLICY "Barter offer cards viewable" ON barter_offer_cards FOR SELECT USING (true);
CREATE POLICY "System can manage barter cards" ON barter_offer_cards FOR ALL WITH CHECK (true);

-- ============================================
-- BURN LOG
-- ============================================
CREATE TABLE IF NOT EXISTS burn_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  burn_type TEXT NOT NULL CHECK (burn_type IN ('upward', 'downward', 'retirement', 'elimination')),
  input_card_ids UUID[] NOT NULL,
  output_card_ids UUID[],
  input_ranks TEXT[],
  output_ranks TEXT[],
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_burn_log_user ON burn_log(user_id);

ALTER TABLE burn_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Burn log viewable by everyone" ON burn_log FOR SELECT USING (true);
CREATE POLICY "System can insert burn log" ON burn_log FOR INSERT WITH CHECK (true);

-- ============================================
-- ANTI-SYBIL: Add columns to users + player_cards
-- ============================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS has_played_matchday BOOLEAN DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS device_fingerprint TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS signup_ip TEXT;

ALTER TABLE player_cards ADD COLUMN IF NOT EXISTS listable_after TIMESTAMPTZ;  -- 48hr lockout

-- ============================================
-- UPDATE CARD CAP: 22 → 30
-- ============================================
CREATE OR REPLACE FUNCTION check_max_cards()
RETURNS TRIGGER AS $$
BEGIN
  IF (SELECT COUNT(*) FROM player_cards WHERE owner_id = NEW.owner_id) >= 30 THEN
    RAISE EXCEPTION 'User cannot hold more than 30 cards';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
