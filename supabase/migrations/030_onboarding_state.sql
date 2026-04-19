-- Migration 030: onboarding state on users
--
-- Tracks whether a user has seen the first-run coach-mark walkthrough.
-- Client checks this on mount; if null, shows the walkthrough and POSTs
-- the current timestamp once the user either completes or dismisses.
--
-- Apply manually in the Supabase SQL editor.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;

COMMENT ON COLUMN users.onboarding_completed_at IS
  'Set once the user finishes or dismisses the first-run coach marks. Null = new, show walkthrough.';

-- Backfill: every existing user is treated as already-onboarded so the
-- walkthrough only fires for accounts created AFTER this migration.
-- Avoids dropping a coach-marks modal on every active user's next load.
UPDATE users
   SET onboarding_completed_at = NOW()
 WHERE onboarding_completed_at IS NULL;
