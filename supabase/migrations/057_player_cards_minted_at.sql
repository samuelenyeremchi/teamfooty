-- 057_player_cards_minted_at.sql
--
-- Track per-card on-chain mint state so /api/mint (the retry route)
-- and /api/pack (initial claim) can skip already-minted cards on
-- retry. Without this, a double-click on "claim pack" or a hard
-- retry of /api/mint produces duplicate ERC-1155 mints — the DB
-- stays consistent (one row per card) but the on-chain balance
-- doubles for any tokenId in the retried set.
--
-- Stamped from app code after mintCardsForUser() reports success
-- for the corresponding tokenId.

ALTER TABLE player_cards
  ADD COLUMN minted_at TIMESTAMPTZ;

-- Hot query: "fetch unminted cards owned by this user" runs every
-- /api/mint call. Partial index keeps it cheap as the table grows.
CREATE INDEX IF NOT EXISTS player_cards_unminted_idx
  ON player_cards (owner_id)
  WHERE minted_at IS NULL;
