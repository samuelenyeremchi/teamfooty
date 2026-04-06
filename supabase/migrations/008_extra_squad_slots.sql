-- Extra squad slots for flexible formations (1-3-2-2, 1-2-3-2, 1-2-2-3)
ALTER TABLE squads ADD COLUMN IF NOT EXISTS def4_card_id UUID REFERENCES player_cards(id);
ALTER TABLE squads ADD COLUMN IF NOT EXISTS mid4_card_id UUID REFERENCES player_cards(id);
ALTER TABLE squads ADD COLUMN IF NOT EXISTS fwd2_card_id UUID REFERENCES player_cards(id);
ALTER TABLE squads ADD COLUMN IF NOT EXISTS fwd3_card_id UUID REFERENCES player_cards(id);
ALTER TABLE squads ADD COLUMN IF NOT EXISTS formation_id TEXT DEFAULT '1-3-3-1';
