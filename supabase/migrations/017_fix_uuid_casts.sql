-- Migration 017: Fix UUID casting in ALL RPC functions
-- Fixes: "operator does not exist: uuid = text"
-- All p_*_id parameters are text but table columns are uuid — need explicit ::uuid casts.
-- This migration recreates ALL RPC functions from 014 and 015 with proper casts.

-- ======================================
-- 1. EXECUTE_CARD_PURCHASE (from 014, fixed)
-- ======================================

CREATE OR REPLACE FUNCTION execute_card_purchase(
  p_buyer_id    text,
  p_card_id     text,
  p_expected_price numeric,
  p_max_cards   int DEFAULT 30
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
BEGIN
  SELECT id, player_id, owner_id, is_listed, list_price
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND');
  END IF;

  IF NOT v_card.is_listed THEN
    RETURN jsonb_build_object('error', 'Card not listed', 'code', 'NOT_LISTED');
  END IF;

  IF v_card.owner_id = p_buyer_id::uuid THEN
    RETURN jsonb_build_object('error', 'Can''t buy your own card', 'code', 'OWN_CARD');
  END IF;

  IF v_card.list_price <> p_expected_price THEN
    RETURN jsonb_build_object('error', 'Price has changed', 'code', 'PRICE_CHANGED');
  END IF;

  SELECT id, balance
    INTO v_buyer
    FROM users
   WHERE id = p_buyer_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Buyer not found', 'code', 'BUYER_NOT_FOUND');
  END IF;

  IF v_buyer.balance < p_expected_price THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. You have $%s but need $%s.',
        round(v_buyer.balance, 2), round(p_expected_price, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT count(*) INTO v_buyer_count
    FROM player_cards
   WHERE owner_id = p_buyer_id::uuid;

  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object(
      'error', format('Max %s cards per user', p_max_cards),
      'code', 'CARD_LIMIT'
    );
  END IF;

  SELECT id, balance
    INTO v_seller
    FROM users
   WHERE id = v_card.owner_id
   FOR UPDATE;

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
    VALUES (p_card_id::uuid, v_card.owner_id, p_buyer_id::uuid, p_expected_price, v_platform_fee, v_prize_contrib);

  UPDATE player_cards
     SET owner_id   = p_buyer_id::uuid,
         is_listed  = false,
         list_price = null,
         acquired_at = now()
   WHERE id = p_card_id::uuid;

  UPDATE offers
     SET status = 'expired'
   WHERE card_id = p_card_id::uuid AND status = 'pending';

  RETURN jsonb_build_object(
    'success',      true,
    'seller_id',    v_card.owner_id,
    'player_id',    v_card.player_id,
    'price',        p_expected_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

-- ======================================
-- 2. CLAIM_FAUCET (from 014, fixed)
-- ======================================

CREATE OR REPLACE FUNCTION claim_faucet(
  p_user_id       text,
  p_amount        numeric DEFAULT 100,
  p_cooldown_hours int    DEFAULT 24
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user       record;
  v_last_claim record;
  v_hours_since numeric;
  v_hours_left  int;
BEGIN
  SELECT id, balance
    INTO v_user
    FROM users
   WHERE id = p_user_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'User not found', 'code', 'USER_NOT_FOUND');
  END IF;

  SELECT created_at
    INTO v_last_claim
    FROM balance_transactions
   WHERE user_id = p_user_id::uuid AND type = 'faucet'
   ORDER BY created_at DESC
   LIMIT 1;

  IF FOUND THEN
    v_hours_since := extract(epoch FROM (now() - v_last_claim.created_at)) / 3600;
    IF v_hours_since < p_cooldown_hours THEN
      v_hours_left := ceil(p_cooldown_hours - v_hours_since);
      RETURN jsonb_build_object(
        'error', format('Faucet cooldown: try again in %s hours', v_hours_left),
        'code',  'COOLDOWN',
        'hoursLeft', v_hours_left
      );
    END IF;
  END IF;

  UPDATE users SET balance = balance + p_amount WHERE id = p_user_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_user_id::uuid, 'faucet', p_amount, format('Claimed $%s from faucet', p_amount));

  RETURN jsonb_build_object(
    'success', true,
    'balance', v_user.balance + p_amount,
    'amount',  p_amount
  );
END;
$$;

-- ======================================
-- 3. EXECUTE_OFFER_ACCEPT (from 014, fixed)
-- ======================================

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
  v_buyer_count  bigint;
  v_platform_fee numeric;
  v_prize_contrib numeric;
  v_seller_credit numeric;
BEGIN
  SELECT id, player_id, owner_id
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND');
  END IF;

  IF v_card.owner_id <> p_seller_id::uuid THEN
    RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER');
  END IF;

  SELECT id, status, amount, buyer_id, expires_at
    INTO v_offer
    FROM offers
   WHERE id = p_offer_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Offer not found', 'code', 'OFFER_NOT_FOUND');
  END IF;

  IF v_offer.status <> 'pending' THEN
    RETURN jsonb_build_object('error', 'Offer no longer valid', 'code', 'OFFER_STALE');
  END IF;

  IF v_offer.expires_at < now() THEN
    RETURN jsonb_build_object('error', 'Offer has expired', 'code', 'OFFER_EXPIRED');
  END IF;

  IF v_offer.buyer_id <> p_buyer_id::uuid THEN
    RETURN jsonb_build_object('error', 'Buyer mismatch', 'code', 'BUYER_MISMATCH');
  END IF;

  IF round(v_offer.amount::numeric, 2) <> round(p_expected_amount::numeric, 2) THEN
    RETURN jsonb_build_object('error', 'Offer amount mismatch', 'code', 'AMOUNT_MISMATCH');
  END IF;

  SELECT count(*) INTO v_buyer_count
    FROM player_cards
   WHERE owner_id = p_buyer_id::uuid;

  IF v_buyer_count >= p_max_cards THEN
    RETURN jsonb_build_object('error', 'Buyer at max cards', 'code', 'CARD_LIMIT');
  END IF;

  v_platform_fee  := round(p_expected_amount * 0.05 * 100) / 100;
  v_prize_contrib := round(v_platform_fee * 0.5 * 100) / 100;
  v_seller_credit := p_expected_amount - v_platform_fee;

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, p_buyer_id::uuid, p_expected_amount, v_platform_fee, v_prize_contrib);

  UPDATE player_cards
     SET owner_id   = p_buyer_id::uuid,
         is_listed  = false,
         list_price = null,
         acquired_at = now()
   WHERE id = p_card_id::uuid;

  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via offer');

  UPDATE offers SET status = 'accepted' WHERE id = p_offer_id::uuid;
  UPDATE offers
     SET status = 'expired'
   WHERE card_id = p_card_id::uuid AND status = 'pending' AND id <> p_offer_id::uuid;

  RETURN jsonb_build_object(
    'success',      true,
    'player_id',    v_card.player_id,
    'seller_credit', v_seller_credit
  );
END;
$$;

-- ======================================
-- 4. CREATE OPEN OFFER (from 015, fixed)
-- ======================================

CREATE OR REPLACE FUNCTION create_open_offer(
  p_buyer_id     text,
  p_player_id    text,
  p_price_per_card numeric,
  p_quantity     int DEFAULT 1
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_user       record;
  v_total_cost numeric;
  v_existing   record;
BEGIN
  v_total_cost := p_price_per_card * p_quantity;

  SELECT id, balance INTO v_user FROM users WHERE id = p_buyer_id::uuid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'User not found', 'code', 'USER_NOT_FOUND');
  END IF;

  IF v_user.balance < v_total_cost THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. Need $%s, have $%s', round(v_total_cost, 2), round(v_user.balance, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  SELECT id INTO v_existing FROM open_offers
   WHERE buyer_id = p_buyer_id::uuid AND player_id = p_player_id AND status = 'open'
   LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('error', 'You already have an open offer on this player', 'code', 'DUPLICATE');
  END IF;

  UPDATE users SET balance = balance - v_total_cost WHERE id = p_buyer_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id::uuid, 'trade_buy', -v_total_cost,
      format('Reserved for open offer: %sx %s @ $%s', p_quantity, p_player_id, p_price_per_card));

  INSERT INTO open_offers(buyer_id, player_id, price_per_card, quantity)
    VALUES (p_buyer_id::uuid, p_player_id, p_price_per_card, p_quantity);

  RETURN jsonb_build_object('success', true, 'reserved', v_total_cost);
END;
$$;

-- ======================================
-- 5. CANCEL OPEN OFFER (from 015, fixed)
-- ======================================

CREATE OR REPLACE FUNCTION cancel_open_offer(
  p_user_id  text,
  p_offer_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_offer  record;
  v_refund numeric;
BEGIN
  SELECT id, buyer_id, status, quantity, filled, price_per_card
    INTO v_offer
    FROM open_offers
   WHERE id = p_offer_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND');
  END IF;

  IF v_offer.buyer_id <> p_user_id::uuid THEN
    RETURN jsonb_build_object('error', 'Not your offer', 'code', 'NOT_OWNER');
  END IF;

  IF v_offer.status <> 'open' THEN
    RETURN jsonb_build_object('error', 'Offer already closed', 'code', 'ALREADY_CLOSED');
  END IF;

  v_refund := (v_offer.quantity - v_offer.filled) * v_offer.price_per_card;

  UPDATE users SET balance = balance + v_refund WHERE id = p_user_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_user_id::uuid, 'trade_buy', v_refund, 'Refund: cancelled open offer');

  UPDATE open_offers SET status = 'cancelled' WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object('success', true, 'refunded', v_refund);
END;
$$;

-- ======================================
-- 6. FILL OPEN OFFER (from 015, fixed)
-- ======================================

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
BEGIN
  SELECT id, buyer_id, player_id, price_per_card, quantity, filled, status
    INTO v_offer
    FROM open_offers
   WHERE id = p_offer_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND');
  END IF;

  IF v_offer.status <> 'open' THEN
    RETURN jsonb_build_object('error', 'Offer not available', 'code', 'NOT_OPEN');
  END IF;

  IF v_offer.filled >= v_offer.quantity THEN
    RETURN jsonb_build_object('error', 'Offer already fully filled', 'code', 'ALREADY_FILLED');
  END IF;

  SELECT id, player_id, owner_id
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id::uuid
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND');
  END IF;

  IF v_card.owner_id <> p_seller_id::uuid THEN
    RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER');
  END IF;

  IF v_card.player_id <> v_offer.player_id THEN
    RETURN jsonb_build_object('error', 'Card does not match offer player', 'code', 'PLAYER_MISMATCH');
  END IF;

  v_price := v_offer.price_per_card;
  v_fee := round(v_price * p_fee_rate * 100) / 100;
  v_prize := round(v_fee * p_prize_share * 100) / 100;
  v_seller_credit := v_price - v_fee;

  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id::uuid, p_seller_id::uuid, v_offer.buyer_id, v_price, v_fee, v_prize);

  UPDATE player_cards
     SET owner_id = v_offer.buyer_id,
         is_listed = false,
         list_price = null,
         acquired_at = now()
   WHERE id = p_card_id::uuid;

  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id::uuid;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id::uuid, 'trade_sell', v_seller_credit, 'Sold card via open offer');

  v_new_filled := v_offer.filled + 1;
  UPDATE open_offers
     SET filled = v_new_filled,
         status = CASE WHEN v_new_filled >= v_offer.quantity THEN 'filled' ELSE 'open' END
   WHERE id = p_offer_id::uuid;

  RETURN jsonb_build_object(
    'success', true,
    'buyer_id', v_offer.buyer_id,
    'player_id', v_offer.player_id,
    'price', v_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

-- Re-grant permissions for all functions
REVOKE EXECUTE ON FUNCTION execute_card_purchase FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION claim_faucet FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION execute_offer_accept FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION create_open_offer FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION cancel_open_offer FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fill_open_offer FROM PUBLIC;

GRANT EXECUTE ON FUNCTION execute_card_purchase TO service_role;
GRANT EXECUTE ON FUNCTION claim_faucet TO service_role;
GRANT EXECUTE ON FUNCTION execute_offer_accept TO service_role;
GRANT EXECUTE ON FUNCTION create_open_offer TO service_role;
GRANT EXECUTE ON FUNCTION cancel_open_offer TO service_role;
GRANT EXECUTE ON FUNCTION fill_open_offer TO service_role;

-- Fix notification type constraint to allow barter_update
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('trade_sold', 'trade_bought', 'offer_received', 'offer_accepted', 'offer_declined', 'scoring_update', 'prize_earned', 'system', 'barter_update'));
