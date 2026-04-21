-- Migration 031: referral system
--
-- Adds a per-user short referral code + a table tracking referrer→referee
-- relationships. Each referee can only be recorded once (a user can't be
-- "referred" more than one time). Reward plumbing will queue packs into
-- prize_distributions as a separate S27+ effort; for WC we surface counts
-- + badge tiers only.
--
-- Apply manually in the Supabase SQL editor.

-- 1. Per-user ref code. Short, URL-safe, unique.
ALTER TABLE users ADD COLUMN IF NOT EXISTS ref_code TEXT;

-- Backfill any existing users that don't have a code yet. 8-char hex gives
-- 4 billion possibilities — collision risk is negligible at our scale, and
-- the UNIQUE constraint (added below) would throw on the rare collision.
UPDATE users
   SET ref_code = substr(md5(gen_random_uuid()::text), 1, 8)
 WHERE ref_code IS NULL;

-- Lock it down: unique, required, auto-generated on insert for new rows.
ALTER TABLE users ALTER COLUMN ref_code SET NOT NULL;
ALTER TABLE users ALTER COLUMN ref_code
  SET DEFAULT substr(md5(gen_random_uuid()::text), 1, 8);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
     WHERE table_name = 'users' AND constraint_name = 'users_ref_code_unique'
  ) THEN
    ALTER TABLE users ADD CONSTRAINT users_ref_code_unique UNIQUE (ref_code);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_ref_code ON users(ref_code);

COMMENT ON COLUMN users.ref_code IS
  'Short URL-safe referral code. Exposed via /?ref=<code> and profile invite UI.';

-- 2. user_referrals. One row per successful referral (a signup that arrived
-- with a valid ?ref=<code>).
CREATE TABLE IF NOT EXISTS user_referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ref_code TEXT,              -- the code that was used, stored for audit
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  first_trade_at TIMESTAMPTZ, -- set when the referee completes their first trade
  reward_delivered_at TIMESTAMPTZ,
  reward_ref TEXT,
  UNIQUE (referee_id)         -- each user can only be referred once
);

-- Common query: "how many referrals for this user?" → index referrer_id.
CREATE INDEX IF NOT EXISTS idx_user_referrals_referrer
  ON user_referrals (referrer_id, created_at DESC);

ALTER TABLE user_referrals ENABLE ROW LEVEL SECURITY;

-- Readers: service role (server-side queries via API). Users don't read
-- the raw table directly; they hit /api/referrals.
DROP POLICY IF EXISTS "user_referrals_service" ON user_referrals;
CREATE POLICY "user_referrals_service"
  ON user_referrals FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

COMMENT ON TABLE user_referrals IS
  'Tracks referrer → referee on signup. Each referee appears once; UNIQUE on referee_id enforces.';
