-- 009_listing_card.sql — nightly snapshot of listing_enriched for the site.
-- The view recomputes zone averages, drops and reposts on every read (~1 s on
-- Supabase); the data only changes once a night, so the API reads this table,
-- rebuilt at the end of every scrape run. Safe to re-run.
-- If listing_enriched gains columns: DROP TABLE public.listing_card and re-run.

CREATE TABLE IF NOT EXISTS public.listing_card AS
  SELECT * FROM public.listing_enriched WITH NO DATA;

CREATE UNIQUE INDEX IF NOT EXISTS listing_card_id ON public.listing_card (id);
CREATE INDEX IF NOT EXISTS listing_card_canonical ON public.listing_card (canonical_id);
CREATE INDEX IF NOT EXISTS listing_card_browse
  ON public.listing_card (offer_type, kind_group) WHERE canonical_id IS NULL AND active;

-- RLS on, no policies: only the API's owner role reads it.
ALTER TABLE public.listing_card ENABLE ROW LEVEL SECURITY;

-- Swaps the contents in one transaction: readers see the old rows until commit.
CREATE OR REPLACE FUNCTION public.refresh_listing_card() RETURNS void
LANGUAGE sql AS $$
  DELETE FROM public.listing_card;
  INSERT INTO public.listing_card SELECT * FROM public.listing_enriched;
$$;

SELECT public.refresh_listing_card();
ANALYZE public.listing_card;
