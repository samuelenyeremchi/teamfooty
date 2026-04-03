-- TeamFooty: Marketplace — Listings + Offers
-- Run this in Supabase SQL Editor after 001_initial_schema.sql

-- ============================================
-- OFFERS (buyers make offers on cards)
-- ============================================
CREATE TABLE IF NOT EXISTS offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id UUID NOT NULL REFERENCES player_cards(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL,              -- denormalized for fast queries
  buyer_id UUID NOT NULL REFERENCES users(id),
  amount NUMERIC(10,2) NOT NULL,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '24 hours'),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_offers_card ON offers(card_id);
CREATE INDEX IF NOT EXISTS idx_offers_buyer ON offers(buyer_id);
CREATE INDEX IF NOT EXISTS idx_offers_status ON offers(status) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_offers_player ON offers(player_id);

-- RLS
ALTER TABLE offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Offers viewable by everyone" ON offers FOR SELECT USING (true);
CREATE POLICY "Authenticated users can create offers" ON offers FOR INSERT WITH CHECK (true);
CREATE POLICY "Offer buyer can cancel" ON offers FOR UPDATE USING (
  buyer_id IN (SELECT id FROM users WHERE privy_id = auth.uid()::text)
);

-- ============================================
-- LISTINGS VIEW (active listings with player + seller info)
-- ============================================
CREATE OR REPLACE VIEW active_listings AS
SELECT
  pc.id AS card_id,
  pc.player_id,
  pc.owner_id AS seller_id,
  pc.list_price,
  pc.mint_number,
  pc.acquired_at,
  pc.token_id,
  u.display_name AS seller_name,
  (SELECT COUNT(*) FROM offers WHERE card_id = pc.id AND status = 'pending') AS offer_count,
  (SELECT MAX(amount) FROM offers WHERE card_id = pc.id AND status = 'pending') AS highest_offer
FROM player_cards pc
JOIN users u ON pc.owner_id = u.id
WHERE pc.is_listed = TRUE AND pc.list_price IS NOT NULL
ORDER BY pc.list_price DESC;

-- ============================================
-- HELPER: Auto-expire old offers
-- ============================================
CREATE OR REPLACE FUNCTION expire_old_offers()
RETURNS void AS $$
BEGIN
  UPDATE offers SET status = 'expired'
  WHERE status = 'pending' AND expires_at < NOW();
END;
$$ LANGUAGE plpgsql;
