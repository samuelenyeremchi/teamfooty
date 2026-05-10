-- Migration 061: player availability / status
--
-- Per-player availability state synced from api-football's
-- /sidelined + /injuries endpoints. The cron writer upserts on
-- (player_id) so the latest status always wins; older rows are
-- archived to status_history (created in a future migration when
-- we need the audit trail).
--
-- Status semantics
--   available  — fit, no current concerns. Default state — most
--                rows in the table will not exist; absence == fit.
--   doubtful   — listed as 50/50 / late fitness test. Render with
--                a warning chip, not a hard 'out' overlay.
--   out        — confirmed out of upcoming fixture(s). Drives the
--                INJURED card overlay + counts toward the
--                /fixtures News tab.
--   suspended  — accumulated yellows or red. Drives the SUSPENDED
--                card overlay + counts toward News.
--
-- player_id is a TEXT key matching src/data/players.ts (e.g.
-- 'e-fwd-1', 's-mid-7'). No foreign key — the seed roster is
-- baked into the bundle, not a DB table; cross-checking happens
-- at write time via the WC seed list.
--
-- Apply manually in the Supabase SQL editor.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_name = 'player_status'
  ) THEN
    CREATE TABLE player_status (
      player_id    TEXT PRIMARY KEY,
      status       TEXT NOT NULL CHECK (status IN ('available', 'doubtful', 'out', 'suspended')),
      reason       TEXT,                   -- human-readable: "Knee surgery", "Yellow card accumulation", etc.
      returns_at   TIMESTAMPTZ,            -- estimated availability date when known
      matches_out  INT,                    -- for suspensions: # matches user must miss
      source       TEXT NOT NULL DEFAULT 'manual', -- 'api-football', 'manual', etc.
      updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  END IF;
END $$;

COMMENT ON TABLE player_status IS
  'Per-player availability — out, suspended, doubtful. Absence = available (default). Synced by /api/cron/player-status from api-football; manual entries permitted (source = ''manual'') for pre-launch seed.';

-- News-feed query reads ORDER BY updated_at DESC; the index keeps
-- that hot path fast as the table grows over a tournament.
CREATE INDEX IF NOT EXISTS idx_player_status_updated
  ON player_status (updated_at DESC);

-- Index for the card-overlay path: every card render checks the
-- status of its player. Filter is "current player_id with non-
-- available status".
CREATE INDEX IF NOT EXISTS idx_player_status_active
  ON player_status (player_id)
  WHERE status != 'available';
