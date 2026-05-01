-- Migration 051: users.last_seen_at — drives welcome-back popup
--
-- The welcome-back popup (design spec round 5) fires once per session
-- when a user returns after >7 days idle. The popup needs a
-- timestamp to compare against — last_seen_at gets touched on every
-- authenticated request via middleware.
--
-- Column nullable for new users (no last visit yet → first signed-in
-- request bootstraps the value).
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'last_seen_at'
  ) THEN
    ALTER TABLE users
      ADD COLUMN last_seen_at TIMESTAMPTZ;
  END IF;
END $$;

COMMENT ON COLUMN users.last_seen_at IS
  'Last authenticated request timestamp. Welcome-back popup fires when (now - last_seen_at) > 7 days.';

-- Backfill existing users — set to created_at so the popup doesn't
-- fire on first login post-migration. New users get NULL until their
-- first authenticated request.
UPDATE users
   SET last_seen_at = created_at
 WHERE last_seen_at IS NULL;
