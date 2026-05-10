-- Migration 059: per-user notification category preferences
--
-- The notify path used to fire pushes for every event with no
-- per-user opt-out beyond the binary push-on-or-off toggle. This
-- migration adds a JSONB column on users.notification_prefs that
-- stores per-category booleans:
--
--   {
--     "trades": true,        -- card_sold, card_bought
--     "offers": true,        -- offer_received, offer_accepted, barter_*
--     "matches": true,       -- match_starting, round_lock_approaching
--     "settlements": true    -- settlement_paid, reward_queued
--   }
--
-- Default-on semantics: missing keys are treated as `true` so existing
-- users continue receiving every push. Only explicit `false` values
-- gate dispatch. Means we don't have to backfill the column for every
-- existing row at migration time — empty {} is a valid "all on" state.
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users'
       AND column_name = 'notification_prefs'
  ) THEN
    ALTER TABLE users
      ADD COLUMN notification_prefs JSONB NOT NULL DEFAULT '{}'::jsonb;
  END IF;
END $$;

COMMENT ON COLUMN users.notification_prefs IS
  'Per-category push-notification toggles. Keys: trades, offers, matches, settlements. Missing keys default to true (opt-out, not opt-in). Read by notifyUser to gate dispatchPushToUser; in-app inbox rows always write regardless.';
