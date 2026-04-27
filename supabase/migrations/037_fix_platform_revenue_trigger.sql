-- ============================================================
-- 037 — Fix update_platform_revenue trigger (WHERE clause)
-- ============================================================
-- Migration 036 introduced update_platform_revenue() with an UPDATE
-- statement that had no WHERE clause. Supabase enforces a safe-
-- updates guard ("UPDATE requires a WHERE clause") which blocks the
-- trigger and aborts every marketplace trade with the same error
-- the user sees in the UI banner.
--
-- The same pattern bit prize_pool first — see migration 007. This
-- migration is the platform_revenue equivalent.
--
-- CREATE OR REPLACE means existing deployments get the fix in place
-- without dropping/re-creating the trigger or losing accumulated
-- totals. Re-running on a fresh DB is a no-op (migration 036 now
-- ships the corrected version inline).

CREATE OR REPLACE FUNCTION update_platform_revenue()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE platform_revenue
  SET total_amount = total_amount + (NEW.platform_fee - NEW.prize_pool_contribution),
      updated_at = NOW()
  WHERE id = (SELECT id FROM platform_revenue LIMIT 1);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
