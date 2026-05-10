-- Migration 058: extend round-lock notification flags to 6 windows
--
-- Migration 050 added lock_2h_notified_at + lock_1h_notified_at for
-- the original two-threshold push schedule. Spec was widened to fire
-- pushes at 12h, 6h, 3h, 2h, 1h, and 30m before lock_at — so we add
-- the four new idempotency flags here.
--
-- Cron continues to run every 15 minutes; the new 30m window is wide
-- enough (15m ≤ 30m) for that cadence to never miss it. Wider windows
-- are obviously fine.
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'competition_rounds'
       AND column_name = 'lock_12h_notified_at'
  ) THEN
    ALTER TABLE competition_rounds
      ADD COLUMN lock_12h_notified_at TIMESTAMPTZ,
      ADD COLUMN lock_6h_notified_at  TIMESTAMPTZ,
      ADD COLUMN lock_3h_notified_at  TIMESTAMPTZ,
      ADD COLUMN lock_30m_notified_at TIMESTAMPTZ;
  END IF;
END $$;

COMMENT ON COLUMN competition_rounds.lock_12h_notified_at IS
  'Set when the 12h-before-lock push has been dispatched for this round. NULL = un-armed.';
COMMENT ON COLUMN competition_rounds.lock_6h_notified_at IS
  'Set when the 6h-before-lock push has been dispatched for this round. NULL = un-armed.';
COMMENT ON COLUMN competition_rounds.lock_3h_notified_at IS
  'Set when the 3h-before-lock push has been dispatched for this round. NULL = un-armed.';
COMMENT ON COLUMN competition_rounds.lock_30m_notified_at IS
  'Set when the 30m-before-lock push has been dispatched for this round. NULL = un-armed.';

-- Indexes for the cron's hot path — find rounds whose lock_at is
-- within each threshold window but haven't been flagged yet.
CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_12h
  ON competition_rounds (lock_at)
  WHERE lock_12h_notified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_6h
  ON competition_rounds (lock_at)
  WHERE lock_6h_notified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_3h
  ON competition_rounds (lock_at)
  WHERE lock_3h_notified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_30m
  ON competition_rounds (lock_at)
  WHERE lock_30m_notified_at IS NULL;
