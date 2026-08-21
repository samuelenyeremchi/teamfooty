-- Migration 071: replace the $TF closed-loop currency with a points ledger
--
-- The S26/27 rebuild settles in real USDG on Robinhood Chain. $TF
-- existed to avoid operator-to-user cash payouts under the old
-- regulatory framing — a closed-loop currency, spendable only in an
-- in-app store at a 777:1 display peg. With real settlement that
-- parallel soft currency is dead weight.
--
-- What survives is the carrot: a points ledger that accrues and never
-- leaves. No spend path, no store, no conversion, no cash-out. Points
-- reward showing up and seed the expectation of a future airdrop.
--
-- Points are deliberately NOT competition scores. `competition_scores`
-- is earned by squad performance and determines USDG payouts; this
-- ledger is separate and must stay that way. Letting a login streak
-- feed a payout-determining leaderboard would make rewards farmable by
-- showing up rather than by playing well.
--
-- Changes:
--   1. users.tf_balance          -> users.points_balance
--   2. tf_transactions           -> points_transactions
--   3. achievements.tf_reward    -> achievements.points_reward
--   4. tf_apply()                -> points_award()  (award-only)
--   5. DROP forge_tickets + its RPCs — Forge is out of launch scope
--   6. DROP rewards_pool ($TF-denominated) — the pool is USDG on-chain
--
-- Apply manually in the Supabase SQL editor, after 070.
--
-- SAFE TO RE-RUN. Every step is guarded, and the two DELETE/UPDATE
-- steps are idempotent — the negative-row cleanup is a no-op once
-- there are no negative rows, and the balance rebase recomputes the
-- same sum. If an earlier attempt failed partway, just run it again.

-- =====================================================================
-- 1. users.points_balance
-- =====================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'tf_balance'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'points_balance'
  ) THEN
    ALTER TABLE users RENAME COLUMN tf_balance TO points_balance;
  END IF;

  -- Fresh installs that never ran 069.
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'points_balance'
  ) THEN
    ALTER TABLE users
      ADD COLUMN points_balance BIGINT NOT NULL DEFAULT 0
      CHECK (points_balance >= 0);
  END IF;
END $$;

COMMENT ON COLUMN users.points_balance IS
  'Loyalty / airdrop points. Award-only: accrues, never spent, never converted, never cashed out. NOT competition score — see competition_scores for the payout-determining ledger.';

DROP INDEX IF EXISTS idx_users_tf_balance;
CREATE INDEX IF NOT EXISTS idx_users_points_balance ON users(points_balance DESC);

-- =====================================================================
-- 2. points_transactions
-- =====================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'tf_transactions')
     AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'points_transactions')
  THEN
    ALTER TABLE tf_transactions RENAME TO points_transactions;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS points_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  balance_after BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_points_tx_user
  ON points_transactions (user_id, created_at DESC);

COMMENT ON TABLE points_transactions IS
  'Append-only points ledger. One row per award. Sum of amounts per user must equal users.points_balance.';

-- The $TF ledger allowed negative amounts (spends). Points never go
-- down, so tighten the constraint. Any historical negative rows are
-- from the retired store; drop them and rebase balances below.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
     WHERE table_name = 'points_transactions'
       AND constraint_name = 'tf_transactions_amount_check'
  ) THEN
    ALTER TABLE points_transactions DROP CONSTRAINT tf_transactions_amount_check;
  END IF;
END $$;

DELETE FROM points_transactions WHERE amount <= 0;

ALTER TABLE points_transactions
  DROP CONSTRAINT IF EXISTS points_transactions_amount_check;
ALTER TABLE points_transactions
  ADD CONSTRAINT points_transactions_amount_check CHECK (amount > 0);

-- Rebase balances to the sum of surviving (award-only) ledger rows, so
-- balance and ledger agree after the negative rows are gone.
UPDATE users u
   SET points_balance = COALESCE((
         SELECT SUM(amount) FROM points_transactions t WHERE t.user_id = u.id
       ), 0);

-- =====================================================================
-- 3. achievements.points_reward
-- =====================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'achievements' AND column_name = 'tf_reward'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'achievements' AND column_name = 'points_reward'
  ) THEN
    ALTER TABLE achievements RENAME COLUMN tf_reward TO points_reward;
  END IF;
END $$;

COMMENT ON COLUMN achievements.points_reward IS
  'Points awarded when this achievement is granted. Award-only.';

-- =====================================================================
-- 4. points_award() replaces tf_apply()
-- =====================================================================

-- ── Drop the legacy $TF functions ──
--
-- By NAME, not by signature. Listing signatures by hand is how the
-- first version of this migration broke: it guessed at
-- claim_streak(UUID) when migration 070 had actually created
-- claim_streak(UUID, TIMESTAMPTZ DEFAULT NOW()). DROP ... IF EXISTS
-- matched nothing, said nothing, and the CREATE below then added a
-- second overload — after which every unqualified COMMENT or REVOKE on
-- that name is ambiguous, and so is calling it.
--
-- The same mismatch was waiting in purchase_tickets (5 args, not 3) and
-- consume_tickets (3 args, not 2). Those would have survived as
-- functions referencing the forge_tickets table dropped further down —
-- and DROP TABLE would not have complained, because Postgres does not
-- parse plpgsql bodies for dependencies. Silently broken until called.
--
-- A function's identity in Postgres is name + argument types. Anything
-- that names one without its arguments is only correct while that name
-- happens to be unique.

DO $drop_legacy_tf$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT oid::regprocedure AS sig
      FROM pg_proc
     WHERE pronamespace = 'public'::regnamespace
       AND proname IN (
         'tf_apply',
         'claim_streak',
         'purchase_tickets',
         'consume_tickets'
       )
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s CASCADE', r.sig);
    RAISE NOTICE 'dropped %', r.sig;
  END LOOP;
END $drop_legacy_tf$;

CREATE OR REPLACE FUNCTION points_award(
  p_user_id  UUID,
  p_amount   BIGINT,
  p_reason   TEXT,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance BIGINT;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'amount_must_be_positive';
  END IF;

  -- Lock the user row so concurrent awards serialise rather than
  -- racing on read-modify-write.
  SELECT points_balance INTO v_new_balance
    FROM users WHERE id = p_user_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'user_not_found';
  END IF;

  v_new_balance := v_new_balance + p_amount;

  UPDATE users SET points_balance = v_new_balance WHERE id = p_user_id;

  INSERT INTO points_transactions (user_id, amount, reason, metadata, balance_after)
  VALUES (p_user_id, p_amount, p_reason, COALESCE(p_metadata, '{}'::jsonb), v_new_balance);

  RETURN v_new_balance;
END $$;

COMMENT ON FUNCTION points_award(UUID, BIGINT, TEXT, JSONB) IS
  'Award points atomically: locks the user row, updates the balance and appends a ledger row in one transaction. Award-only — rejects non-positive amounts.';

-- SECURITY DEFINER functions are EXECUTE-to-PUBLIC by default, which
-- would let any anonymous PostgREST caller mint points for any user.
-- Migration 070 learned this the hard way with tf_apply; don't repeat it.
REVOKE EXECUTE ON FUNCTION points_award(UUID, BIGINT, TEXT, JSONB) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION points_award(UUID, BIGINT, TEXT, JSONB) FROM anon;
REVOKE EXECUTE ON FUNCTION points_award(UUID, BIGINT, TEXT, JSONB) FROM authenticated;
GRANT  EXECUTE ON FUNCTION points_award(UUID, BIGINT, TEXT, JSONB) TO service_role;

-- =====================================================================
-- 5. Drop Forge tickets — Forge is out of launch scope
-- =====================================================================

-- purchase_tickets / consume_tickets were dropped in the legacy sweep.
DROP TABLE IF EXISTS forge_tickets;

-- =====================================================================
-- 6. Drop the $TF-denominated rewards pool
-- =====================================================================
--
-- Rewards accrue on-chain in USDG in TeamFootyRewardsPool. A
-- $TF-denominated mirror table has nothing left to mirror.

DROP TABLE IF EXISTS rewards_pool;

-- =====================================================================
-- 7. Streak claims now award points
-- =====================================================================

-- claim_streak was dropped in the legacy sweep near the top.

CREATE OR REPLACE FUNCTION claim_streak(p_user_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today        DATE := (NOW() AT TIME ZONE 'UTC')::DATE;
  v_last_date    DATE;
  v_current      INTEGER;
  v_longest      INTEGER;
  v_next         INTEGER;
  v_reward       BIGINT;
  v_new_balance  BIGINT;
BEGIN
  -- Create the row on first claim, then lock it.
  INSERT INTO daily_streak (user_id, current_streak, longest_streak)
  VALUES (p_user_id, 0, 0)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT (last_claim_at AT TIME ZONE 'UTC')::DATE, current_streak, longest_streak
    INTO v_last_date, v_current, v_longest
    FROM daily_streak WHERE user_id = p_user_id FOR UPDATE;

  IF v_last_date = v_today THEN
    RETURN jsonb_build_object(
      'claimed', false,
      'reason', 'already_claimed_today',
      'newStreakLength', COALESCE(v_current, 0)
    );
  END IF;

  -- Consecutive day extends the run; any longer gap restarts it.
  IF v_last_date = v_today - 1 THEN
    v_next := COALESCE(v_current, 0) + 1;
  ELSE
    v_next := 1;
  END IF;

  -- Reward curve, flat past day 30. Mirrors STREAK_REWARDS in
  -- src/lib/points-display.ts — keep the two in step.
  v_reward := CASE
    WHEN v_next >= 30 THEN 2000
    WHEN v_next >= 28 THEN 1400
    WHEN v_next >= 26 THEN 1300
    WHEN v_next >= 24 THEN 1200
    WHEN v_next >= 22 THEN 1100
    WHEN v_next >= 20 THEN 1000
    WHEN v_next >= 18 THEN 900
    WHEN v_next >= 15 THEN 800
    WHEN v_next >= 13 THEN 750
    WHEN v_next >= 10 THEN 600
    WHEN v_next >= 7  THEN 500
    WHEN v_next >= 5  THEN 350
    WHEN v_next >= 3  THEN 250
    WHEN v_next >= 2  THEN 150
    ELSE 100
  END;

  UPDATE daily_streak
     SET current_streak = v_next,
         longest_streak = GREATEST(COALESCE(v_longest, 0), v_next),
         last_claim_at  = NOW()
   WHERE user_id = p_user_id;

  v_new_balance := points_award(
    p_user_id, v_reward, 'streak',
    jsonb_build_object('day', v_next)
  );

  -- Key names match the ClaimResult shape in src/lib/streak.ts.
  RETURN jsonb_build_object(
    'claimed', true,
    'newStreakLength', v_next,
    'longestStreak', GREATEST(COALESCE(v_longest, 0), v_next),
    'pointsReward', v_reward,
    'newBalance', v_new_balance
  );
END $$;

COMMENT ON FUNCTION claim_streak(UUID) IS
  'Claim the daily streak reward in points. Row-locked and idempotent per UTC day.';

REVOKE EXECUTE ON FUNCTION claim_streak(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION claim_streak(UUID) FROM anon;
REVOKE EXECUTE ON FUNCTION claim_streak(UUID) FROM authenticated;
GRANT  EXECUTE ON FUNCTION claim_streak(UUID) TO service_role;
