-- Migration 023: one-time Season Zero faucet
--
-- Day 1 moved the faucet to "once per user, forever" at the application layer.
-- That check was vulnerable to a TOCTOU race: two concurrent POSTs could both
-- observe zero prior claims, both credit $100, both insert a faucet transaction.
--
-- This migration enforces one-time-ness at the database layer via a unique
-- partial index and exposes an atomic RPC so route code doesn't have to
-- juggle consistency between the balance update and the transaction row.
--
-- Apply manually in the Supabase SQL editor (see SPRINT_PLAN.md Day 2).

-- 1. Unique partial index — one faucet row per user, period.
--    Uses IF NOT EXISTS so re-running the migration is safe.
CREATE UNIQUE INDEX IF NOT EXISTS idx_balance_transactions_faucet_unique
  ON balance_transactions(user_id)
  WHERE type = 'faucet';

-- 2. Atomic RPC: insert the transaction and increment the balance in a single
--    transaction. If the unique index blocks the insert (someone already
--    claimed), return { success: false, code: 'ALREADY_CLAIMED' }. If the user
--    doesn't exist, return { success: false, code: 'USER_NOT_FOUND' }.
--
--    Callers:
--      SELECT claim_season_zero_faucet(
--        p_user_id := '...'::uuid,
--        p_amount := 100,
--        p_description := 'Season Zero one-time $100 faucet'
--      );
CREATE OR REPLACE FUNCTION claim_season_zero_faucet(
  p_user_id UUID,
  p_amount NUMERIC,
  p_description TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_new_balance NUMERIC;
BEGIN
  -- Record the faucet transaction. Unique partial index raises 23505
  -- (unique_violation) on a second attempt.
  INSERT INTO balance_transactions (user_id, type, amount, description)
  VALUES (p_user_id, 'faucet', p_amount, p_description);

  -- Increment the user's balance. Returns NULL if the user doesn't exist,
  -- in which case we roll back by raising an exception the caller can catch.
  UPDATE users
     SET balance = COALESCE(balance, 0) + p_amount
   WHERE id = p_user_id
  RETURNING balance INTO v_new_balance;

  IF v_new_balance IS NULL THEN
    RAISE EXCEPTION 'User not found' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'balance', v_new_balance
  );
EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ALREADY_CLAIMED'
    );
  WHEN SQLSTATE 'P0002' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'USER_NOT_FOUND'
    );
END;
$$;

-- 3. Make sure the anon + authenticated roles can invoke the function.
GRANT EXECUTE ON FUNCTION claim_season_zero_faucet(UUID, NUMERIC, TEXT) TO anon, authenticated, service_role;

COMMENT ON FUNCTION claim_season_zero_faucet IS
  'Atomic one-time faucet claim for Season Zero (WC 2026). Returns { success, balance } or { success: false, code }.';
