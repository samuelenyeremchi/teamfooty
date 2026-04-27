-- ============================================================
-- 036 — Platform revenue running total + backfill from history
-- ============================================================
-- Mirrors the existing `prize_pool` running total, but for the OTHER
-- half of the 5% marketplace fee — the platform-revenue share.
--
-- Why a separate table instead of just SUM()ing trades on read:
--   1. /api/marketplace is hot path; cheap point-read beats GROUP-BY.
--   2. Atomic AFTER-INSERT trigger keeps the running total in lock-
--      step with prize_pool's, so a single trade's fee accounting is
--      always coherent across both surfaces.
--   3. Future-proofs distribution mechanics — admin can withdraw
--      cumulative-vs-paid like the prize pool does.
--
-- The platform share per trade is `platform_fee - prize_pool_contribution`,
-- already computed inside the existing buy_card / fill_open_offer RPCs.
-- We don't add a new column — just derive it inside the trigger.

CREATE TABLE IF NOT EXISTS platform_revenue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  total_amount  NUMERIC(12,2) DEFAULT 0,
  total_paid    NUMERIC(12,2) DEFAULT 0,    -- cumulative withdrawals (operational + payroll)
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- Single-row pattern, same as prize_pool. Insert the row only on a fresh
-- DB so re-running the migration doesn't double up.
INSERT INTO platform_revenue (total_amount)
SELECT 0
WHERE NOT EXISTS (SELECT 1 FROM platform_revenue);

-- Backfill from existing trades. The platform share is what's left of
-- platform_fee after prize_pool_contribution is subtracted. WHERE
-- clause is required by Supabase's safe-updates guard.
UPDATE platform_revenue
SET total_amount = COALESCE((
      SELECT SUM(t.platform_fee - t.prize_pool_contribution)
      FROM trades t
    ), 0),
    updated_at = NOW()
WHERE id = (SELECT id FROM platform_revenue LIMIT 1);

-- Auto-update on every new trade. Mirrors update_prize_pool exactly,
-- including the WHERE clause that satisfies Supabase's safe-updates
-- guard (see migration 007 — this exact bug bit prize_pool first).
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

DROP TRIGGER IF EXISTS trade_updates_platform_revenue ON trades;
CREATE TRIGGER trade_updates_platform_revenue
  AFTER INSERT ON trades
  FOR EACH ROW EXECUTE FUNCTION update_platform_revenue();

-- RLS — same posture as prize_pool: anon can read totals, only the
-- service role mutates. The DB trigger executes under elevated
-- privileges so the running total still updates regardless of RLS.
ALTER TABLE platform_revenue ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS platform_revenue_select ON platform_revenue;
CREATE POLICY platform_revenue_select
  ON platform_revenue FOR SELECT
  USING (true);

-- No INSERT/UPDATE/DELETE policies → blocked for everyone except
-- service-role, which bypasses RLS by design.
