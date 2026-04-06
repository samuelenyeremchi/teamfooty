-- Open barter offers (player-level, like buy orders but card-for-card)
CREATE TABLE IF NOT EXISTS open_barter_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  proposer_id UUID NOT NULL REFERENCES users(id),
  wanted_player_id TEXT NOT NULL,            -- player they want
  offered_card_ids UUID[] NOT NULL,          -- cards they're offering
  status TEXT DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'declined', 'cancelled')),
  accepted_by UUID REFERENCES users(id),
  accepted_card_id UUID REFERENCES player_cards(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '7 days')
);

CREATE INDEX IF NOT EXISTS idx_open_barter_wanted ON open_barter_offers(wanted_player_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS idx_open_barter_proposer ON open_barter_offers(proposer_id);

ALTER TABLE open_barter_offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Open barter offers viewable" ON open_barter_offers FOR SELECT USING (true);
CREATE POLICY "System can manage open barter" ON open_barter_offers FOR ALL WITH CHECK (true);
