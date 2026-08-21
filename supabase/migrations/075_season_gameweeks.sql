-- Migration 075: season gameweeks — the equalized round calendar
--
-- Pep's Madness and the four stat comps score five leagues as one
-- competition. The five leagues do not share a calendar: different
-- matchday counts, different cup weekends, different winter breaks,
-- and broadcasters moving individual fixtures. "Matchday 12" is five
-- different weekends.
--
-- So a round is no longer a matchday. A round is a GAMEWEEK: a window
-- in which all five leagues play a league matchday. Windows where they
-- don't align are skipped — the competition sits out that week rather
-- than scoring a lopsided one. Over a season that turns ~38 matchdays
-- into roughly 20-25 gameweeks.
--
-- The clustering itself is in src/lib/gameweeks.ts (pure, tested);
-- scripts/seed-competition-rounds.ts runs it against the real fixture
-- list and writes these tables.
--
-- ── Why the fixture map has to be persisted ──
--
-- Under the old model the scorer could derive a round from a match:
-- round number == matchday number. That is no longer true — gameweek 7
-- may be La Liga's MD9 and the Bundesliga's MD8 — and it cannot be
-- recomputed from a single fixture, because it depends on what the
-- other four leagues were doing that week. The mapping is an output of
-- the seed, so it gets stored.
--
-- Apply manually in the Supabase SQL editor, after 074.

-- =====================================================================
-- 1. The gameweek calendar
-- =====================================================================

CREATE TABLE IF NOT EXISTS season_gameweeks (
  season_id        TEXT    NOT NULL,
  gameweek         INTEGER NOT NULL CHECK (gameweek >= 1),
  first_kickoff_at TIMESTAMPTZ NOT NULL,
  last_kickoff_at  TIMESTAMPTZ NOT NULL,
  lock_at          TIMESTAMPTZ NOT NULL,
  -- {"39": 12, "140": 13, "78": 11, "135": 13, "61": 11} — which
  -- matchday each league contributes. Kept for display and for
  -- diagnosing a mis-clustered week; nothing joins on it.
  league_matchdays JSONB   NOT NULL DEFAULT '{}'::jsonb,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (season_id, gameweek)
);

CREATE INDEX IF NOT EXISTS idx_season_gameweeks_lock
  ON season_gameweeks (season_id, lock_at);

COMMENT ON TABLE season_gameweeks IS
  'Equalized round calendar for the unified domestic competitions. One row per week in which all five leagues play a league matchday; unaligned weeks are absent by design.';
COMMENT ON COLUMN season_gameweeks.lock_at IS
  'Picks freeze here — one hour before the first kickoff inside the gameweek''s core window. Fixtures rescheduled far outside that window still score into the gameweek but do not move this.';
COMMENT ON COLUMN season_gameweeks.last_kickoff_at IS
  'Latest kickoff of any fixture in the gameweek, postponements included. The gameweek is not final until this has been played.';

-- =====================================================================
-- 2. Fixture → gameweek map
-- =====================================================================
--
-- fixture_id is the primary key, not part of a composite. API-Football
-- fixture ids are globally unique, and making it the PK enforces the
-- one invariant that matters: a fixture scores into exactly one
-- gameweek. Getting that wrong would double-count goals.

CREATE TABLE IF NOT EXISTS season_gameweek_fixtures (
  fixture_id BIGINT      PRIMARY KEY,
  season_id  TEXT        NOT NULL,
  gameweek   INTEGER     NOT NULL,
  league_id  INTEGER     NOT NULL,
  matchday   INTEGER     NOT NULL,
  kickoff_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT season_gameweek_fixtures_gameweek_fk
    FOREIGN KEY (season_id, gameweek)
    REFERENCES season_gameweeks (season_id, gameweek)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_gameweek_fixtures_gameweek
  ON season_gameweek_fixtures (season_id, gameweek);

CREATE INDEX IF NOT EXISTS idx_gameweek_fixtures_kickoff
  ON season_gameweek_fixtures (season_id, kickoff_at);

COMMENT ON TABLE season_gameweek_fixtures IS
  'Which gameweek each league fixture scores into. Cannot be derived from the fixture alone — gameweek membership depends on what the other four leagues were doing that week — so it is stored.';

-- =====================================================================
-- 3. Round ids carry the gameweek number
-- =====================================================================
--
-- competition_rounds rows for the five domestic comps are now
-- '<comp>-gw<n>', with round_number = n = season_gameweeks.gameweek.
-- That is the join: a fixture resolves to a gameweek here, and a
-- gameweek plus a competition resolves to a round.
--
-- Not expressed as a foreign key. competition_rounds also holds UCL
-- rounds, which have no gameweek, and knockout rounds, which have no
-- matchday at all.

COMMENT ON COLUMN competition_rounds.round_number IS
  'For the five domestic comps: the gameweek number, joining to season_gameweeks.gameweek. For the UCL: league-phase matchday, then knockouts numbered after it. Monotonic within a competition either way.';

-- Rounds seeded before equalization used '<comp>-md<n>' ids off raw
-- matchday numbers. Those windows are wrong — a lock an hour before
-- the earliest of five scattered matchdays — so they go. Picks and
-- scores cascade; there are none before launch.
DELETE FROM competition_rounds
 WHERE competition_id LIKE 's2627-%'
   AND id LIKE '%-md%'
   AND competition_id <> 's2627-carlos';

-- =====================================================================
-- 4. RLS
-- =====================================================================
--
-- The calendar is public — the picks UI reads it directly. Writes are
-- service-role only; the seed script is the sole writer.

ALTER TABLE season_gameweeks ENABLE ROW LEVEL SECURITY;
ALTER TABLE season_gameweek_fixtures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "season_gameweeks_read" ON season_gameweeks;
CREATE POLICY "season_gameweeks_read"
  ON season_gameweeks FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "season_gameweeks_service_write" ON season_gameweeks;
CREATE POLICY "season_gameweeks_service_write"
  ON season_gameweeks FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "season_gameweek_fixtures_read" ON season_gameweek_fixtures;
CREATE POLICY "season_gameweek_fixtures_read"
  ON season_gameweek_fixtures FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "season_gameweek_fixtures_service_write" ON season_gameweek_fixtures;
CREATE POLICY "season_gameweek_fixtures_service_write"
  ON season_gameweek_fixtures FOR ALL
  USING (auth.role() = 'service_role')
  WITH CHECK (auth.role() = 'service_role');
