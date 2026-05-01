-- Migration 050: round-lock notification idempotency flags
--
-- The round-lock-reminder cron (/api/cron/round-lock-reminders) fires
-- two pushes per round per user — one when lock_at is < 2h away, one
-- when < 1h. Without idempotency, a cron that runs every 15 min would
-- re-send each push 4-8 times.
--
-- These columns mark when the cron has dispatched at each threshold.
-- Cron skips a round whose flag is set; clearing the flag (admin tool)
-- re-arms the alert.
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'competition_rounds'
       AND column_name = 'lock_2h_notified_at'
  ) THEN
    ALTER TABLE competition_rounds
      ADD COLUMN lock_2h_notified_at TIMESTAMPTZ,
      ADD COLUMN lock_1h_notified_at TIMESTAMPTZ;
  END IF;
END $$;

COMMENT ON COLUMN competition_rounds.lock_2h_notified_at IS
  'Set when the 2h-before-lock push has been dispatched for this round. NULL = un-armed.';
COMMENT ON COLUMN competition_rounds.lock_1h_notified_at IS
  'Set when the 1h-before-lock push has been dispatched for this round. NULL = un-armed.';

-- Index for the cron's hot path — find rounds whose lock_at is within
-- the threshold window but haven't been flagged yet.
CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_2h
  ON competition_rounds (lock_at)
  WHERE lock_2h_notified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_competition_rounds_pending_1h
  ON competition_rounds (lock_at)
  WHERE lock_1h_notified_at IS NULL;
