-- Migration 056: practice tournament infrastructure
--
-- Onboarding tool — a 10-day fully-synthetic tournament that runs
-- before the real WC 2026 kicks off. Same comp engine, same scoring
-- rules, same UX shell; the difference is the match-data source
-- (mock-tournament.ts generates synthetic results instead of pulling
-- from API-Football/FBref). Lets users learn the game loop end-to-end
-- before real stakes start.
--
-- Schedule (compressed): MD1, MD2, MD3, gap, R32, R16, QF, SF, gap, F.
-- 10 real days total. Reset routine fires when FIFA's 26-final lists
-- drop (June 4, 2026) — wipes practice state, swaps player pool, and
-- the cron switches from synthetic-data mode to live API mode.
--
-- Schema additions:
--   1. competitions.is_practice — boolean flag distinguishing the
--      practice instance of each comp from the real WC instance.
--      Both share the comp metadata (name, scoring rules) but live
--      as separate competition rows so leaderboards / picks /
--      settlements don't cross-contaminate.
--   2. practice_runs — one row per practice cycle. Tracks the
--      current simulated matchday + the wall-clock schedule mapping
--      simulated days to real dates. Lets the cron advance one
--      matchday per real day without state living in code.
--   3. users.is_bot — flags AI-managed accounts that fill the
--      leaderboard during practice. Bots claim packs, run Lineup
--      Fill, and never trade. Lets the practice tourney feel
--      populated even with low real-user counts.
--
-- Apply manually in the Supabase SQL editor.

-- ---------------- competitions.is_practice ----------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'competitions' AND column_name = 'is_practice'
  ) THEN
    ALTER TABLE competitions
      ADD COLUMN is_practice BOOLEAN NOT NULL DEFAULT FALSE;
  END IF;
END $$;

COMMENT ON COLUMN competitions.is_practice IS
  'TRUE for the pre-WC practice instance of a comp; FALSE for the real WC instance. Both share name/scoring, but separate rows isolate leaderboards/picks/settlements.';

-- ---------------- practice_runs ----------------
--
-- One row per practice tournament cycle. We expect exactly one row
-- with `is_active = TRUE` at any time; subsequent practice cycles
-- (post-WC, future tournaments) deactivate the prior and insert a
-- new one. The `simulated_matchday_map` JSONB column maps simulated
-- matchday integers (1–8) to wall-clock UTC timestamps so the cron
-- knows when each round should fire.

CREATE TABLE IF NOT EXISTS practice_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  /** Human-readable label for the run, e.g. "Pre-WC 2026 Practice". */
  label TEXT NOT NULL,
  /** Practice tourney runs against a single competition family
   *  (e.g. wc2026). Stat-comp ids derived from this prefix. */
  comp_id_prefix TEXT NOT NULL,
  /** TRUE iff this is the active practice run. Only one is active
   *  at a time; the cron filters on this flag. */
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  /** UTC start timestamp — when the practice tourney went live to
   *  users. The cron uses this + simulated_matchday_map to compute
   *  which simulated matchday should be running NOW. */
  started_at TIMESTAMPTZ,
  /** UTC end timestamp — when the reset fires. */
  ends_at TIMESTAMPTZ,
  /** JSONB mapping simulated matchday (1-8) to wall-clock UTC time.
   *  Example for a 10-day window starting 2026-06-01:
   *    {
   *      "1": "2026-06-01T18:00:00Z",
   *      "2": "2026-06-02T18:00:00Z",
   *      "3": "2026-06-03T18:00:00Z",
   *      "4": "2026-06-05T18:00:00Z",
   *      "5": "2026-06-06T18:00:00Z",
   *      "6": "2026-06-07T18:00:00Z",
   *      "7": "2026-06-08T18:00:00Z",
   *      "8": "2026-06-10T18:00:00Z"
   *    }
   *  Day 4 + day 9 are gap days (no simulated matchday).
   */
  simulated_matchday_map JSONB NOT NULL,
  /** Highest simulated matchday already advanced. Cron compares
   *  against the map to decide whether to fire the next round. */
  last_advanced_matchday INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_practice_runs_active
  ON practice_runs (is_active) WHERE is_active = TRUE;

COMMENT ON TABLE practice_runs IS
  'Pre-WC practice tournament cycles. One active row at a time. Cron advances synthetic matchdays per the schedule map.';

-- ---------------- users.is_bot ----------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'is_bot'
  ) THEN
    ALTER TABLE users
      ADD COLUMN is_bot BOOLEAN NOT NULL DEFAULT FALSE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_is_bot ON users (is_bot) WHERE is_bot = TRUE;

COMMENT ON COLUMN users.is_bot IS
  'TRUE for AI-managed practice/WC bots. Bots claim packs, run Lineup Fill, never trade. Used to populate the leaderboard during practice + smooth cold-start in real WC.';
