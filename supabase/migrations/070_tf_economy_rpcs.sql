-- Migration 070: lock down tf_apply EXECUTE perms + add streak/ticket RPCs
--
-- Two fixes for the $TF economy primitives:
--
-- 1. SECURITY HARDENING — tf_apply
--    Migration 069 created tf_apply as SECURITY DEFINER but only
--    REVOKEd EXECUTE from anon + authenticated. Postgres grants
--    EXECUTE to PUBLIC by default, so any anonymous request to
--    PostgREST's `/rest/v1/rpc/tf_apply` endpoint could mint or
--    drain $TF for any user. This migration adds the missing
--    REVOKE FROM PUBLIC.
--
-- 2. ATOMICITY — claim_streak, purchase_tickets, consume_tickets
--    The three TF-economy operations that span multiple writes
--    (read state → decide → write state + credit/debit) each had
--    a small race window where concurrent calls could lose
--    updates or double-credit. Porting them to SECURITY DEFINER
--    PL/pgSQL functions wraps each in a single Postgres
--    transaction with row-level locks (SELECT … FOR UPDATE),
--    closing the window.
--
-- Apply manually in the Supabase SQL editor after 069 is live.

-- =====================================================================
-- 1. Lock down tf_apply EXECUTE permissions
-- =====================================================================

REVOKE EXECUTE ON FUNCTION tf_apply FROM PUBLIC;

COMMENT ON FUNCTION tf_apply IS
  'Atomic $TF balance delta + ledger insert. SECURITY DEFINER + EXECUTE revoked from PUBLIC / anon / authenticated. Only the service-role key can invoke this. Concurrent credits/debits cannot lose updates (single Postgres transaction); CHECK constraint on users.tf_balance enforces non-negative balance and overdraw attempts raise the exception API surfaces as "insufficient $TF".';

-- =====================================================================
-- 2. claim_streak RPC — atomic streak claim + credit
-- =====================================================================
--
-- Replaces the read-then-write pattern in lib/streak.ts with a
-- single transaction. Sequence:
--
--   1. Lock the daily_streak row for this user (SELECT … FOR UPDATE).
--   2. Compare last_claim_at's UTC date to today's UTC date.
--      - Same day → return without claiming (idempotent).
--      - Next day → extend streak.
--      - Gap > 1 day → reset to day 1.
--   3. Upsert the daily_streak row with the new position.
--   4. Credit the $TF reward via the same in-transaction logic
--      tf_apply uses (UPDATE balance, INSERT ledger).
--
-- Returns a JSON shape that mirrors lib/streak.ts's ClaimResult:
--   { claimed: bool, tfReward: bigint, newStreakLength: int,
--     newBalance: bigint, milestoneAchievement: text | null }
--
-- The achievement-grant for streak milestones (streak_d3 / d7 /
-- d14 / d30) is kept in lib/streak.ts at the application layer
-- because grantAchievement already handles the cross-table
-- coordination (catalog lookup + idempotent insert + credit) and
-- duplicating that logic in PL/pgSQL would invite drift.

CREATE OR REPLACE FUNCTION claim_streak(
  p_user_id UUID,
  p_now TIMESTAMPTZ DEFAULT NOW()
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_existing       daily_streak%ROWTYPE;
  v_today_key      TEXT := to_char(p_now AT TIME ZONE 'UTC', 'YYYY-MM-DD');
  v_last_key       TEXT;
  v_next_day_key   TEXT;
  v_new_length     INTEGER;
  v_longest        INTEGER;
  v_total          INTEGER;
  v_reward         BIGINT;
  v_new_balance    BIGINT;
  v_extending      BOOLEAN;
BEGIN
  -- Lock the streak row for this user. If no row exists yet, we
  -- proceed with v_existing being NULL and create the row below.
  SELECT * INTO v_existing FROM daily_streak
   WHERE user_id = p_user_id
   FOR UPDATE;

  -- Idempotent: if the user already claimed today, return without
  -- crediting anything.
  IF v_existing.last_claim_at IS NOT NULL THEN
    v_last_key := to_char(v_existing.last_claim_at AT TIME ZONE 'UTC', 'YYYY-MM-DD');
    IF v_last_key = v_today_key THEN
      RETURN jsonb_build_object(
        'claimed', false,
        'tfReward', 0,
        'newStreakLength', v_existing.current_streak,
        'newBalance', (SELECT tf_balance FROM users WHERE id = p_user_id)
      );
    END IF;
    -- Next-UTC-day check: yesterday's UTC date + 1 day = today?
    v_next_day_key := to_char((v_existing.last_claim_at AT TIME ZONE 'UTC')::date + INTERVAL '1 day', 'YYYY-MM-DD');
    v_extending := (v_next_day_key = v_today_key);
  ELSE
    v_extending := false;
  END IF;

  -- New streak position.
  v_new_length := CASE
    WHEN v_extending THEN v_existing.current_streak + 1
    ELSE 1
  END;
  v_longest := GREATEST(COALESCE(v_existing.longest_streak, 0), v_new_length);
  v_total := COALESCE(v_existing.total_claims, 0) + 1;

  -- Reward curve. Indexed 1..30; day > 30 caps at the day-30
  -- value. The curve below mirrors STREAK_REWARDS in tf-display.ts
  -- — keep them in sync if either side changes.
  v_reward := CASE v_new_length
    WHEN 1 THEN 100  WHEN 2 THEN 150  WHEN 3 THEN 250
    WHEN 4 THEN 250  WHEN 5 THEN 350  WHEN 6 THEN 350
    WHEN 7 THEN 500  WHEN 8 THEN 500  WHEN 9 THEN 500
    WHEN 10 THEN 600 WHEN 11 THEN 600 WHEN 12 THEN 600
    WHEN 13 THEN 750 WHEN 14 THEN 750
    WHEN 15 THEN 800 WHEN 16 THEN 800 WHEN 17 THEN 800
    WHEN 18 THEN 900 WHEN 19 THEN 900 WHEN 20 THEN 1000
    WHEN 21 THEN 1000
    WHEN 22 THEN 1100 WHEN 23 THEN 1100 WHEN 24 THEN 1200
    WHEN 25 THEN 1200 WHEN 26 THEN 1300 WHEN 27 THEN 1300
    WHEN 28 THEN 1400 WHEN 29 THEN 1400 WHEN 30 THEN 2000
    ELSE 2000
  END;

  -- Upsert the streak row.
  INSERT INTO daily_streak (user_id, current_streak, longest_streak, last_claim_at, total_claims, updated_at)
  VALUES (p_user_id, v_new_length, v_longest, p_now, v_total, p_now)
  ON CONFLICT (user_id) DO UPDATE
    SET current_streak = EXCLUDED.current_streak,
        longest_streak = EXCLUDED.longest_streak,
        last_claim_at  = EXCLUDED.last_claim_at,
        total_claims   = EXCLUDED.total_claims,
        updated_at     = EXCLUDED.updated_at;

  -- Credit the $TF reward (mirrors tf_apply logic so the whole
  -- claim is one atomic operation).
  UPDATE users
     SET tf_balance = tf_balance + v_reward,
         updated_at = p_now
   WHERE id = p_user_id
   RETURNING tf_balance INTO v_new_balance;

  IF v_new_balance IS NULL THEN
    RAISE EXCEPTION 'user_not_found';
  END IF;

  INSERT INTO tf_transactions (user_id, amount, reason, metadata, balance_after, created_at)
  VALUES (
    p_user_id,
    v_reward,
    'daily_streak:d' || v_new_length::TEXT,
    jsonb_build_object('streakDay', v_new_length, 'totalClaims', v_total),
    v_new_balance,
    p_now
  );

  RETURN jsonb_build_object(
    'claimed', true,
    'tfReward', v_reward,
    'newStreakLength', v_new_length,
    'newBalance', v_new_balance
  );
END;
$$;

COMMENT ON FUNCTION claim_streak IS
  'Atomic daily-streak claim + $TF credit. Row-locks daily_streak via SELECT … FOR UPDATE so concurrent claim requests can never double-credit. Idempotent on same-UTC-day re-call.';

REVOKE EXECUTE ON FUNCTION claim_streak FROM PUBLIC, anon, authenticated;

-- =====================================================================
-- 3. purchase_tickets RPC — atomic $TF debit + inventory upsert
-- =====================================================================
--
-- Replaces lib/tickets.ts's debit → read inventory → upsert
-- pattern with a single transaction. The forge_tickets row is
-- locked for update before we increment, so two concurrent
-- purchases of the same tier can't lose updates.
--
-- Returns the new balance + new inventory row count. If the user
-- has insufficient $TF, the CHECK constraint on users.tf_balance
-- raises an exception that the caller treats as "insufficient $TF".

CREATE OR REPLACE FUNCTION purchase_tickets(
  p_user_id     UUID,
  p_tier        TEXT,
  p_quantity    INTEGER,
  p_unit_price  BIGINT,
  p_now         TIMESTAMPTZ DEFAULT NOW()
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_total_cost  BIGINT;
  v_new_balance BIGINT;
  v_new_qty     INTEGER;
BEGIN
  IF p_quantity <= 0 OR p_quantity > 100 THEN
    RAISE EXCEPTION 'invalid_quantity';
  END IF;
  IF p_tier NOT IN ('wood', 'bronze', 'silver') THEN
    RAISE EXCEPTION 'invalid_tier';
  END IF;

  v_total_cost := p_unit_price * p_quantity;

  -- Debit $TF. CHECK (tf_balance >= 0) on users raises on overdraw.
  UPDATE users
     SET tf_balance = tf_balance - v_total_cost,
         updated_at = p_now
   WHERE id = p_user_id
   RETURNING tf_balance INTO v_new_balance;

  IF v_new_balance IS NULL THEN
    RAISE EXCEPTION 'user_not_found';
  END IF;

  -- Ledger row for the debit.
  INSERT INTO tf_transactions (user_id, amount, reason, metadata, balance_after, created_at)
  VALUES (
    p_user_id,
    -v_total_cost,
    'forge_ticket:' || p_tier,
    jsonb_build_object('tier', p_tier, 'quantity', p_quantity, 'unitPrice', p_unit_price),
    v_new_balance,
    p_now
  );

  -- Upsert inventory. Row-locks the existing row (if any) via the
  -- ON CONFLICT path, so concurrent same-tier purchases serialize
  -- on the lock and both deltas land cleanly.
  INSERT INTO forge_tickets (user_id, tier, quantity, updated_at)
  VALUES (p_user_id, p_tier, p_quantity, p_now)
  ON CONFLICT (user_id, tier) DO UPDATE
    SET quantity = forge_tickets.quantity + EXCLUDED.quantity,
        updated_at = EXCLUDED.updated_at
  RETURNING quantity INTO v_new_qty;

  RETURN jsonb_build_object(
    'newBalance', v_new_balance,
    'tier', p_tier,
    'newQuantity', v_new_qty
  );
END;
$$;

COMMENT ON FUNCTION purchase_tickets IS
  'Atomic $TF debit + forge_tickets upsert. Single transaction so concurrent same-tier purchases cannot lose updates. Raises "insufficient $TF" on overdraw via the users.tf_balance CHECK constraint.';

REVOKE EXECUTE ON FUNCTION purchase_tickets FROM PUBLIC, anon, authenticated;

-- =====================================================================
-- 4. consume_tickets RPC — atomic combine-input decrement
-- =====================================================================
--
-- Replaces lib/tickets.ts's read → check → loop-decrement with a
-- single transaction. Takes a JSONB consume map like
-- {"wood": 2, "silver": 1} and decrements each tier with SELECT
-- … FOR UPDATE so concurrent combines can't both pass the
-- "enough?" check on the same row.
--
-- Returns the post-consume inventory snapshot. Raises on
-- insufficient inventory; caller maps to a clean 400 response.

CREATE OR REPLACE FUNCTION consume_tickets(
  p_user_id  UUID,
  p_consume  JSONB,
  p_now      TIMESTAMPTZ DEFAULT NOW()
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_tier   TEXT;
  v_n      INTEGER;
  v_current INTEGER;
  v_result JSONB := '{}'::JSONB;
  v_keys   TEXT[];
BEGIN
  v_keys := ARRAY(SELECT jsonb_object_keys(p_consume));

  -- First pass: lock all involved rows + verify inventory.
  -- Sorting keys keeps the lock acquisition order deterministic
  -- (avoids deadlocks if two combines touch overlapping tier sets).
  FOREACH v_tier IN ARRAY (SELECT array_agg(k ORDER BY k) FROM unnest(v_keys) k)
  LOOP
    v_n := (p_consume->>v_tier)::INTEGER;
    IF v_n IS NULL OR v_n < 0 THEN CONTINUE; END IF;
    IF v_tier NOT IN ('wood', 'bronze', 'silver') THEN
      RAISE EXCEPTION 'invalid_tier';
    END IF;

    SELECT quantity INTO v_current
      FROM forge_tickets
     WHERE user_id = p_user_id AND tier = v_tier
     FOR UPDATE;

    IF COALESCE(v_current, 0) < v_n THEN
      RAISE EXCEPTION 'insufficient_tickets:%', v_tier;
    END IF;
  END LOOP;

  -- Second pass: apply the decrements. Rows are still locked from
  -- the first pass, so this can't race against another combine.
  FOREACH v_tier IN ARRAY (SELECT array_agg(k ORDER BY k) FROM unnest(v_keys) k)
  LOOP
    v_n := (p_consume->>v_tier)::INTEGER;
    IF v_n IS NULL OR v_n <= 0 THEN CONTINUE; END IF;

    UPDATE forge_tickets
       SET quantity = quantity - v_n,
           updated_at = p_now
     WHERE user_id = p_user_id AND tier = v_tier
    RETURNING quantity INTO v_current;

    v_result := v_result || jsonb_build_object(v_tier, v_current);
  END LOOP;

  RETURN v_result;
END;
$$;

COMMENT ON FUNCTION consume_tickets IS
  'Atomic ticket-inventory decrement for Forge combines. Locks rows in sorted-key order to prevent deadlocks across concurrent combines. Raises insufficient_tickets:<tier> if any tier is short.';

REVOKE EXECUTE ON FUNCTION consume_tickets FROM PUBLIC, anon, authenticated;
