-- 008_redesign.sql — data for the redesigned site (see docs/superpowers/specs/2026-12-02-frontend-redesign-design.md)
-- Safe to re-run.

ALTER TABLE public.listing
  ADD COLUMN IF NOT EXISTS images TEXT[],
  ADD COLUMN IF NOT EXISTS lat NUMERIC(9,6),
  ADD COLUMN IF NOT EXISTS lon NUMERIC(9,6),
  ADD COLUMN IF NOT EXISTS total_floors INTEGER,
  ADD COLUMN IF NOT EXISTS posted_at TIMESTAMPTZ;

-- One spelling per place: comma-below ș/ț (999.md mixes in the old cedilla
-- ş/ţ), and "Râșcani" for the district 999.md also spells "Rîșcani".
UPDATE public.listing SET zone = translate(zone, 'şţŞŢ', 'șțȘȚ') WHERE zone ~ '[şţŞŢ]';
UPDATE public.listing SET city = translate(city, 'şţŞŢ', 'șțȘȚ') WHERE city ~ '[şţŞŢ]';
UPDATE public.listing SET zone = 'Râșcani' WHERE zone = 'Rîșcani';

-- Price history is read per listing (last drop, history chart, backfill).
CREATE INDEX IF NOT EXISTS idx_price_history_property
  ON public.price_history (property_id, date_change);

CREATE TABLE IF NOT EXISTS public.zone_daily_stats (
  date DATE NOT NULL,
  city TEXT NOT NULL,
  zone TEXT NOT NULL,
  kind_group TEXT NOT NULL,      -- 'apartments' | 'houses'
  offer_type TEXT NOT NULL,
  rooms_group TEXT NOT NULL,     -- '1' | '2' | '3' | '4+' | 'all' (houses)
  count INTEGER NOT NULL,
  avg_price NUMERIC(12,2),
  avg_price_m2 NUMERIC(10,2),
  estimated BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (date, city, zone, kind_group, offer_type, rooms_group)
);
ALTER TABLE public.zone_daily_stats ENABLE ROW LEVEL SECURITY;

-- URL slugs for cities and zones ("Poșta Veche" -> "posta-veche").
-- Must match slugify() in src/api/slug.ts.
CREATE OR REPLACE FUNCTION public.slugify(name TEXT) RETURNS TEXT
-- Accents are removed by decomposing (NFD) and dropping the combining marks
-- before lower(), so the result doesn't depend on the database locale.
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT trim(BOTH '-' FROM regexp_replace(
    translate(lower(regexp_replace(normalize(name, NFD), '[\u0300-\u036f]', '', 'g')), 'ı', 'i'),
    '[^a-z0-9]+', '-', 'g'))
$$;

-- One place that computes what every page shows about a listing:
-- €/m², its comparison group's average, discount, last drop, reposts.
-- Groups: same city, zone, kind group, offer type and room group; an average
-- needs >= 10 active canonical listings, without junk prices
-- (sale apartments < 500 €/m², houses < 300 €/m², monthly rent < 4 €/m²).
DROP VIEW IF EXISTS public.listing_enriched;
-- security_invoker: the view keeps the tables' row-level security (no anon reads).
CREATE VIEW public.listing_enriched WITH (security_invoker = on) AS
WITH base AS (
  SELECT l.*,
    CASE WHEN l.property_kind IN ('house','duplex','townhouse') THEN 'houses' ELSE 'apartments' END AS kind_group,
    CASE
      WHEN l.property_kind IN ('house','duplex','townhouse') THEN 'all'
      WHEN l.property_kind = 'room' THEN '1'
      WHEN l.rooms >= 4 THEN '4+'
      ELSE coalesce(nullif(l.rooms, 0), 1)::text
    END AS rooms_group,
    round(l.price / nullif(l.m2, 0), 2) AS price_per_m2
  FROM public.listing l
),
-- MATERIALIZED: computed once and hash-joined (otherwise re-aggregated per row).
grp AS MATERIALIZED (
  SELECT city, zone, kind_group, offer_type, rooms_group, avg(price_per_m2) AS avg_ppm
  FROM base
  WHERE canonical_id IS NULL AND active AND price_per_m2 IS NOT NULL
    AND NOT (offer_type = 'Vând' AND kind_group = 'apartments' AND price_per_m2 < 500)
    AND NOT (offer_type = 'Vând' AND kind_group = 'houses' AND price_per_m2 < 300)
    AND NOT (offer_type = 'De închiriat lunar' AND price_per_m2 < 4)
  GROUP BY city, zone, kind_group, offer_type, rooms_group
  HAVING count(*) >= 10
),
drops AS MATERIALIZED (
  SELECT DISTINCT ON (property_id) property_id, old_price - new_price AS amount, date_change
  FROM public.price_history
  WHERE new_price < old_price
  ORDER BY property_id, date_change DESC, id DESC
),
reposts AS MATERIALIZED (
  SELECT canonical_id, count(*)::int AS n, min(first_date) AS first_date
  FROM public.listing WHERE canonical_id IS NOT NULL
  GROUP BY canonical_id
)
SELECT b.*,
  round(g.avg_ppm, 2) AS zone_avg_price_m2,
  -- A junk price (ruin, land sale, typo) gets no discount, so it's never a "deal".
  CASE WHEN g.avg_ppm IS NULL OR b.price_per_m2 IS NULL
         OR (b.offer_type = 'Vând' AND b.kind_group = 'apartments' AND b.price_per_m2 < 500)
         OR (b.offer_type = 'Vând' AND b.kind_group = 'houses' AND b.price_per_m2 < 300)
         OR (b.offer_type = 'De închiriat lunar' AND b.price_per_m2 < 4)
         -- More than 50% under comparable listings is almost always a typo.
         OR b.price_per_m2 < g.avg_ppm * 0.5
       THEN NULL
       ELSE round((1 - b.price_per_m2 / nullif(g.avg_ppm, 0)) * 100, 1) END AS discount_pct,
  d.amount AS last_drop_amount,
  d.date_change AS last_drop_date,
  coalesce(r.n, 0) AS repost_count,
  least(b.first_date, r.first_date) AS first_seen
FROM base b
LEFT JOIN grp g USING (city, zone, kind_group, offer_type, rooms_group)
LEFT JOIN drops d ON d.property_id = b.id
LEFT JOIN reposts r ON r.canonical_id = b.id;
