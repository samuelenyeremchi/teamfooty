-- Migration 033: fix RLS recursion on league_members + related policies
--
-- The policies introduced in 032 query `league_members` from within a
-- `league_members` SELECT policy (plus four others that `EXISTS` into
-- it). Postgres enforces RLS on the sub-query too, which triggers
-- "infinite recursion detected in policy for relation league_members"
-- the moment any non-service role reads any of the five tables.
--
-- The app today talks to the DB exclusively via the service_role client,
-- which bypasses RLS, so production is NOT exploding. But the policies
-- must be correct before any authenticated-client reads land (S26/27 UX).
--
-- Fix: a SECURITY DEFINER helper function that does the membership
-- lookup with RLS disabled (implicit for SECURITY DEFINER + owner =
-- postgres). Every policy delegates to it.
--
-- Apply manually in the Supabase SQL editor.

-- =============================================================
-- Helper: is the given Privy-authed caller a member of this league?
--
-- SECURITY DEFINER means the function runs as the definer (postgres),
-- NOT the caller, so the SELECT against league_members does not
-- re-trigger the caller's RLS policies. SET search_path prevents
-- search-path injection attacks (Supabase's standard hardening).
-- =============================================================
CREATE OR REPLACE FUNCTION is_league_member(p_league_id UUID, p_privy_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM league_members lm
      JOIN users u ON u.id = lm.user_id
     WHERE lm.league_id = p_league_id
       AND u.privy_id = p_privy_id
  );
$$;

-- Lock down execute: only authenticated + service_role can call it.
-- Anon shouldn't be probing league membership.
REVOKE EXECUTE ON FUNCTION is_league_member(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_league_member(UUID, TEXT) TO authenticated, service_role;

COMMENT ON FUNCTION is_league_member IS
  'Membership check for RLS policies. SECURITY DEFINER escapes caller RLS so policies can reference league_members without recursing.';

-- =============================================================
-- Re-create the five SELECT policies using the helper.
-- Same intent as 032, minus the recursion.
-- =============================================================

-- leagues: members OR anyone for public leagues
DROP POLICY IF EXISTS "leagues_read_members" ON leagues;
CREATE POLICY "leagues_read_members"
  ON leagues FOR SELECT TO authenticated
  USING (
    is_public = TRUE
    OR is_league_member(leagues.id, auth.uid()::text)
  );

-- league_members: visible to other members of the same league
DROP POLICY IF EXISTS "league_members_read_self" ON league_members;
CREATE POLICY "league_members_read_self"
  ON league_members FOR SELECT TO authenticated
  USING (
    is_league_member(league_members.league_id, auth.uid()::text)
  );

-- league_invites: only members see the invite roll
DROP POLICY IF EXISTS "league_invites_read_members" ON league_invites;
CREATE POLICY "league_invites_read_members"
  ON league_invites FOR SELECT TO authenticated
  USING (
    is_league_member(league_invites.league_id, auth.uid()::text)
  );

-- league_cards: members-only
DROP POLICY IF EXISTS "league_cards_read_members" ON league_cards;
CREATE POLICY "league_cards_read_members"
  ON league_cards FOR SELECT TO authenticated
  USING (
    is_league_member(league_cards.league_id, auth.uid()::text)
  );

-- league_trades: members-only
DROP POLICY IF EXISTS "league_trades_read_members" ON league_trades;
CREATE POLICY "league_trades_read_members"
  ON league_trades FOR SELECT TO authenticated
  USING (
    is_league_member(league_trades.league_id, auth.uid()::text)
  );
