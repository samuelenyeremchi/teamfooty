-- Migration 028: drop redundant squads index
--
-- Migration 027 added BOTH a UNIQUE constraint on (user_id, competition_id)
-- AND a separate CREATE INDEX on the same columns. Postgres creates an
-- implicit btree index for every UNIQUE constraint, so the explicit index
-- was a duplicate — wastes disk, slows writes, confuses the query planner.
--
-- Apply after 027.

DROP INDEX IF EXISTS idx_squads_user_competition;
