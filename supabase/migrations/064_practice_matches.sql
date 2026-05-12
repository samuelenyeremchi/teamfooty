-- Migration 064: practice_matches — match-level metadata for the
-- WC '26-shaped practice tournament.
--
-- The cron simulates 9 matchdays compressed into 9 calendar days
-- (MD1-MD3 group stage, MD4-MD9 knockouts including a 3rd-place
-- playoff). Per-player stats land in match_scores; match-level
-- metadata (kickoff, goals, status, group/knockout context) lives
-- here so the Fixtures > Matches + Standings + Knockout-bracket
-- tabs can render practice content the same way they'll render
-- real WC data on June 11.
--
-- One row per fixture. id is deterministic on (matchday, home,
-- away) so cron re-runs upsert cleanly. group_letter is set only
-- for the 72 group-stage matches; knockout_stage is set only for
-- knockouts (so the standings query can scope by group while the
-- bracket query scopes by stage without a join).
--
-- This table holds practice data only — the DB reset between T1
-- and T2 wipes it. The real WC engine pulls from API-Football and
-- doesn't write here; the fixtures page consumes both via a union
-- in /api/tournament.
--
-- Apply manually in the Supabase SQL editor.

CREATE TABLE IF NOT EXISTS practice_matches (
  id                   TEXT PRIMARY KEY,
  /** 1..9. 1-3 = group stage, 4-9 = knockouts (R32, R16, QF, SF,
   *  3rd place, Final in order). */
  matchday             INTEGER NOT NULL,
  /** 'group' | 'knockout' — quick filter for the standings query
   *  (group only) vs the bracket query (knockout only). */
  stage                TEXT NOT NULL,
  /** 'R32' | 'R16' | 'QF' | 'SF' | '3rd' | 'F' for stage='knockout';
   *  NULL for group matches. */
  knockout_stage       TEXT,
  /** 'A'..'L' for stage='group'; NULL for knockouts. */
  group_letter         TEXT,
  /** FIFA TLA (ARG, BRA, ENG…). Translation layer via API_TEAM_MAP
   *  in src/data/wc26-real-draw.ts; flag rendering via fifa-codes.ts. */
  home_code            TEXT NOT NULL,
  away_code            TEXT NOT NULL,
  /** Goals scored. NULL until the match advances to status='ft'.
   *  In normal time only — penalty shootouts go in the *_shootout_*
   *  columns. */
  home_goals           INTEGER,
  away_goals           INTEGER,
  /** Penalty-shootout score, only populated when a knockout match
   *  ends level after 120 min. NULL otherwise. */
  home_shootout_score  INTEGER,
  away_shootout_score  INTEGER,
  /** 'scheduled' | 'live' | 'ht' | 'ft'. Practice cron flips
   *  scheduled → ft directly (no live simulation). The column
   *  exists so the live-fixtures endpoint stays well-formed. */
  status               TEXT NOT NULL DEFAULT 'scheduled',
  /** Real kickoff timestamp (UTC). The Fixtures > Matches tab
   *  groups by date and sorts within day by this column. */
  kickoff_utc          TIMESTAMPTZ NOT NULL,
  /** UTC calendar day of kickoff. Denormalised from kickoff_utc
   *  for cheap GROUP BY in the matches tab. */
  match_date           DATE NOT NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Hot read paths:
--   matches tab — list ordered by kickoff
--   standings   — group-stage rows only, joined to compute table
--   bracket     — knockout rows only, joined to render tree
CREATE INDEX IF NOT EXISTS idx_practice_matches_kickoff
  ON practice_matches (kickoff_utc);

CREATE INDEX IF NOT EXISTS idx_practice_matches_matchday
  ON practice_matches (matchday);

CREATE INDEX IF NOT EXISTS idx_practice_matches_group
  ON practice_matches (group_letter)
  WHERE group_letter IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_practice_matches_stage
  ON practice_matches (stage);

-- Constraint sanity: every group match must have a group letter;
-- every knockout match must have a knockout_stage.
ALTER TABLE practice_matches
  DROP CONSTRAINT IF EXISTS practice_matches_stage_metadata_chk;
ALTER TABLE practice_matches
  ADD CONSTRAINT practice_matches_stage_metadata_chk CHECK (
    (stage = 'group'    AND group_letter IS NOT NULL AND knockout_stage IS NULL)
    OR
    (stage = 'knockout' AND group_letter IS NULL     AND knockout_stage IS NOT NULL)
  );

-- ---- updated_at auto-bump on upsert -------------------------------
--
-- Cron upserts on cron-tick and again when scores land. The
-- updated_at column tracks the latest write so leaderboard /
-- live-fixtures consumers can detect change without polling
-- every row.

CREATE OR REPLACE FUNCTION practice_matches_set_updated_at()
  RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS practice_matches_updated_at ON practice_matches;
CREATE TRIGGER practice_matches_updated_at
  BEFORE UPDATE ON practice_matches
  FOR EACH ROW EXECUTE FUNCTION practice_matches_set_updated_at();

-- ---- RLS ----------------------------------------------------------
--
-- Read: public (the /fixtures page renders for anon users too,
-- so they can see the practice tournament running before signup).
-- Write: service role only (cron + admin reset endpoints).

ALTER TABLE practice_matches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "practice_matches_read_public" ON practice_matches;
CREATE POLICY "practice_matches_read_public"
  ON practice_matches FOR SELECT
  TO authenticated, anon
  USING (true);

DROP POLICY IF EXISTS "practice_matches_service_write" ON practice_matches;
CREATE POLICY "practice_matches_service_write"
  ON practice_matches FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

COMMENT ON TABLE practice_matches IS
  'Per-fixture metadata for the WC ''26-shaped practice tournament. Wipe between T1/T2 runs. Real WC fixtures live in their own pipeline; the /api/tournament endpoint unions both for the Fixtures page.';
