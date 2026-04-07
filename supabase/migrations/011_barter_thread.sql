-- Barter negotiation thread — replaces single counter fields
-- Each round is a message in the thread

CREATE TABLE IF NOT EXISTS barter_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  barter_offer_id UUID NOT NULL REFERENCES open_barter_offers(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id),
  message_type TEXT NOT NULL CHECK (message_type IN ('initial', 'counter', 'accept', 'decline', 'cancel')),
  offered_card_ids UUID[],          -- cards this sender is offering in this round
  message TEXT,                     -- optional text message
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_barter_msgs_offer ON barter_messages(barter_offer_id);

ALTER TABLE barter_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Barter messages viewable" ON barter_messages FOR SELECT USING (true);
CREATE POLICY "System can manage barter messages" ON barter_messages FOR ALL WITH CHECK (true);
