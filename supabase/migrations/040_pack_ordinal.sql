-- Migration 040: pack_ordinal on player_cards
--
-- Each card carries the platform-wide ordinal of the pack-claim that
-- created it. Powers the "OPENED PACK #37" pack-provenance chip on the
-- composite Face slide for early-adopter cards (we cap the chip at the
-- first 100 packs in the UI; column itself is uncapped so future
-- mechanics — e.g. low-mint badges — can read it directly).
--
-- Set at insertion time in the pack-claim route. Never updated after,
-- so the ordinal travels with the card across trades / barters — it's
-- a property of the card-instance, not the current owner.
--
-- Backfill caveat: existing rows get the ordinal of their CURRENT
-- owner's pack (not the original claimer). For untraded cards that's
-- correct; for traded cards it's an approximation. Acceptable for v0
-- since the chip is purely cosmetic and only renders for ordinals
-- <= 100 anyway.
--
-- Apply manually in the Supabase SQL editor.

ALTER TABLE player_cards
  ADD COLUMN IF NOT EXISTS pack_ordinal INT;

COMMENT ON COLUMN player_cards.pack_ordinal IS
  'Platform-wide ordinal of the pack-claim this card came from (1-indexed). Set at insertion, never updated. Used for the OPENED PACK #N chip on early cards.';

-- Light index — we render the chip per-card on hot paths (modal open),
-- but the value is fetched alongside the rest of the row, so this is
-- mostly here for any future "show me all first-100-pack cards" query.
CREATE INDEX IF NOT EXISTS idx_player_cards_pack_ordinal
  ON player_cards(pack_ordinal) WHERE pack_ordinal IS NOT NULL;

-- ---------------- Backfill ----------------
-- Approximate per-user ordinal = row number over users with claimed
-- packs, ordered by created_at (no pack_claimed_at column exists in
-- the original schema; created_at is the closest proxy).
--
-- Skips cards that already have an ordinal (idempotent on re-runs).

WITH user_ordinal AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY created_at NULLS LAST, id) AS ord
    FROM users
   WHERE has_claimed_pack = true
)
UPDATE player_cards pc
   SET pack_ordinal = uo.ord
  FROM user_ordinal uo
 WHERE pc.owner_id = uo.id
   AND pc.pack_ordinal IS NULL;
