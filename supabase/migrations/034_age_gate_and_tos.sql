-- Migration 034: age gate + terms-of-service acceptance
--
-- Day 10 of the WC 2026 sprint. We surface an 18+ confirmation and an
-- explicit "free-to-play, no cash prizes during WC 2026" acknowledgement
-- on sign-up, and stamp two columns so we can prove we asked.
--
-- No hard block: the acknowledgement is informational (per your call,
-- no formal legal review this sprint). Users who dismiss the gate can
-- still use the app. The columns only matter if we later need to
-- demonstrate we put the notice in front of every account.
--
-- Apply manually in the Supabase SQL editor.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS age_confirmed_at TIMESTAMPTZ;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS tos_accepted_at TIMESTAMPTZ;

-- Partial indexes — we'll query "has this user seen the gate?" often
-- during onboarding and almost never on the negative side.
CREATE INDEX IF NOT EXISTS idx_users_age_confirmed
  ON users (age_confirmed_at) WHERE age_confirmed_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_users_tos_accepted
  ON users (tos_accepted_at) WHERE tos_accepted_at IS NOT NULL;

COMMENT ON COLUMN users.age_confirmed_at IS
  'Stamped when user checks the 18+ box on first onboarding pass. NULL = not yet asked.';
COMMENT ON COLUMN users.tos_accepted_at IS
  'Stamped when user accepts the free-to-play / no-cash-prizes WC 2026 notice.';
