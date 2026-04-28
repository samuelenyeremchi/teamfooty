-- Migration 039: acquisition_price on player_cards + RPC updates
--
-- Tracks what the current owner paid for the card (cash purchases only).
-- Powers the unrealized-P&L line on the composite Market slide:
--   Bought $82 · floor $127 · +$45 (+55%)
--
-- NULL = no recorded buy price. That covers two cases:
--   * Pack-claimed cards (no purchase price exists)
--   * Barter-acquired cards (trades in kind, not cashable)
-- The UI surfaces NULL as "Pack-sourced · floor $X" — distinguishing
-- pack vs. barter would need a separate `acquisition_source` column;
-- for v0 we share the NULL state.
--
-- Recreates the three cash-purchase RPCs (execute_card_purchase,
-- execute_offer_accept, fill_open_offer) so the buy price flows onto
-- the card row at ownership-flip time. Recreates execute_barter_swap
-- to reset acquisition_price to NULL on barter swaps (so a card that
-- was "bought $80, then bartered" doesn't keep showing P&L against
-- the previous owner's price).
--
-- Apply manually in the Supabase SQL editor.

-- ---------------- player_cards.acquisition_price ----------------

ALTER TABLE player_cards
  ADD COLUMN IF NOT EXISTS acquisition_price NUMERIC(10,2);

COMMENT ON COLUMN player_cards.acquisition_price IS
  'Cash price the current owner paid. NULL for pack-claimed and barter-sourced cards. Reset on every ownership transfer.';

-- ============================================================
-- 1. EXECUTE_CARD_PURCHASE — buy a listed card
-- ============================================================
--
-- Parameter order changed historically: 014/021 had
-- (p_buyer_id, p_card_id, ...); 035 swapped to (p_card_id, p_buyer_id, ...).
-- Postgres' CREATE OR REPLACE refuses to rename positional parameters,
-- so DROP the existing function first regardless of which prior
-- version is installed (DROP IF EXISTS is a no-op if absent). The
-- type signature (text,text,numeric,int) is unchanged across versions.

DROP FUNCTION IF EXISTS execute_card_purchase(text, text, numeric, int);

CREATE OR REPLACE FUNCTION execute_card_purchase(
  p_card_id        text,
  p_buyer_id       text,
  p_expected_price numeric,
  p_max_cards      int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_buyer        record;
  v_seller       record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
  v_trade_id     uuid;
BEGIN
  SELECT id, player_id, owner_id, is_listed, list_price
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF NOT v_card.is_listed THEN RETURN jsonb_build_object('error', 'Card not listed', 'code', 'NOT_LISTED'); END IF;
  IF v_card.owner_id = p_buyer_id::uuid THEN RETURN jsonb_build_object('error', 'Can''t buy your own card', 'code', 'OWN_CARD'); END IF;
  IF v_card.list_price <> p_expected_price THEN RETURN jsonb_build_object('error', 'Price has changed', 'code', 'PRICE_CHANGED'); END IF;

  SELECT id, balance INTO v_buyer FROM users WHERE id = p_buyer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND'); END IF;

  IF v_buyer.balance < p_expected_price THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. You have $%s but need $%s.',
        round(v_buyer.balance, 2), round(p_expected_price, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT count(*) INTO v_buyer_count FROM player_cards WHERE owner_id = p_buyer_id::uuid;
  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', format('Max %s cards per user', p_max_cards), 'code', 'CARD_LIMIT');
  END IF;

  SELECT id, balance INTO v_seller FROM users WHERE id = v_card.owner_id FOR UPDATE;

  v_platform_fee  := round(p_expected_price * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_price - v_platform_fee;

  UPDATE users SET balance = balance - p_expected_price WHERE id = p_buyer_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id::uuid, 'trade_buy', -p_expected_price, 'Bought card');

  UPDATE users SET balance = balance + v_seller_credit WHERE id = v_card.owner_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (v_card.owner_id, 'trade_sell', v_seller_credit, 'Sold card');

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, v_card.owner_id, p_buyer_id::uuid, p_expected_price, v_platform_fee, v_prize_contrib)
    RETURNING id INTO v_trade_id;

  -- Stamp acquisition_price on the new ownership.
  UPDATE player_cards
     SET owner_id = p_buyer_id::uuid,
         is_listed = false,
         list_price = null,
         acquired_at = now(),
         acquisition_price = p_expected_price
   WHERE id = p_card_id::uuid;

  UPDATE offers SET status = 'expired' WHERE card_id = p_card_id::uuid AND status = 'pending';

  RETURN jsonb_build_object(
    'success',      true,
    'trade_id',     v_trade_id,
    'seller_id',    v_card.owner_id,
    'player_id',    v_card.player_id,
    'price',        p_expected_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_card_purchase FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_card_purchase TO service_role;

-- ============================================================
-- 2. EXECUTE_OFFER_ACCEPT — seller accepts a buyer's offer
-- ============================================================
--
-- Same DROP-first dance as execute_card_purchase — defensive in case
-- a prior migration parked a different parameter naming.

DROP FUNCTION IF EXISTS execute_offer_accept(text, text, text, numeric, text, int);

CREATE OR REPLACE FUNCTION execute_offer_accept(
  p_seller_id      text,
  p_offer_id       text,
  p_card_id        text,
  p_expected_amount numeric,
  p_buyer_id       text,
  p_max_cards      int DEFAULT 30
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card         record;
  v_offer        record;
  v_buyer        record;
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
  v_trade_id     uuid;
BEGIN
  SELECT id, player_id, owner_id INTO v_card FROM player_cards WHERE id = p_card_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF v_card.owner_id <> p_seller_id::uuid THEN RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER'); END IF;

  SELECT id, status, amount, buyer_id, expires_at INTO v_offer FROM offers WHERE id = p_offer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Offer not found', 'code', 'OFFER_NOT_FOUND'); END IF;
  IF v_offer.status <> 'pending' THEN RETURN jsonb_build_object('error', 'Offer no longer valid', 'code', 'OFFER_STALE'); END IF;
  IF v_offer.expires_at < now() THEN RETURN jsonb_build_object('error', 'Offer has expired', 'code', 'OFFER_EXPIRED'); END IF;
  IF v_offer.buyer_id <> p_buyer_id::uuid THEN RETURN jsonb_build_object('error', 'Buyer mismatch', 'code', 'BUYER_MISMATCH'); END IF;
  IF round(v_offer.amount::numeric, 2) <> round(p_expected_amount::numeric, 2) THEN
    RETURN jsonb_build_object('error', 'Offer amount mismatch', 'code', 'AMOUNT_MISMATCH');
  END IF;

  SELECT id, balance INTO v_buyer FROM users WHERE id = p_buyer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND'); END IF;

  IF v_buyer.balance < p_expected_amount THEN
    RETURN jsonb_build_object(
      'error', format('Buyer has insufficient balance ($%s available, $%s needed)',
        round(v_buyer.balance, 2), round(p_expected_amount, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT count(*) INTO v_buyer_count FROM player_cards WHERE owner_id = p_buyer_id::uuid;
  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', 'Buyer at max cards', 'code', 'CARD_LIMIT');
  END IF;

  v_platform_fee  := round(p_expected_amount * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_amount - v_platform_fee;

  UPDATE users SET balance = balance - p_expected_amount WHERE id = p_buyer_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id::uuid, 'trade_buy', -p_expected_amount, 'Bought card via offer');

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via offer');

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, p_buyer_id::uuid, p_expected_amount, v_platform_fee, v_prize_contrib)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = p_buyer_id::uuid,
         is_listed = false,
         list_price = null,
         acquired_at = now(),
         acquisition_price = p_expected_amount
   WHERE id = p_card_id::uuid;

  UPDATE offers SET status = 'accepted' WHERE id = p_offer_id::uuid;
  UPDATE offers SET status = 'expired'
    WHERE card_id = p_card_id::uuid AND status = 'pending' AND id <> p_offer_id::uuid;

  RETURN jsonb_build_object(
    'success',      true,
    'trade_id',     v_trade_id,
    'player_id',    v_card.player_id,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_offer_accept FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_offer_accept TO service_role;

-- ============================================================
-- 3. FILL_OPEN_OFFER — seller fills a player-level open buy order
-- ============================================================
--
-- Same DROP-first dance as the other two trade RPCs.

DROP FUNCTION IF EXISTS fill_open_offer(text, text, text, numeric, numeric);

CREATE OR REPLACE FUNCTION fill_open_offer(
  p_seller_id       text,
  p_offer_id        text,
  p_card_id         text,
  p_fee_rate        numeric DEFAULT 0.05,
  p_prize_share     numeric DEFAULT 0.5
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer       record;
  v_card        record;
  v_price       numeric;
  v_fee         numeric;
  v_prize       numeric;
  v_seller_credit numeric;
  v_new_filled  int;
  v_trade_id    uuid;
BEGIN
  SELECT id, buyer_id, player_id, price_per_card, quantity, filled, status
    INTO v_offer FROM open_offers WHERE id = p_offer_id::uuid FOR UPDATE;

  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND'); END IF;
  IF v_offer.status <> 'open' THEN RETURN jsonb_build_object('error', 'Offer not available', 'code', 'NOT_OPEN'); END IF;
  IF v_offer.filled >= v_offer.quantity THEN RETURN jsonb_build_object('error', 'Offer already fully filled', 'code', 'ALREADY_FILLED'); END IF;

  SELECT id, player_id, owner_id INTO v_card FROM player_cards WHERE id = p_card_id::uuid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND'); END IF;
  IF v_card.owner_id <> p_seller_id::uuid THEN RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER'); END IF;
  IF v_card.player_id <> v_offer.player_id THEN RETURN jsonb_build_object('error', 'Card does not match offer player', 'code', 'PLAYER_MISMATCH'); END IF;

  v_price := v_offer.price_per_card;
  v_fee := round(v_price * p_fee_rate * 100) / 100;
  v_prize := round(v_fee * p_prize_share * 100) / 100;
  v_seller_credit := v_price - v_fee;

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, v_offer.buyer_id, v_price, v_fee, v_prize)
    RETURNING id INTO v_trade_id;

  UPDATE player_cards
     SET owner_id = v_offer.buyer_id,
         is_listed = false,
         list_price = null,
         acquired_at = now(),
         acquisition_price = v_price
   WHERE id = p_card_id::uuid;

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via open offer');

  UPDATE open_offers
     SET filled = filled + 1,
         status = CASE WHEN filled + 1 >= quantity THEN 'filled' ELSE 'open' END
   WHERE id = p_offer_id::uuid
   RETURNING filled INTO v_new_filled;

  RETURN jsonb_build_object(
    'success',      true,
    'trade_id',     v_trade_id,
    'player_id',    v_card.player_id,
    'price',        v_price,
    'seller_credit', v_seller_credit,
    'filled',        v_new_filled,
    'quantity',      v_offer.quantity
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION fill_open_offer FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fill_open_offer TO service_role;

-- ============================================================
-- 4. EXECUTE_BARTER_SWAP — reset acquisition_price on swap
-- ============================================================
--
-- Barters are trades in kind, no cash price. We explicitly reset
-- acquisition_price to NULL on both sides so a card that was bought
-- (with a real price) and then bartered doesn't carry stale P&L
-- against its barter recipient.

DROP FUNCTION IF EXISTS execute_barter_swap(text[], text[], text, text, text);

CREATE OR REPLACE FUNCTION execute_barter_swap(
  p_give_card_ids   text[],
  p_receive_card_ids text[],
  p_giver_id        text,
  p_receiver_id     text,
  p_offer_id        text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_card record;
  cid text;
BEGIN
  FOR cid IN SELECT unnest(p_give_card_ids) LOOP
    SELECT id, owner_id INTO v_card FROM player_cards WHERE id = cid::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', format('Card %s not found', cid), 'code', 'CARD_NOT_FOUND');
    END IF;
    IF v_card.owner_id <> p_giver_id::uuid THEN
      RETURN jsonb_build_object(
        'error', format('Card %s not owned by expected giver (expected %s, actual owner %s)',
          cid, p_giver_id, v_card.owner_id),
        'code', 'NOT_OWNER',
        'card_id', cid,
        'expected_owner', p_giver_id,
        'actual_owner', v_card.owner_id
      );
    END IF;
  END LOOP;

  FOR cid IN SELECT unnest(p_receive_card_ids) LOOP
    SELECT id, owner_id INTO v_card FROM player_cards WHERE id = cid::uuid FOR UPDATE;
    IF NOT FOUND THEN
      RETURN jsonb_build_object('error', format('Card %s not found', cid), 'code', 'CARD_NOT_FOUND');
    END IF;
    IF v_card.owner_id <> p_receiver_id::uuid THEN
      RETURN jsonb_build_object(
        'error', format('Card %s not owned by expected receiver (expected %s, actual owner %s)',
          cid, p_receiver_id, v_card.owner_id),
        'code', 'NOT_OWNER',
        'card_id', cid,
        'expected_owner', p_receiver_id,
        'actual_owner', v_card.owner_id
      );
    END IF;
  END LOOP;

  UPDATE player_cards
     SET owner_id = p_receiver_id::uuid,
         acquired_at = now(),
         is_listed = false,
         list_price = null,
         acquisition_price = NULL
   WHERE id = ANY(SELECT unnest(p_give_card_ids)::uuid);

  UPDATE player_cards
     SET owner_id = p_giver_id::uuid,
         acquired_at = now(),
         is_listed = false,
         list_price = null,
         acquisition_price = NULL
   WHERE id = ANY(SELECT unnest(p_receive_card_ids)::uuid);

  UPDATE open_barter_offers SET status = 'accepted' WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE EXECUTE ON FUNCTION execute_barter_swap FROM PUBLIC;
GRANT EXECUTE ON FUNCTION execute_barter_swap TO service_role;
