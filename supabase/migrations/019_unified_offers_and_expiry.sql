-- ============================================================================
-- 019: Unified offers + listing/offer expiry
-- ============================================================================
-- Offers become player-level (merged into open_offers). Card-specific offers
-- kept their own table `offers` but every new bid now writes into open_offers.
-- Listings get an explicit expiry so the marketplace auto-ages old listings
-- instead of them sitting forever.
-- ============================================================================

-- Listings expiry (nullable — NULL = no expiry, shows forever until cancelled).
-- We add it nullable so existing listings aren't retroactively yanked; app code
-- treats NULL as "doesn't expire" and the migration endpoint can backfill a
-- 14-day default for any live listing at migration time if we want.
ALTER TABLE player_cards
  ADD COLUMN IF NOT EXISTS list_expires_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_cards_list_expires
  ON player_cards(list_expires_at)
  WHERE is_listed = TRUE;

-- open_offers already has expires_at (created in 005_open_offers.sql).
-- Just widen it to allow NULL for "no expiry" when a user picks that option.
-- (Existing default of NOW() + 7 days stays for rows that don't specify.)
ALTER TABLE open_offers
  ALTER COLUMN expires_at DROP NOT NULL;

-- Useful compound index for the "is this offer still live?" read pattern:
-- status=open AND (expires_at > now OR expires_at IS NULL)
CREATE INDEX IF NOT EXISTS idx_open_offers_alive
  ON open_offers(player_id, expires_at)
  WHERE status = 'open';
