-- Migration 026: extend cleanup_card_refs to handle listings and open barters
--
-- The previous definition (016) cleared squad slots, trade records, and
-- legacy offer/barter_offer_cards tables. Two gaps remained, handled by
-- application-level code with no atomicity guarantees:
--
--   1. If a burned card was LISTED, the listing flag stayed true on the
--      row being deleted — visible briefly as a stale listing on any UI
--      reading from a cached index.
--   2. If a burned card appeared in an open_barter_offer's offered_card_ids
--      (or as an accepted_card_id / counter_card_ids), the offer became
--      logically invalid. The route handler would then call
--      adjustBartersForRemovedCard() in a separate non-transactional pass.
--
-- This migration folds both into the RPC so every burn path is atomic.
-- Callers no longer need to invoke application-level barter cleanup.

CREATE OR REPLACE FUNCTION cleanup_card_refs(p_card_ids text[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  cid uuid;
  col text;
  slot_columns text[] := ARRAY[
    'gk_card_id','def1_card_id','def2_card_id','def3_card_id','def4_card_id',
    'mid1_card_id','mid2_card_id','mid3_card_id','mid4_card_id',
    'fwd1_card_id','fwd2_card_id','fwd3_card_id',
    'bench1_card_id','bench2_card_id','bench3_card_id','captain_card_id'
  ];
BEGIN
  FOREACH cid IN ARRAY (SELECT array_agg(unnest::uuid) FROM unnest(p_card_ids)) LOOP
    -- 1. Clear squad slot references across every formation column.
    FOREACH col IN ARRAY slot_columns LOOP
      EXECUTE format('UPDATE squads SET %I = NULL WHERE %I = $1', col, col) USING cid;
    END LOOP;

    -- 2. NEW: unlist the card on player_cards so the soon-to-be-deleted
    --    row doesn't momentarily look listed. Harmless if already unlisted.
    BEGIN
      UPDATE player_cards
         SET is_listed = false,
             list_price = NULL
       WHERE id = cid
         AND is_listed = true;
    EXCEPTION WHEN undefined_column THEN
      -- Older schemas may not have these columns — skip.
    END;

    -- 3. Delete trade refs (on-delete-cascade covers most cases, but be
    --    explicit in case constraints haven't been migrated).
    DELETE FROM trades WHERE card_id = cid;

    -- 4. Delete legacy offer refs (pre-open_offers model).
    DELETE FROM offers WHERE card_id = cid;

    -- 5. Delete legacy barter_offer_cards links.
    BEGIN
      DELETE FROM barter_offer_cards WHERE card_id = cid;
    EXCEPTION WHEN undefined_table THEN
      -- Not present in all environments.
    END;

    -- 6. NEW: cancel open_barter_offers that reference this card anywhere.
    --    Cases:
    --      - offered_card_ids UUID[] contains cid
    --      - accepted_card_id equals cid
    --      - counter_card_ids UUID[] contains cid
    --    We cancel rather than delete so the history / notifications chain
    --    stays intact. Only touch rows that are still active ('open' or
    --    'accepted' pending settlement); leave already-declined/cancelled
    --    rows alone.
    BEGIN
      UPDATE open_barter_offers
         SET status = 'cancelled'
       WHERE status IN ('open', 'accepted')
         AND (
              cid = ANY(offered_card_ids)
           OR accepted_card_id = cid
           OR (counter_card_ids IS NOT NULL AND cid = ANY(counter_card_ids))
         );
    EXCEPTION WHEN undefined_table THEN
      -- open_barter_offers not created yet in this environment.
    WHEN undefined_column THEN
      -- Older schema — retry without counter_card_ids.
      UPDATE open_barter_offers
         SET status = 'cancelled'
       WHERE status IN ('open', 'accepted')
         AND (
              cid = ANY(offered_card_ids)
           OR accepted_card_id = cid
         );
    END;
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION cleanup_card_refs FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cleanup_card_refs TO service_role;

COMMENT ON FUNCTION cleanup_card_refs IS
  'Atomically clear every FK + soft reference to a set of card IDs. Call before DELETE FROM player_cards.';
