-- 023_listing_card_swap.sql — rebuild listing_card as a new table every night
-- and swap it in, instead of DELETE + INSERT + UPDATE on the same table.
-- Safe to re-run.
--
-- Why: the old refresh left one dead copy of every row from the DELETE and
-- another from the sim_* UPDATE; autovacuum frees that space for reuse but never
-- gives it back, so the table sat at 2-3x its live size (124 MB for 48.5k rows
-- on 2026-12-12, 61 MB right after the 022 cleanup).
--
-- Why not TRUNCATE: the refresh runs ~5 minutes in one transaction, and TRUNCATE
-- holds an ACCESS EXCLUSIVE lock until commit, so every API read of listing_card
-- would wait those 5 minutes (past the role's 2-minute statement_timeout).
-- Committing the TRUNCATE first instead would leave the site empty for 5 minutes.
--
-- How: build card_build.listing_card while the site keeps reading
-- public.listing_card, then in the same transaction take the lock, drop the old
-- table and move the new one into public: readers wait milliseconds, never see
-- an empty table, and the new table has no dead rows.

CREATE SCHEMA IF NOT EXISTS card_build;
REVOKE ALL ON SCHEMA card_build FROM PUBLIC;

-- The similar-listings functions name "listing_card" without a schema, so the
-- refresh can point them at the table being built (search_path card_build first);
-- every other caller has the default search_path and gets public.listing_card.
-- Rewritten from their live definitions so nothing else in them changes.
DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.similar_base()', 'public.refresh_listing_similar()'] LOOP
    EXECUTE replace(pg_get_functiondef(f::regprocedure), 'public.listing_card', 'listing_card');
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.refresh_listing_card() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  path TEXT := current_setting('search_path');
BEGIN
  DROP TABLE IF EXISTS card_build.listing_card, card_build.listing_card_raw;

  -- 1. The rows (same rule as 022), with empty sim_* columns at the end.
  --    Columns follow listing_enriched, so a new view column needs no change here.
  CREATE TABLE card_build.listing_card AS
    SELECT e.*,
      NULL::integer AS sim_n, NULL::text AS sim_scope, NULL::numeric(12,2) AS sim_median,
      NULL::numeric(6,1) AS sim_diff_pct, NULL::integer AS sim_cheaper_share, NULL::text AS verdict,
      NULL::numeric[] AS sim_points
    FROM public.listing_enriched e
    WHERE e.active OR e.last_check >= CURRENT_DATE - 30
       OR (e.canonical_id IS NULL AND e.first_seen >= CURRENT_DATE - 90);

  -- 2. Fill sim_* on the new table (an UPDATE: it leaves a dead copy of those rows).
  PERFORM set_config('search_path', 'card_build, ' || path, true);
  PERFORM public.refresh_listing_similar();
  PERFORM set_config('search_path', path, true);

  -- 3. Copy once more so the table that goes live has no dead rows (~1 s).
  ALTER TABLE card_build.listing_card RENAME TO listing_card_raw;
  CREATE TABLE card_build.listing_card AS SELECT * FROM card_build.listing_card_raw;
  DROP TABLE card_build.listing_card_raw;

  -- Index names are per schema: these move to public with the table.
  CREATE UNIQUE INDEX listing_card_id ON card_build.listing_card (id);
  CREATE INDEX listing_card_canonical ON card_build.listing_card (canonical_id);
  CREATE INDEX listing_card_browse ON card_build.listing_card (offer_type, kind_group)
    WHERE canonical_id IS NULL AND active;
  CREATE INDEX listing_card_similar ON card_build.listing_card (offer_type, property_kind, rooms)
    WHERE canonical_id IS NULL AND active;
  CREATE INDEX listing_card_images ON card_build.listing_card USING gin (images) WHERE active;
  -- RLS on, no policies: only the API's owner role reads it (as in 009).
  ALTER TABLE card_build.listing_card ENABLE ROW LEVEL SECURITY;
  ANALYZE card_build.listing_card;

  -- 4. Swap. Waits for running reads of the old table (milliseconds); gives up
  --    after 30 s rather than stall the site, and the old snapshot stays.
  PERFORM set_config('lock_timeout', '30s', true);
  LOCK TABLE public.listing_card IN ACCESS EXCLUSIVE MODE;
  DROP TABLE public.listing_card;
  ALTER TABLE card_build.listing_card SET SCHEMA public;
  PERFORM set_config('lock_timeout', '0', true);
END $$;
