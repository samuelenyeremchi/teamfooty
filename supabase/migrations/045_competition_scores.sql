-- Migration 045: competition_scores — per-user, per-comp, per-round scores
--
-- Replaces the legacy approach of stuffing per-comp totals on the
-- users table (group_stage_points, knockout_points, etc.). One row per
-- (user × competition × round) cleanly scales to N comps without
-- column ballooning.
--
-- Hot read paths:
--   * Leaderboard: top-N for (competition_id, round_id) — primary index
--     supports this directly.
--   * Personal: "my scores in this comp across rounds" — secondary
--     index on (user_id, competition_id) with round_id as range.
--   * Cumulative: SUM(points) WHERE competition_id = X AND user_id = Y.
--     Computed at read time during WC (8 rounds max — cheap aggregation).
--     Materialize at S26/27 if the row count grows.
--
-- Writes:
--   * Scoring pipeline writes one row per (user, comp, round) at end
--     of each round. Idempotent — re-running with same input replaces
--     the existing row via INSERT ... ON CONFLICT DO UPDATE.
--   * Rank is computed at settlement and written separately by the
--     settlement engine; the pipeline doesn't touch it.
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS competition_scores (
  competition_id TEXT NOT NULL REFERENCES competitions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  round_id TEXT NOT NULL REFERENCES competition_rounds(id) ON DELETE CASCADE,
  points NUMERIC(10,1) NOT NULL DEFAULT 0,
  rank INTEGER,                                  -- Computed at settlement; nullable until then
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (competition_id, user_id, round_id)
);

-- Leaderboard hot path: rank by points DESC for a (comp, round). The
-- pipeline reads this index when computing rank at settlement, and
-- the leaderboard API reads it for every page request.
CREATE INDEX IF NOT EXISTS idx_competition_scores_leaderboard
  ON competition_scores (competition_id, round_id, points DESC);

-- User-side: "my scores in this comp across all rounds". Drives the
-- Profile Earnings sub-section + the Team page's per-round logs chart.
CREATE INDEX IF NOT EXISTS idx_competition_scores_user_comp
  ON competition_scores (user_id, competition_id);

COMMENT ON TABLE competition_scores IS
  'Per-user, per-comp, per-round scores. Pipeline writes at end of each round; settlement writes rank.';
COMMENT ON COLUMN competition_scores.rank IS
  'Computed at end-of-round settlement. NULL until then.';

-- ---- RLS ----
--
-- Read: anyone can read scores (leaderboards are public).
-- Write: service role only (pipeline + settlement).

ALTER TABLE competition_scores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "competition_scores_read_public" ON competition_scores;
CREATE POLICY "competition_scores_read_public"
  ON competition_scores FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "competition_scores_service_write" ON competition_scores;
CREATE POLICY "competition_scores_service_write"
  ON competition_scores FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);
