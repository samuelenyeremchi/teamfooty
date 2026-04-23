-- Migration 035: Re-add UUID casts to trade RPCs
--
-- Migration 021 recreated `execute_card_purchase`, `execute_offer_accept`,
-- and `fill_open_offer` to return `trade_id`, but in the rewrite it dropped
-- every `::uuid` cast that migration 017 had added. `player_cards.id`,
-- `users.id`, all `*_id` foreign keys, and `offers.id` are `uuid`, and the
-- RPC parameters are `text`. Postgres throws:
--   operator does not exist: uuid = text
-- …the moment any of those `WHERE id = p_*_id` / `UPDATE ... WHERE id = ...`
-- clauses runs, which the API route wraps as "Purchase failed. Please try
-- again." for the user. Barters kept working because migration 022 fixed
-- their RPCs separately.
--
-- This migration recreates the three trade RPCs with casts restored. Logic
-- is identical to 021 otherwise — RETURNING trade_id, balance updates,
-- offer cleanup, etc. are all preserved.

-- ============================================================
-- 1. EXECUTE_CARD_PURCHASE
-- ============================================================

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

  UPDATE player_cards
     SET owner_id = p_buyer_id::uuid, is_listed = false, list_price = null, acquired_at = now()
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
-- 2. EXECUTE_OFFER_ACCEPT
-- ============================================================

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
     SET owner_id = p_buyer_id::uuid, is_listed = false, list_price = null, acquired_at = now()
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
-- 3. FILL_OPEN_OFFER
-- ============================================================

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
     SET owner_id = v_offer.buyer_id, is_listed = false, list_price = null, acquired_at = now()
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
    'trade_id', v_trade_id,
    'buyer_id', v_offer.buyer_id,
    'player_id', v_offer.player_id,
    'price', v_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION fill_open_offer FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fill_open_offer TO service_role;
