-- 024_junk_prices.sql — retire listings whose price fails the sanity rules added
-- on 2026-12-12 (src/scraper/parseCommon.ts), and keep them retired. Safe to re-run.
--
-- The scraper rejects these prices for new ads; rows stored before the rules stay.
-- Setting active = false by hand didn't stick: the next run's "seen on the list"
-- update set active = true again. That update (and the other "seen" ones) now set
-- active = NOT junk_price(...), so these rows stay off the site, the deals and the
-- price check until the seller fixes the price (a new price is re-read and saved).
--
-- Only the new rules: rows that break the older ones (legacy data) are left alone.
CREATE OR REPLACE FUNCTION public.junk_price(offer_type TEXT, property_kind TEXT, price NUMERIC, m2 NUMERIC)
RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(
    -- Daily rent under 15 €: an hourly price or bait (MIN_DAILY_RENT).
    (offer_type = 'De închiriat pe zi' AND price < 15)
    -- Monthly rent of a flat or room above 50 €/m² (MAX_MONTHLY_RENT_PER_M2).
    OR (offer_type = 'De închiriat lunar' AND property_kind IN ('apartment', 'room')
        AND m2 > 0 AND price / m2 > 50),
    false)
$$;

-- 167 active rows on 2026-12-12 (163 daily rents under 15 €, 3 flats and 1 room
-- above 50 €/m² a month).
UPDATE public.listing SET active = false
WHERE active AND public.junk_price(offer_type, property_kind, price, m2);
