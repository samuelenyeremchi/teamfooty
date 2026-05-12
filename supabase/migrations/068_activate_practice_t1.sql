-- Migration 068: Activate the pre-WC '26 Practice T1 run.
--
-- The practice-tournament cron is a no-op until a row with
-- is_active=TRUE exists in practice_runs. This migration upserts
-- the T1 row so the cron starts ticking on its next schedule. The
-- migration is idempotent — re-running flips is_active back ON if
-- an operator paused the run.
--
-- T1 schedule (mirrors PRACTICE_T1_SCHEDULE in src/data/wc26-real-draw.ts):
--   started_at   2026-05-16 12:00 UTC — MD1 first kickoff window
--   ends_at      2026-05-24 21:00 UTC — Final kickoff
--   matchday N kickoff = started_at + (N-1) days, kickoff hour per
--   the template. Cron reads started_at + adds (matchday-1) days to
--   resolve each matchday's calendar date.
--
-- last_advanced_matchday = 0 starts before MD1 so the first cron
-- tick after lock_at (= 11:00 UTC) fires MD1. The watermark is
-- bumped atomically per-tick with a .lt guard against rollback.
--
-- T2 will land via a future admin route (or another migration) that
-- (a) sets is_active=FALSE on this row, (b) inserts a fresh row
-- with started_at shifted to the T2 anchor. Between T1 and T2 the
-- operator wipes match_scores / practice_matches / competition_picks
-- / etc. via the existing reset flow.
--
-- Apply manually in the Supabase SQL editor. Idempotent.

-- Deactivate any other active runs so the unique-active partial index
-- holds (migration 056 added an index ON practice_runs(is_active) WHERE
-- is_active = TRUE).
UPDATE practice_runs
   SET is_active = FALSE
 WHERE is_active = TRUE
   AND label <> 'Pre-WC 2026 Practice T1';

INSERT INTO practice_runs (
  label,
  comp_id_prefix,
  is_active,
  started_at,
  ends_at,
  simulated_matchday_map,
  last_advanced_matchday
)
VALUES (
  'Pre-WC 2026 Practice T1',
  'wc2026',
  TRUE,
  TIMESTAMPTZ '2026-05-16 12:00:00+00',
  TIMESTAMPTZ '2026-05-24 21:00:00+00',
  '{}'::JSONB,                              -- map unused in the post-LvtjX engine
  0                                          -- start before MD1; first tick fires it
)
ON CONFLICT DO NOTHING;

-- If the row already existed (operator re-applies this migration),
-- make sure it's flipped active.
UPDATE practice_runs
   SET is_active = TRUE,
       started_at = COALESCE(started_at, TIMESTAMPTZ '2026-05-16 12:00:00+00'),
       ends_at    = COALESCE(ends_at,    TIMESTAMPTZ '2026-05-24 21:00:00+00')
 WHERE label = 'Pre-WC 2026 Practice T1';
