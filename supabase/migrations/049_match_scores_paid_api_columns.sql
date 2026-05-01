-- Migration 049: paid-API stat columns on match_scores
--
-- The 6-comp pivot's scorers (Cristiano's, Luka's, Ngolo's, Thibaut's
-- via clean-sheet, etc.) consume stats that aren't in the free
-- football-data.org tier. RawMatchStats was extended in Phase 2
-- (src/lib/scoring.ts) with six new fields; this migration mirrors
-- those columns onto match_scores so the pipeline can persist them
-- once paid API is wired.
--
-- All fields default to 0 — free-tier matches leave them at 0, and
-- the corresponding stat-comp scorers produce 0 points until paid
-- data lands. No behavior change to existing users / queries.
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'match_scores' AND column_name = 'goals_in_box'
  ) THEN
    ALTER TABLE match_scores
      ADD COLUMN goals_in_box INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN goals_outside_box INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN freekick_goals INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN penalty_goals INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN big_chances_created INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN goal_line_clearances INTEGER NOT NULL DEFAULT 0;
  END IF;
END $$;

COMMENT ON COLUMN match_scores.goals_in_box IS
  'Goals from inside the box. Cristiano''s Verdict: 3 pts each. Paid-API only — 0 on free-tier matches.';
COMMENT ON COLUMN match_scores.goals_outside_box IS
  'Goals from outside the box. Cristiano''s Verdict: 4 pts each. Paid-API only.';
COMMENT ON COLUMN match_scores.freekick_goals IS
  'Free-kick goals (subset of goals). Cristiano''s Verdict: 5 pts each. Paid-API only.';
COMMENT ON COLUMN match_scores.penalty_goals IS
  'Penalty goals (subset of goals). Cristiano''s Verdict: 2 pts each. Paid-API only.';
COMMENT ON COLUMN match_scores.big_chances_created IS
  'Big chances created (separate from chances_created). Luka''s Lenses: 5 pts each. Paid-API only.';
COMMENT ON COLUMN match_scores.goal_line_clearances IS
  'Clearances made on the goal-line (subset of clearances). Ngolo''s Shield: 3 pts each. Paid-API only.';
