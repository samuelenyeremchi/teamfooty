-- Migration 015: Atomic RPC for open-offer operations
-- Fixes race conditions in create/cancel/fill open offers

-- ======================================
-- 1. CREATE OPEN OFFER (atomic reserve funds)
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

  -- Lock buyer row
  SELECT id, balance INTO v_user FROM users WHERE id = p_buyer_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'User not found', 'code', 'USER_NOT_FOUND');
  END IF;

  IF v_user.balance < v_total_cost THEN
    RETURN jsonb_build_object(
      'error', format('Insufficient balance. Need $%s, have $%s', round(v_total_cost, 2), round(v_user.balance, 2)),
      'code', 'INSUFFICIENT_BALANCE'
    );
  END IF;

  -- Check for duplicate open offer on same player
  SELECT id INTO v_existing FROM open_offers
   WHERE buyer_id = p_buyer_id AND player_id = p_player_id AND status = 'open'
   LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('error', 'You already have an open offer on this player', 'code', 'DUPLICATE');
  END IF;

  -- Reserve funds
  UPDATE users SET balance = balance - v_total_cost WHERE id = p_buyer_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_buyer_id, 'trade_buy', -v_total_cost,
      format('Reserved for open offer: %sx %s @ $%s', p_quantity, p_player_id, p_price_per_card));

  -- Create the offer
  INSERT INTO open_offers(buyer_id, player_id, price_per_card, quantity)
    VALUES (p_buyer_id, p_player_id, p_price_per_card, p_quantity);

  RETURN jsonb_build_object('success', true, 'reserved', v_total_cost);
END;
$$;

-- ======================================
-- 2. CANCEL OPEN OFFER (atomic refund)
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
  -- Lock the offer row
  SELECT id, buyer_id, status, quantity, filled, price_per_card
    INTO v_offer
    FROM open_offers
   WHERE id = p_offer_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Offer not found', 'code', 'NOT_FOUND');
  END IF;

  IF v_offer.buyer_id <> p_user_id THEN
    RETURN jsonb_build_object('error', 'Not your offer', 'code', 'NOT_OWNER');
  END IF;

  IF v_offer.status <> 'open' THEN
    RETURN jsonb_build_object('error', 'Offer already closed', 'code', 'ALREADY_CLOSED');
  END IF;

  v_refund := (v_offer.quantity - v_offer.filled) * v_offer.price_per_card;

  -- Lock user row and refund atomically
  UPDATE users SET balance = balance + v_refund WHERE id = p_user_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_user_id, 'trade_buy', v_refund, 'Refund: cancelled open offer');

  -- Mark offer cancelled
  UPDATE open_offers SET status = 'cancelled' WHERE id = p_offer_id;

  RETURN jsonb_build_object('success', true, 'refunded', v_refund);
END;
$$;

-- ======================================
-- 3. FILL OPEN OFFER (atomic fill + balance credit)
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
  -- Lock the offer row to prevent double-fill
  SELECT id, buyer_id, player_id, price_per_card, quantity, filled, status
    INTO v_offer
    FROM open_offers
   WHERE id = p_offer_id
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

  -- Lock the card row
  SELECT id, player_id, owner_id
    INTO v_card
    FROM player_cards
   WHERE id = p_card_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('error', 'Card not found', 'code', 'CARD_NOT_FOUND');
  END IF;

  IF v_card.owner_id <> p_seller_id THEN
    RETURN jsonb_build_object('error', 'Not your card', 'code', 'NOT_OWNER');
  END IF;

  IF v_card.player_id <> v_offer.player_id THEN
    RETURN jsonb_build_object('error', 'Card does not match offer player', 'code', 'PLAYER_MISMATCH');
  END IF;

  -- Calculate fees
  v_price := v_offer.price_per_card;
  v_fee := round(v_price * p_fee_rate * 100) / 100;
  v_prize := round(v_fee * p_prize_share * 100) / 100;
  v_seller_credit := v_price - v_fee;

  -- Record trade
  INSERT INTO trades(card_id, seller_id, buyer_id, price, platform_fee, prize_pool_contribution)
    VALUES (p_card_id, p_seller_id, v_offer.buyer_id, v_price, v_fee, v_prize);

  -- Transfer card ownership
  UPDATE player_cards
     SET owner_id = v_offer.buyer_id,
         is_listed = false,
         list_price = null,
         acquired_at = now()
   WHERE id = p_card_id;

  -- Credit seller atomically (balance + v_seller_credit, not read-then-write)
  UPDATE users SET balance = balance + v_seller_credit WHERE id = p_seller_id;
  INSERT INTO balance_transactions(user_id, type, amount, description)
    VALUES (p_seller_id, 'trade_sell', v_seller_credit, 'Sold card via open offer');

  -- Update fill count atomically
  v_new_filled := v_offer.filled + 1;
  UPDATE open_offers
     SET filled = v_new_filled,
         status = CASE WHEN v_new_filled >= v_offer.quantity THEN 'filled' ELSE 'open' END
   WHERE id = p_offer_id;

  RETURN jsonb_build_object(
    'success', true,
    'buyer_id', v_offer.buyer_id,
    'player_id', v_offer.player_id,
    'price', v_price,
    'seller_credit', v_seller_credit
  );
END;
$$;

-- Grant execute to service role only
REVOKE EXECUTE ON FUNCTION create_open_offer FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION cancel_open_offer FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION fill_open_offer FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_open_offer TO service_role;
GRANT EXECUTE ON FUNCTION cancel_open_offer TO service_role;
GRANT EXECUTE ON FUNCTION fill_open_offer TO service_role;
