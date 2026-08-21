-- Migration 072: reseed competitions for the 2026/27 club season
--
-- Replaces the WC2026 competition set with the S26/27 lineup:
--
--   s2627-peps        Pep's Madness      domestic   (top 5 leagues, unified)
--   s2627-carlos      Carlo's Stoicism   continental (UEFA Champions League)
--   s2627-cristianos  Cristiano's Verdict stat, league-scoped
--   s2627-lionels     Lionel's Needle     stat, league-scoped
--   s2627-ngolos      Ngolo's Shield      stat, league-scoped
--   s2627-thibauts    Thibaut's Wall      stat, league-scoped (GK)
--
-- Parked (rows present, is_active = FALSE) so ids and names survive
-- for a cheap revival: s2627-sergios, s2627-lukas, s2627-juninhos.
--
-- The top 5 leagues are ONE competition, not five. `participating_clubs`
-- carries every club across all five, so eligibility is a single
-- membership test and the leaderboard is a single table.
--
-- `participating_clubs` is seeded empty here and populated by the
-- roster ingest — the club list isn't known until the season's squads
-- are pulled. isCardEligibleIn() treats an empty list on a
-- domestic/continental comp as a setup error rather than "everyone
-- eligible", so nothing scores until ingest fills it in. That is
-- deliberate: silently scoring every player would be worse than
-- visibly scoring none.
--
-- Apply manually in the Supabase SQL editor, after 071.

-- =====================================================================
-- 1. Retire the WC competitions
-- =====================================================================
--
-- Deactivated rather than deleted: competition_scores, competition_rounds
-- and squads all carry competition_id foreign keys, and dropping the
-- rows would cascade away the WC's history.

UPDATE competitions
   SET is_active = FALSE
 WHERE id LIKE 'wc2026-%';

-- =====================================================================
-- 2. Seed the S26/27 competitions
-- =====================================================================

INSERT INTO competitions (id, name, type, season_id, participating_clubs, is_public, is_active, phase)
VALUES
  ('s2627-peps',       'Pep''s Madness',       'domestic',    's2627', '[]'::jsonb, TRUE, TRUE,  'pre-start'),
  ('s2627-carlos',     'Carlo''s Stoicism',    'continental', 's2627', '[]'::jsonb, TRUE, TRUE,  'pre-start'),
  ('s2627-cristianos', 'Cristiano''s Verdict', 'domestic',    's2627', '[]'::jsonb, TRUE, TRUE,  'pre-start'),
  ('s2627-lionels',    'Lionel''s Needle',     'domestic',    's2627', '[]'::jsonb, TRUE, TRUE,  'pre-start'),
  ('s2627-ngolos',     'Ngolo''s Shield',      'domestic',    's2627', '[]'::jsonb, TRUE, TRUE,  'pre-start'),
  ('s2627-thibauts',   'Thibaut''s Wall',      'domestic',    's2627', '[]'::jsonb, TRUE, TRUE,  'pre-start'),
  -- Parked
  ('s2627-sergios',    'Sergio''s Gamble',     'domestic',    's2627', '[]'::jsonb, TRUE, FALSE, 'pre-start'),
  ('s2627-lukas',      'Luka''s Lenses',       'domestic',    's2627', '[]'::jsonb, TRUE, FALSE, 'pre-start'),
  ('s2627-juninhos',   'Juninho''s Gambit',    'domestic',    's2627', '[]'::jsonb, TRUE, FALSE, 'pre-start')
ON CONFLICT (id) DO UPDATE
  SET name               = EXCLUDED.name,
      type               = EXCLUDED.type,
      season_id          = EXCLUDED.season_id,
      is_active          = EXCLUDED.is_active;

COMMENT ON TABLE competitions IS
  'Competition registry. S26/27 runs two lineup comps (Pep''s over the unified top-5 leagues, Carlo''s over the UCL) plus four league-scoped stat comps. participating_clubs is populated by roster ingest.';

-- =====================================================================
-- 3. Round stages
-- =====================================================================
--
-- competition_rounds.stage was CHECK (stage IN ('group','knockout')),
-- which is WC-shaped. A ~38-matchday league has no such split, and the
-- UCL's first phase is a Swiss league phase rather than groups.
--
-- Widen to three values:
--   'league'   — a league or league-phase matchday (no knockout weight)
--   'knockout' — a knockout round
--   'group'    — retained so historical WC rows stay valid
--
-- Per-competition stage weighting lives in getStageWeights() in
-- src/lib/utils.ts; single-stage comps weight both terms at 1.0.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.constraint_column_usage
     WHERE table_name = 'competition_rounds' AND column_name = 'stage'
  ) THEN
    ALTER TABLE competition_rounds DROP CONSTRAINT IF EXISTS competition_rounds_stage_check;
  END IF;
END $$;

ALTER TABLE competition_rounds
  ADD CONSTRAINT competition_rounds_stage_check
  CHECK (stage IN ('league', 'group', 'knockout'));

COMMENT ON COLUMN competition_rounds.stage IS
  'league | group | knockout. "group" is retained only for historical WC rows; new competitions use league or knockout.';

-- The 1..8 round_number ceiling was also WC-shaped. A league season
-- runs to ~38, so the unique index stays but any implicit assumption
-- of 8 rounds is gone. Documented rather than constrained — the real
-- bound is the fixture list.
COMMENT ON COLUMN competition_rounds.round_number IS
  'Monotonic matchday number within a competition. Ranges to ~38 for a league season; no fixed upper bound.';
