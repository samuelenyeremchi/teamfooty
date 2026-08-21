-- Migration 078: retire the practice tournament
--
-- The practice tournament was a simulated World Cup: a ~700-line
-- engine that generated fixtures, scores and injuries on a cron, bot
-- accounts to populate the leaderboard, and a parallel set of
-- competition rounds so the picks UI could be exercised before the
-- real thing started.
--
-- It did its job. The World Cup it was rehearsing for has been played,
-- and the game it now rehearses is a five-league club season with no
-- groups, no bracket and no 48-team draw. Every row it produced
-- describes a tournament that will not happen.
--
-- ── What goes ──
--
--   practice_runs        the run registry, and the flag every round
--                        query used to branch on
--   practice_matches     simulated fixtures and results
--   competition_rounds   the parallel round set (is_practice = TRUE)
--   users.is_bot         accounts spawned to fill the leaderboard
--
-- Bot USERS are deleted, not just unflagged. They hold cards and squad
-- rows, and leaving them in place means a live leaderboard populated by
-- accounts nobody controls, holding supply that real buyers cannot
-- reach. Their cards go with them via the existing cascades.
--
-- ── What stays ──
--
-- `tournament_state` survives. It is not practice-specific — it tracks
-- the phase of whatever competition is running, and the S26/27 comps
-- use it.
--
-- Apply manually in the Supabase SQL editor, after 077.
--
-- ⚠ Destructive. Snapshot first if there is anything in the practice
-- history worth keeping — this drops the tables outright.

-- =====================================================================
-- 1. Bot accounts
-- =====================================================================
--
-- Before the tables that identify them go.

DO $$
DECLARE
  v_bots INTEGER := 0;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'is_bot'
  ) THEN
    SELECT COUNT(*) INTO v_bots FROM users WHERE is_bot = TRUE;

    -- Cards, squads, picks, scores and notifications all reference
    -- users with ON DELETE CASCADE, so this is one statement rather
    -- than a sweep. Anything that does NOT cascade would fail loudly
    -- here, which is the outcome we want — a silent orphan is worse.
    DELETE FROM users WHERE is_bot = TRUE;

    RAISE NOTICE 'Deleted % bot account(s)', v_bots;

    ALTER TABLE users DROP COLUMN is_bot;
  END IF;
END $$;

-- =====================================================================
-- 2. Practice rounds
-- =====================================================================
--
-- Deleted before the column that identifies them. Picks and scores
-- against these rounds cascade from competition_rounds.

DO $$
DECLARE
  v_rounds INTEGER := 0;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'competition_rounds' AND column_name = 'is_practice'
  ) THEN
    SELECT COUNT(*) INTO v_rounds FROM competition_rounds WHERE is_practice = TRUE;
    DELETE FROM competition_rounds WHERE is_practice = TRUE;
    RAISE NOTICE 'Deleted % practice round(s)', v_rounds;

    ALTER TABLE competition_rounds DROP COLUMN is_practice;
  END IF;
END $$;

-- =====================================================================
-- 3. The practice tables
-- =====================================================================

DROP TABLE IF EXISTS practice_matches CASCADE;
DROP TABLE IF EXISTS practice_runs CASCADE;

-- =====================================================================
-- 4. WC-era competitions
-- =====================================================================
--
-- 072 deactivated these. Their rounds and scores are the only record
-- of the pre-rebuild game, so they stay — deleting the competitions
-- would cascade that history away for no gain. Restated here so the
-- next person reading this file doesn't go looking for them.

COMMENT ON TABLE competitions IS
  'Competition registry. S26/27 runs two lineup comps (Pep''s over the unified top-5 leagues, Carlo''s over the UCL) plus four league-scoped stat comps. wc2026-* rows are retained, inactive, for their history. The practice competitions are gone (078).';

-- =====================================================================
-- 5. Round stages
-- =====================================================================
--
-- With the practice rounds gone, 'group' has no live users: the S26/27
-- comps are 'league' and 'knockout'. It stays in the CHECK for the
-- retired WC rows, which are still on it.

COMMENT ON COLUMN competition_rounds.stage IS
  'league | knockout for S26/27. "group" survives only on the retired wc2026-* rows.';
