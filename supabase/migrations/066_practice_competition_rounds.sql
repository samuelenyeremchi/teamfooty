-- Migration 066: Practice tournament competition_rounds + is_practice
-- flag.
--
-- The WC '26-shaped practice tournament has 9 matchdays (MD1-MD3
-- group, R32 / R16 / QF / SF / 3rd / F knockouts). Each is a
-- pickable round in its own right — users lock picks per matchday
-- the same way they will during the real WC.
--
-- Two adjacent migrations cover the practice cadence:
--   * 064 — practice_matches (per-fixture metadata)
--   * 066 — practice competition_rounds (per-round lock cadence,
--           this migration)
--
-- Practice round semantics:
--   * is_practice = TRUE distinguishes these from the 8 real WC
--     rounds. listRounds() (src/lib/competition-rounds.ts) filters
--     is_practice=false so the leaderboard round selector and the
--     /api/picks flow stay clean. Practice points still roll into
--     the "Overall" leaderboard tab — that view sums across all
--     rounds when no roundId is passed.
--   * round_number = 1000 + matchday (1001 = MD1 … 1009 = F) so
--     they sort after the 8 real WC rounds in ORDER BY round_number
--     and the round-label "3rd place playoff" gets matchday 8 with
--     "Final" at matchday 9 — matching the practice engine model.
--   * lock_at = first kickoff window of the matchday minus 1h, per
--     PRACTICE_T1_SCHEDULE in src/data/wc26-real-draw.ts.
--
-- T1 dates are seeded below. T2 reuses the same row IDs; an admin
-- route (/api/admin/start-practice-t2) rewrites the timestamps when
-- the operator triggers T2 after the DB reset.
--
-- Apply manually in the Supabase SQL editor. Idempotent.

-- ---- (1) is_practice column ---------------------------------------

ALTER TABLE competition_rounds
  ADD COLUMN IF NOT EXISTS is_practice BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_competition_rounds_is_practice
  ON competition_rounds (competition_id, is_practice);

COMMENT ON COLUMN competition_rounds.is_practice IS
  'TRUE for pre-WC practice tournament rounds (T1 + T2 reuse the same row IDs across runs; an admin route updates timestamps between runs). FALSE for the 8 real WC rounds.';

-- ---- (2) Seed 9 practice rounds × 6 active comps = 54 rows -------
--
-- The practice schedule below mirrors PRACTICE_T1_SCHEDULE in
-- src/data/wc26-real-draw.ts. Keep both in sync — the engine uses
-- the TS source for kickoff distribution within a matchday, the
-- DB uses these lock_at values as the picks-API gate.

INSERT INTO competition_rounds
  (id, competition_id, round_label, round_number, stage, first_kickoff_at, lock_at, is_practice)
SELECT
  c.id || '-practice-' || r.label_lower AS id,
  c.id                                  AS competition_id,
  r.label                               AS round_label,
  r.round_number                        AS round_number,
  r.stage                               AS stage,
  r.first_kickoff_at                    AS first_kickoff_at,
  r.first_kickoff_at - INTERVAL '1 hour' AS lock_at,
  TRUE                                  AS is_practice
FROM competitions c
CROSS JOIN (
  VALUES
    -- Group stage: 4 windows per day (12:00 / 15:00 / 18:00 / 21:00).
    -- first_kickoff_at = window 1 of the day.
    ('MD1', 'md1', 1001, 'group',    TIMESTAMPTZ '2026-05-16 12:00:00+00'),
    ('MD2', 'md2', 1002, 'group',    TIMESTAMPTZ '2026-05-17 12:00:00+00'),
    ('MD3', 'md3', 1003, 'group',    TIMESTAMPTZ '2026-05-18 12:00:00+00'),
    -- Knockouts: 4 windows for R32, 4 for R16, 4 for QF, 2 for SF
    -- (18:00 / 21:00), single 18:00 window for 3rd-place + Final.
    ('R32', 'r32', 1004, 'knockout', TIMESTAMPTZ '2026-05-19 12:00:00+00'),
    ('R16', 'r16', 1005, 'knockout', TIMESTAMPTZ '2026-05-20 12:00:00+00'),
    ('QF',  'qf',  1006, 'knockout', TIMESTAMPTZ '2026-05-21 12:00:00+00'),
    ('SF',  'sf',  1007, 'knockout', TIMESTAMPTZ '2026-05-22 18:00:00+00'),
    ('3rd', '3rd', 1008, 'knockout', TIMESTAMPTZ '2026-05-23 18:00:00+00'),
    ('F',   'f',   1009, 'knockout', TIMESTAMPTZ '2026-05-24 18:00:00+00')
) AS r(label, label_lower, round_number, stage, first_kickoff_at)
WHERE c.id IN (
  'wc2026-vicentes',
  'wc2026-cristianos',
  'wc2026-lionels',
  'wc2026-sergios',
  'wc2026-ngolos',
  'wc2026-thibauts'
)
ON CONFLICT (id) DO NOTHING;
