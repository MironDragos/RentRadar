-- 006_dedup_index.sql — repost lookup also matches inactive ads now.
DROP INDEX IF EXISTS public.idx_listing_dedup;
CREATE INDEX IF NOT EXISTS idx_listing_repost
  ON public.listing (lower(street), house_number, rooms, floor, offer_type);
