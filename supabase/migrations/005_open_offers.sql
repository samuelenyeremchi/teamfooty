-- TeamFooty: Player-level open offers (buy orders)
-- "I want to buy ANY Mbappé card for $5"

CREATE TABLE IF NOT EXISTS open_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  player_id TEXT NOT NULL,                -- e.g. "e-fwd-1" for Mbappé
  price_per_card NUMERIC(10,2) NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,    -- how many cards they want
  filled INTEGER NOT NULL DEFAULT 0,      -- how many have been filled
  status TEXT DEFAULT 'open' CHECK (status IN ('open', 'filled', 'cancelled')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '7 days')
);

CREATE INDEX IF NOT EXISTS idx_open_offers_player ON open_offers(player_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_open_offers_buyer ON open_offers(buyer_id);

ALTER TABLE open_offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Open offers viewable by everyone" ON open_offers FOR SELECT USING (true);
CREATE POLICY "System can manage open offers" ON open_offers FOR ALL WITH CHECK (true);
