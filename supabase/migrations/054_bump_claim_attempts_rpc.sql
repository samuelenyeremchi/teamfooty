-- Migration 054: bump_claim_attempts(id, last_error) RPC
--
-- The payout worker calls this when a pool.claim() reverts so the
-- prize_distributions row reflects the retry count. Done as an RPC
-- rather than a read-then-write because the worker drains rows
-- concurrently; an atomic increment is the only race-free option.
--
-- Apply manually in the Supabase SQL editor.

CREATE OR REPLACE FUNCTION bump_claim_attempts(
  p_id          uuid,
  p_last_error  text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  UPDATE prize_distributions
     SET claim_attempts = COALESCE(claim_attempts, 0) + 1,
         last_claim_error = LEFT(COALESCE(p_last_error, ''), 500)
   WHERE id = p_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION bump_claim_attempts FROM PUBLIC;
GRANT EXECUTE ON FUNCTION bump_claim_attempts TO service_role;
