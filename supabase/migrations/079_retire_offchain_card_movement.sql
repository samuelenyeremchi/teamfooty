-- Migration 079: nothing moves a card except an on-chain settlement
--
-- ── What this closes ──
--
-- Migration 077 inverted the marketplace: the buyer signs
-- `TeamFootyMarket.buy`, and the database records the sale after
-- verifying the `Sold` event. The old database-first `buy` action was
-- retired at the API.
--
-- It was not the only database-first path. Four more survived, all
-- moving `player_cards.owner_id` and settling in `users.balance` — a
-- faucet-funded in-app ledger that stopped being money when USDG
-- landed:
--
--   execute_card_purchase   the retired buy's RPC, still callable
--   create_open_offer       debits balance to "reserve" an offer
--   fill_open_offer         moves a card, credits balance
--   execute_barter_swap     swaps cards between two users
--
-- The consequence was concrete: top up a faucet balance, post an open
-- offer, have someone fill it, and a real card — backed by an ERC-1155
-- token in someone's own wallet — changes owner in the database for
-- money that does not exist. The chain says nothing moved, because
-- nothing did.
--
-- ── Why refuse in the database and not just in the API ──
--
-- The API guard is the one users hit, and it is friendlier. This is the
-- one that holds when a route is missed, when an old deploy is still
-- serving, or when someone runs the RPC directly with the service key.
-- A function that cannot move a card is a stronger statement than a
-- route that currently doesn't.
--
-- ── What replaces them ──
--
-- Listing and buying work: `confirm-listing` and `settle-purchase`,
-- against the market contract.
--
-- Offers and barter do NOT have a replacement yet, and cannot be
-- written honestly without one on-chain. An offer is a standing bid
-- that must swap a card for payment atomically when accepted, and a
-- barter is a two-way card swap; `TeamFootyMarket` implements neither.
-- Until it does, these are refusals rather than degraded versions —
-- a "trade" the chain doesn't know about is not a trade.
--
-- The bodies are replaced rather than dropped so a caller gets a
-- structured `RETIRED` code instead of "function does not exist", and
-- so the argument lists stay documented in one place.
--
-- Apply manually in the Supabase SQL editor, after 078.

-- =====================================================================
-- 1. execute_card_purchase
-- =====================================================================

CREATE OR REPLACE FUNCTION execute_card_purchase(
  p_buyer_id       text,
  p_card_id        text,
  p_expected_price numeric,
  p_max_cards      int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN jsonb_build_object(
    'success', false,
    'code', 'RETIRED',
    'error', 'Purchases settle on-chain. Use settle_onchain_purchase after verifying the market sale.'
  );
END $$;

COMMENT ON FUNCTION execute_card_purchase(text, text, numeric, int) IS
  'RETIRED (079). Moved a card and debited users.balance — a faucet ledger, not money. Buying is TeamFootyMarket.buy plus settle_onchain_purchase.';

-- =====================================================================
-- 2. create_open_offer
-- =====================================================================
--
-- Refused rather than left inert: it debited `users.balance` to
-- reserve the offer, so every call moved a number that no longer
-- means anything, and produced an offer somebody could fill.

CREATE OR REPLACE FUNCTION create_open_offer(
  p_buyer_id       text,
  p_player_id      text,
  p_price_per_card numeric,
  p_quantity       int DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN jsonb_build_object(
    'success', false,
    'code', 'RETIRED',
    'error', 'Offers are paused. They reserved an in-app balance that is no longer money, and filling one moved a card the chain never saw.'
  );
END $$;

COMMENT ON FUNCTION create_open_offer(text, text, numeric, int) IS
  'RETIRED (079). Reserved users.balance for a standing bid. Needs an on-chain offer primitive before it can come back.';

-- =====================================================================
-- 3. fill_open_offer
-- =====================================================================

CREATE OR REPLACE FUNCTION fill_open_offer(
  p_seller_id   text,
  p_offer_id    text,
  p_card_id     text,
  p_fee_rate    numeric DEFAULT 0.06,
  p_prize_share numeric DEFAULT (5.0 / 6.0)
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN jsonb_build_object(
    'success', false,
    'code', 'RETIRED',
    'error', 'Offers are paused. Filling one moved a card the chain never saw, for a balance that is not money.'
  );
END $$;

COMMENT ON FUNCTION fill_open_offer(text, text, text, numeric, numeric) IS
  'RETIRED (079). Moved a card and credited users.balance. The 0.06 default fee rate was also two fee changes out of date.';

-- =====================================================================
-- 4. execute_barter_swap
-- =====================================================================
--
-- No money involved, and retired anyway. Barter still moves cards that
-- live in their holders' wallets, and the server has no way to make
-- the chain agree — `adminTransfer` was removed for good reason.

CREATE OR REPLACE FUNCTION execute_barter_swap(
  p_give_card_ids    text[],
  p_receive_card_ids text[],
  p_giver_id         text,
  p_receiver_id      text,
  p_offer_id         text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN jsonb_build_object(
    'success', false,
    'code', 'RETIRED',
    'error', 'Barter is paused until a two-way on-chain swap exists. Cards live in their owner''s wallet; the server cannot move them.'
  );
END $$;

COMMENT ON FUNCTION execute_barter_swap(text[], text[], text, text, text) IS
  'RETIRED (079). Swapped cards between two users in the database only. Needs an atomic two-way ERC-1155 swap on-chain.';

-- =====================================================================
-- 5. Close the open offers that are already standing
-- =====================================================================
--
-- An offer nobody can fill is a promise to buy that cannot be kept.
-- Cancelled rather than deleted, so a buyer sees what happened.
--
-- Their reserved balance is deliberately NOT refunded: `users.balance`
-- is a faucet number being retired, and moving it around now would
-- imply it is worth something.

UPDATE open_offers
   SET status = 'cancelled'
 WHERE status = 'open';

UPDATE offers
   SET status = 'expired'
 WHERE status = 'pending';

-- Standing barter proposals, same reasoning.
UPDATE open_barter_offers
   SET status = 'cancelled'
 WHERE status = 'open';

-- =====================================================================
-- 6. users.balance
-- =====================================================================

COMMENT ON COLUMN users.balance IS
  'RETIRED faucet ledger from the pre-USDG design. Never spendable, never withdrawable. Nothing should read it as a balance — the user''s money is USDG in their own wallet. Kept only so historical balance_transactions rows still reconcile.';
