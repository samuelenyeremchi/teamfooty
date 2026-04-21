-- Seed: two private leagues for localhost testing of Day 8 primitives.
--
-- Run AFTER migration 032. Safe to re-run — upserts by slug.
--
-- Picks the first two existing users as owners. If the local DB has no
-- users yet, this script is a no-op (no leagues created, no error).
--
--   psql $DATABASE_URL -f supabase/seeds/001_localhost_leagues.sql
--
-- The leagues are meant for manual poking only; delete freely.

DO $$
DECLARE
  user_a UUID;
  user_b UUID;
  casual_id UUID;
  open_id UUID;
BEGIN
  SELECT id INTO user_a FROM users ORDER BY created_at ASC LIMIT 1;
  SELECT id INTO user_b FROM users ORDER BY created_at ASC OFFSET 1 LIMIT 1;

  IF user_a IS NULL THEN
    RAISE NOTICE 'seed: no users in local DB yet, skipping league seed';
    RETURN;
  END IF;

  -- Casual league. Barter-only.
  INSERT INTO leagues (name, slug, created_by, mode, max_members, is_public)
  VALUES ('Localhost Casual FC', 'localhost-casual-fc', user_a, 'casual', 8, false)
  ON CONFLICT (slug) DO UPDATE SET created_by = EXCLUDED.created_by
  RETURNING id INTO casual_id;

  INSERT INTO league_members (league_id, user_id, role)
  VALUES (casual_id, user_a, 'owner')
  ON CONFLICT (league_id, user_id) DO NOTHING;

  IF user_b IS NOT NULL THEN
    INSERT INTO league_members (league_id, user_id, role)
    VALUES (casual_id, user_b, 'member')
    ON CONFLICT (league_id, user_id) DO NOTHING;
  END IF;

  -- Open league. Cash trades allowed.
  INSERT INTO leagues (name, slug, created_by, mode, max_members, is_public)
  VALUES ('Localhost Open FC', 'localhost-open-fc', user_a, 'open', 8, false)
  ON CONFLICT (slug) DO UPDATE SET created_by = EXCLUDED.created_by
  RETURNING id INTO open_id;

  INSERT INTO league_members (league_id, user_id, role)
  VALUES (open_id, user_a, 'owner')
  ON CONFLICT (league_id, user_id) DO NOTHING;

  IF user_b IS NOT NULL THEN
    INSERT INTO league_members (league_id, user_id, role)
    VALUES (open_id, user_b, 'member')
    ON CONFLICT (league_id, user_id) DO NOTHING;
  END IF;

  RAISE NOTICE 'seed: leagues ready — casual=% open=%', casual_id, open_id;
END $$;
