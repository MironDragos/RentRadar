-- 007_houses.sql — houses (see docs/superpowers/specs/2026-12-02-houses-design.md)
-- Safe to re-run.

ALTER TABLE public.listing
  ADD COLUMN IF NOT EXISTS land_area NUMERIC(10,2),
  ADD COLUMN IF NOT EXISTS levels INTEGER;

-- Houses have no floor, and 999.md rarely gives their number of rooms.
ALTER TABLE public.listing ALTER COLUMN rooms DROP NOT NULL;
ALTER TABLE public.listing ALTER COLUMN floor DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_listing_kind_offer_city
  ON public.listing (property_kind, offer_type, city);

ALTER TABLE public.scrape_run ADD COLUMN IF NOT EXISTS links_by_category JSONB;

-- Daily stats history stays apartments + rooms only, so the graph doesn't jump.
CREATE OR REPLACE FUNCTION public.insert_daily_stats() RETURNS void
    LANGUAGE plpgsql
    AS $$
BEGIN
  INSERT INTO stats_history (
    date, total_listings, total_vanzare, total_chirie, new_today,
    avg_vanzare_m2, avg_chirie, avg_m2,
    avg_vanzare_centru, avg_vanzare_buiucani, avg_vanzare_rascani, avg_vanzare_ciocana, avg_vanzare_botanica,
    avg_vanzare_constructii_noi, avg_vanzare_secundar,
    avg_vanzare_1cam, avg_vanzare_2cam, avg_vanzare_3cam, avg_vanzare_4plus_cam
  )
  SELECT
    CURRENT_DATE,
    (SELECT COUNT(*) FROM listing WHERE property_kind IN ('apartment','room')),
    (SELECT COUNT(*) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând'),
    (SELECT COUNT(*) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type IN ('De închiriat lunar', 'De închiriat pe zi')),
    (SELECT COUNT(*) FROM listing WHERE property_kind IN ('apartment','room') AND first_date = CURRENT_DATE),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând'),
    (SELECT AVG(price) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'De închiriat lunar'),
    (SELECT AVG(m2) FROM listing WHERE property_kind IN ('apartment','room')),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând' AND zone = 'Centru'),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând' AND zone = 'Buiucani'),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând' AND zone = 'Râșcani'),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând' AND zone = 'Ciocana'),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând' AND zone = 'Botanica'),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând' AND housing_type = 'Construcţii noi'),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând' AND housing_type = 'Secundar'),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând' AND rooms = 1),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând' AND rooms = 2),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând' AND rooms = 3),
    (SELECT AVG(price/m2) FROM listing WHERE property_kind IN ('apartment','room') AND offer_type = 'Vând' AND rooms >= 4)
  ON CONFLICT (date) DO UPDATE SET
    total_listings = EXCLUDED.total_listings,
    total_vanzare = EXCLUDED.total_vanzare,
    total_chirie = EXCLUDED.total_chirie,
    new_today = EXCLUDED.new_today,
    avg_vanzare_m2 = EXCLUDED.avg_vanzare_m2,
    avg_chirie = EXCLUDED.avg_chirie,
    avg_m2 = EXCLUDED.avg_m2,
    avg_vanzare_centru = EXCLUDED.avg_vanzare_centru,
    avg_vanzare_buiucani = EXCLUDED.avg_vanzare_buiucani,
    avg_vanzare_rascani = EXCLUDED.avg_vanzare_rascani,
    avg_vanzare_ciocana = EXCLUDED.avg_vanzare_ciocana,
    avg_vanzare_botanica = EXCLUDED.avg_vanzare_botanica,
    avg_vanzare_constructii_noi = EXCLUDED.avg_vanzare_constructii_noi,
    avg_vanzare_secundar = EXCLUDED.avg_vanzare_secundar,
    avg_vanzare_1cam = EXCLUDED.avg_vanzare_1cam,
    avg_vanzare_2cam = EXCLUDED.avg_vanzare_2cam,
    avg_vanzare_3cam = EXCLUDED.avg_vanzare_3cam,
    avg_vanzare_4plus_cam = EXCLUDED.avg_vanzare_4plus_cam;
END;
$$;
