-- Migration 069: $TF closed-loop currency + achievements + daily streak + forge tickets + rewards pool
--
-- Regulatory pivot: TeamFooty moves from "USD prize pool funded by
-- marketplace fees → cash paid to top performers" to "$TF closed-loop
-- in-game currency funded by marketplace fees → rewards distributed in
-- $TF + exclusive cards." This migration introduces the schema that
-- the pivoted economy runs on.
--
-- Why the change: under UK Gambling Commission's expansive reading of
-- the Gambling Act 2005, an operator paying cash prizes contingent on
-- competition outcomes constitutes pool betting and requires a
-- licence — exactly what Sorare is on criminal trial for as of June
-- 2025. $TF is structured to mirror MFL's $MFL: non-tradable,
-- non-withdrawable, only spendable in the in-app Store. Users realise
-- cash value by listing pack-pulled cards on the secondary marketplace
-- (peer-to-peer), with TeamFooty taking the 5% marketplace fee — no
-- operator-to-user fiat payouts anywhere in the loop.
--
-- Conversion peg: 777 $TF = $1 USD inside the Store only. The peg
-- governs store-price displays but is NOT a redemption rate — $TF
-- never converts back to fiat. The 5% USD marketplace fee accrues to
-- per-comp rewards pools at the 777:1 rate (a $10 fee adds 7,770 $TF
-- to the pool, distributed to top finishers at season-end).
--
-- Tables added:
--   1. users.tf_balance — current closed-loop currency balance
--   2. tf_transactions — auditable ledger of every credit/debit
--   3. achievements + user_achievements — one-time + repeatable
--      grant rules with $TF rewards
--   4. daily_streak — sign-in streak tracking with milestone rewards
--   5. forge_tickets — wood/bronze/silver ticket inventory per user
--   6. rewards_pool — per-comp $TF accrual from marketplace fees;
--      distributed at season-end
--
-- Apply manually in the Supabase SQL editor.

-- =====================================================================
-- 1. users.tf_balance
-- =====================================================================

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'users' AND column_name = 'tf_balance'
  ) THEN
    ALTER TABLE users
      ADD COLUMN tf_balance BIGINT NOT NULL DEFAULT 0
      CHECK (tf_balance >= 0);
  END IF;
END $$;

COMMENT ON COLUMN users.tf_balance IS
  'Closed-loop in-game currency balance. 777 $TF = $1 USD store credit. Non-tradable, non-withdrawable, only spendable in the Store. BIGINT so we can ship the lifetime of the game without overflow even at high circulation.';

CREATE INDEX IF NOT EXISTS idx_users_tf_balance ON users(tf_balance DESC);

-- =====================================================================
-- 2. tf_transactions — auditable ledger
-- =====================================================================
--
-- Every TF credit (earn) and debit (spend) writes one row here. The
-- table is the source of truth for an audit of any user's balance —
-- users.tf_balance is the running aggregate, but disputes/refunds/
-- bug-rollbacks all replay against this ledger.
--
-- `reason` is a short machine-readable tag (e.g. "daily_streak_d7",
-- "competition_win_vicente_s14", "forge_ticket_silver"). Indexed for
-- per-source analytics.

CREATE TABLE IF NOT EXISTS tf_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount BIGINT NOT NULL,                  -- positive = credit, negative = debit
  reason TEXT NOT NULL,                    -- machine tag, e.g. "daily_streak_d3"
  metadata JSONB NOT NULL DEFAULT '{}',    -- context (comp_id, ticket_tier, etc.)
  balance_after BIGINT NOT NULL CHECK (balance_after >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tf_transactions_user_id ON tf_transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tf_transactions_reason ON tf_transactions(reason);

COMMENT ON TABLE tf_transactions IS
  'Auditable ledger for every $TF credit/debit. Source of truth for users.tf_balance — that column is a denormalised running aggregate for read-side performance.';

COMMENT ON COLUMN tf_transactions.amount IS
  'Signed amount. Positive = credit (earn), negative = debit (spend). $TF only — no fiat ever flows through this table.';

-- =====================================================================
-- 3. achievements + user_achievements
-- =====================================================================
--
-- `achievements` is the catalog (static-ish, edited by admin); each
-- row defines a triggerable grant of $TF and/or a non-tradable
-- cosmetic. `user_achievements` records which users have claimed
-- which achievements. One-time achievements have UNIQUE(user_id,
-- achievement_id); repeatable ones (e.g. "complete a forge combine")
-- can be redefined as one-time-per-window via the metadata column.

CREATE TABLE IF NOT EXISTS achievements (
  id TEXT PRIMARY KEY,                     -- e.g. "first_signin", "streak_d7"
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  tf_reward BIGINT NOT NULL DEFAULT 0 CHECK (tf_reward >= 0),
  category TEXT NOT NULL,                  -- "onboarding", "streak", "forge", "competition", "collection"
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_repeatable BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE achievements IS
  'Catalog of player achievements. Each grants $TF (and optionally a non-tradable cosmetic in metadata). Repeatable achievements grant on every trigger; one-time achievements grant only once per user.';

CREATE TABLE IF NOT EXISTS user_achievements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL REFERENCES achievements(id),
  /** Discriminator for repeatable achievements (e.g. "2026-W19" for a
   *  weekly repeatable, "2026-05-13" for a daily one). Empty string
   *  for one-time achievements — the empty default + unique index
   *  enforces "one row per user per achievement" without needing a
   *  partial index (Postgres doesn't allow subqueries in partial
   *  index predicates, which is what blocked the original design). */
  period_key TEXT NOT NULL DEFAULT '',
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  /** TRUE once the user has claimed the $TF reward into their balance.
      We split unlock and claim so the UI can show "you earned this"
      moments separately from the credit hitting the ledger. */
  claimed BOOLEAN NOT NULL DEFAULT FALSE,
  claimed_at TIMESTAMPTZ
);

-- Defensive: if user_achievements was created by an earlier partial
-- run of this migration (before period_key was added), back-fill the
-- column so the unique index below can be created cleanly. Cheap +
-- idempotent — does nothing if the column already exists.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'user_achievements' AND column_name = 'period_key'
  ) THEN
    ALTER TABLE user_achievements
      ADD COLUMN period_key TEXT NOT NULL DEFAULT '';
  END IF;
END $$;

-- Uniqueness covers both shapes:
--   one-time:    (user_id, achievement_id, '') — single row possible
--   repeatable:  (user_id, achievement_id, 'period-key') — one row per period
-- API layer is responsible for setting period_key correctly when
-- granting an achievement; for the current launch all 12 seeded
-- achievements are one-time, so period_key always stays ''.
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_achievements_unique
  ON user_achievements(user_id, achievement_id, period_key);

CREATE INDEX IF NOT EXISTS idx_user_achievements_user
  ON user_achievements(user_id, unlocked_at DESC);

-- Seed the initial achievement catalog. Adjust rewards/copy as the
-- economy gets tuned; structure is fixed.
INSERT INTO achievements (id, title, description, tf_reward, category, display_order) VALUES
  ('first_signin',          'First Touch',            'Sign in to TeamFooty for the first time.',                  500,    'onboarding', 1),
  ('first_pack',            'Pack Opened',            'Open your first pack of player cards.',                     1000,   'onboarding', 2),
  ('first_squad',           'Starting Eleven',        'Build your first squad across the six competitions.',       1000,   'onboarding', 3),
  ('first_marketplace',     'On the Move',            'List your first card on the marketplace.',                  500,    'onboarding', 4),
  ('first_forge',           'Forge Lit',              'Run your first Forge combine.',                             1500,   'forge', 5),
  ('streak_d3',             '3-Day Streak',           'Sign in three days in a row.',                              500,    'streak', 10),
  ('streak_d7',             '7-Day Streak',           'Sign in seven days in a row.',                              2000,   'streak', 11),
  ('streak_d14',            '2-Week Streak',          'Sign in fourteen days in a row.',                           5000,   'streak', 12),
  ('streak_d30',            'Iron Will',              'Sign in thirty days in a row.',                             15000,  'streak', 13),
  ('first_comp_win',        'Competition Champion',   'Finish first in any season-long competition.',              25000,  'competition', 20),
  ('collection_10',         'Small Collection',       'Own ten cards at once.',                                    500,    'collection', 30),
  ('collection_22',         'Full Collection',        'Own the maximum twenty-two cards at once.',                 2000,   'collection', 31)
ON CONFLICT (id) DO NOTHING;

-- =====================================================================
-- 4. daily_streak
-- =====================================================================
--
-- Tracks daily sign-in streaks. One row per user (created on first
-- claim). Reward curve: 100/250/500/1k/2k $TF at days 1/3/7/14/30
-- (the underlying achievement system handles the milestone grants;
-- this table tracks streak position so the curve can render).

CREATE TABLE IF NOT EXISTS daily_streak (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current_streak INTEGER NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  longest_streak INTEGER NOT NULL DEFAULT 0 CHECK (longest_streak >= 0),
  last_claim_at TIMESTAMPTZ,
  total_claims INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE daily_streak IS
  'Per-user daily sign-in streak position. last_claim_at + current UTC date determines whether a fresh claim extends the streak (claim today) or resets it (no claim yesterday).';

-- =====================================================================
-- 5. forge_tickets
-- =====================================================================
--
-- Ticket inventory per user, per tier. Wood/Bronze/Silver tickets are
-- TF-purchased "virtual cards" that slot into Forge combines as
-- substitutes for real owned cards, with weights matching the
-- corresponding rank (squad-player=1, first-team=3, elite=8). Used
-- only in combines — never standalone, never redeemable for a
-- specific card. The combine outcome remains chance-based.
--
-- No Diamond/World-Class ticket: the existing Forge logic blocks
-- world-class inputs (RANK_WEIGHT[world-class] = 0 + explicit error),
-- so no ticket exists at that tier either. Maximum combine weight is
-- 10 silver tickets = 80, which caps World-Class pull chance at 25%.

CREATE TABLE IF NOT EXISTS forge_tickets (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tier TEXT NOT NULL CHECK (tier IN ('wood', 'bronze', 'silver')),
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, tier)
);

COMMENT ON TABLE forge_tickets IS
  'Per-user inventory of Forge combine tickets. Tickets are TF-purchased virtual cards used as combine inputs. Wood=squad-player weight, Bronze=first-team, Silver=elite.';

-- =====================================================================
-- 6. rewards_pool
-- =====================================================================
--
-- Per-competition $TF accrual from marketplace fees. Every 5% USD
-- marketplace fee on a card sale converts to $TF at the 777:1 rate
-- and credits this table for the competition(s) the card is eligible
-- for (or split evenly across all six during Season Zero). At
-- season-end, the pool is distributed to top finishers as $TF
-- credits + exclusive non-tradable cards.

CREATE TABLE IF NOT EXISTS rewards_pool (
  comp_id TEXT NOT NULL,
  season_id TEXT NOT NULL,                 -- e.g. "s0-wc2026", "s1-2627"
  tf_accrued BIGINT NOT NULL DEFAULT 0 CHECK (tf_accrued >= 0),
  tf_distributed BIGINT NOT NULL DEFAULT 0 CHECK (tf_distributed >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (comp_id, season_id),
  CHECK (tf_distributed <= tf_accrued)
);

COMMENT ON TABLE rewards_pool IS
  'Per-competition $TF rewards pool. Grows from 5% USD marketplace fees converted at 777:1. Distributed in $TF + exclusive cards to top finishers at season-end. Operator never pays cash.';

-- =====================================================================
-- 7. RLS — service-role only (server writes, server reads only)
-- =====================================================================
--
-- All TF-economy tables are accessed exclusively through server-side
-- code (API routes). Clients never read or write directly. We use
-- service role on the server, which bypasses RLS by default, so this
-- is defensive lockdown for anon/authenticated roles.

ALTER TABLE tf_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_streak ENABLE ROW LEVEL SECURITY;
ALTER TABLE forge_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE rewards_pool ENABLE ROW LEVEL SECURITY;

-- Public read on achievements catalog (so client can render gallery).
DROP POLICY IF EXISTS achievements_public_read ON achievements;
CREATE POLICY achievements_public_read ON achievements FOR SELECT TO authenticated, anon USING (is_active = TRUE);

-- Everything else: no anon/authenticated access. Server-only.
-- (No policies = deny for non-service roles when RLS is on.)

-- =====================================================================
-- 8. tf_apply RPC — atomic balance update + ledger insert
-- =====================================================================
--
-- supabase-js can't express "column = column + delta" cleanly, and
-- doing a read-then-write from app code introduces a race window
-- where two concurrent credits / debits can lose updates. This RPC
-- runs both writes in a single Postgres transaction:
--
--   1. UPDATE users SET tf_balance = tf_balance + amount (with check
--      constraint enforcing >= 0)
--   2. INSERT INTO tf_transactions with the resulting balance
--
-- Called by lib/tf-currency.ts via db.rpc("tf_apply", { ... }). Use
-- SECURITY DEFINER so it bypasses RLS — only invokable via the
-- service-role client on the server.

CREATE OR REPLACE FUNCTION tf_apply(
  p_user_id UUID,
  p_amount BIGINT,
  p_reason TEXT,
  p_metadata JSONB DEFAULT '{}'::JSONB
) RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_new_balance BIGINT;
BEGIN
  -- Apply the delta. The CHECK (tf_balance >= 0) on users.tf_balance
  -- will raise an exception if a debit would overdraw — callers
  -- treat that exception as "insufficient $TF" in the API response.
  UPDATE users
     SET tf_balance = tf_balance + p_amount,
         updated_at = NOW()
   WHERE id = p_user_id
  RETURNING tf_balance INTO v_new_balance;

  IF v_new_balance IS NULL THEN
    RAISE EXCEPTION 'user_not_found';
  END IF;

  INSERT INTO tf_transactions (user_id, amount, reason, metadata, balance_after)
  VALUES (p_user_id, p_amount, p_reason, p_metadata, v_new_balance);

  RETURN v_new_balance;
END;
$$;

COMMENT ON FUNCTION tf_apply IS
  'Atomic $TF balance delta + ledger insert. Single Postgres transaction so concurrent credits/debits cannot lose updates. CHECK constraint on users.tf_balance enforces non-negative balance; overdraw attempts raise an exception that the API surfaces as "insufficient $TF".';

-- Allow service-role to execute. Anon/authenticated never call this.
REVOKE EXECUTE ON FUNCTION tf_apply FROM anon, authenticated;
