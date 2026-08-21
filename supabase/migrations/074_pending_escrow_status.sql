-- Migration 074: allow 'pending_escrow' as an on-chain settlement status
--
-- Card movement no longer goes through the cards contract's owner-only
-- adminTransfer — that function is gone, because an owner able to move
-- anyone's cards is not a property users holding their own wallets can
-- be asked to accept. Trades will settle through TeamFootyMarket, where
-- the buyer and seller each approve the market and one transaction moves
-- the card and splits the payment atomically.
--
-- Wiring the app to that contract is a real piece of work: the buy has
-- to be signed by the user, which means a client-side checkout rather
-- than a backend job. Until it lands, trades and barters commit in the
-- database exactly as before and their on-chain half is deferred.
--
-- ── Why a third status rather than reusing one ──
--
--   'settled' would claim a chain state that does not exist.
--   'failed'  would invite the admin retry sweeps to keep replaying a
--             code path that cannot currently succeed.
--
-- 'pending_escrow' is the honest state, and it gives the eventual
-- backfill something to select on:
--
--   SELECT * FROM trades WHERE on_chain_status = 'pending_escrow';
--
-- ⚠ While this status is in use, card ownership in the database is
-- ahead of the chain for affected rows. That was already possible under
-- the old design whenever a leg failed; the difference is that it is now
-- expected rather than exceptional, and it is labelled.
--
-- Apply manually in the Supabase SQL editor, after 073.

-- The status columns are plain TEXT in migrations 020/021 with no CHECK
-- constraint, so no schema change is needed to store the new value.
-- These comments are the contract — without them, 'pending_escrow'
-- looks like a typo to anyone reading the table.

COMMENT ON COLUMN trades.on_chain_status IS
  'settled | failed | pending_escrow | NULL. pending_escrow means the trade committed off-chain and its chain leg is deferred until the marketplace escrow contract is wired — not a failure, and not retryable by the admin sweep.';

COMMENT ON COLUMN open_barter_offers.on_chain_status IS
  'settled | failed | pending_escrow | NULL. pending_escrow means the swap committed off-chain and its chain leg is deferred until the escrow contract is wired.';

-- Partial indexes so the backfill can find deferred rows without
-- scanning the full history once trade volume grows.
--
-- Note the column names differ between the two tables: `trades` uses
-- `traded_at` (migration 001) while `open_barter_offers` uses
-- `created_at` (migration 009). Not a convention, just history — worth
-- checking rather than assuming, which is how the first version of this
-- migration failed.
CREATE INDEX IF NOT EXISTS idx_trades_pending_escrow
  ON trades (traded_at)
  WHERE on_chain_status = 'pending_escrow';

CREATE INDEX IF NOT EXISTS idx_barter_pending_escrow
  ON open_barter_offers (created_at)
  WHERE on_chain_status = 'pending_escrow';
