-- Barter negotiation: counter-offers
ALTER TABLE open_barter_offers ADD COLUMN IF NOT EXISTS counter_by UUID REFERENCES users(id);
ALTER TABLE open_barter_offers ADD COLUMN IF NOT EXISTS counter_card_ids UUID[];  -- cards the counter-offerer wants instead
ALTER TABLE open_barter_offers ADD COLUMN IF NOT EXISTS counter_message TEXT;
ALTER TABLE open_barter_offers ADD COLUMN IF NOT EXISTS counter_status TEXT CHECK (counter_status IN ('pending', 'accepted', 'declined') OR counter_status IS NULL);
