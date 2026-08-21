-- Run this FIRST to see what actually landed.
--
-- The Supabase SQL editor sends a whole script as one query string,
-- which Postgres wraps in an implicit transaction — so a mid-script
-- failure usually rolls everything back. "Usually" isn't "always",
-- so check rather than assume.

-- 1. How many claim_streak overloads exist? (>1 is the broken state)
SELECT p.oid::regprocedure AS signature
  FROM pg_proc p
 WHERE p.pronamespace = 'public'::regnamespace
   AND p.proname IN ('claim_streak', 'tf_apply', 'points_award')
 ORDER BY p.proname;

-- 2. Did the column rename land?
SELECT column_name
  FROM information_schema.columns
 WHERE table_name = 'users'
   AND column_name IN ('tf_balance', 'points_balance');

-- 3. Did the table rename land?
SELECT table_name
  FROM information_schema.tables
 WHERE table_name IN ('tf_transactions', 'points_transactions', 'forge_tickets', 'rewards_pool');

-- 4. After a successful 071, this should return exactly one row:
--      claim_streak(uuid)
--    and nothing for tf_apply / purchase_tickets / consume_tickets.
--
-- If purchase_tickets or consume_tickets survive, they are orphans
-- pointing at a dropped forge_tickets table — broken, but silently so,
-- because Postgres does not parse plpgsql bodies for dependencies.
