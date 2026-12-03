-- 011_similar.sql — every listing's price compared with similar listings.
-- See docs/superpowers/specs/2026-12-03-frontend-v3-design.md, "The price check".
-- Safe to re-run.
--
-- Similar = active, canonical, same offer type, same kind, same rooms (houses:
-- any), m² within ±25%, and for sales and monthly rents the same building type.
-- Compared value: €/m² for sales, the asked price for rents (monthly or per day).
-- Scope: the same zone; under 8 matches, within 2 km; under 8 again, the city.
-- Verdict against the median: ≤ −10% under, ≥ +10% over, else fair; none under
-- 5 matches, for junk prices, or more than 50% under the median (a typo).

-- New columns go after the listing_enriched ones, so
-- "INSERT INTO listing_card SELECT * FROM listing_enriched" still lines up.
ALTER TABLE public.listing_card
  ADD COLUMN IF NOT EXISTS sim_n INTEGER,
  ADD COLUMN IF NOT EXISTS sim_scope TEXT,
  ADD COLUMN IF NOT EXISTS sim_median NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS sim_diff_pct NUMERIC(6,1),
  ADD COLUMN IF NOT EXISTS sim_cheaper_share INTEGER,
  ADD COLUMN IF NOT EXISTS verdict TEXT,
  ADD COLUMN IF NOT EXISTS sim_points NUMERIC[];

CREATE INDEX IF NOT EXISTS listing_card_similar
  ON public.listing_card (offer_type, property_kind, rooms) WHERE canonical_id IS NULL AND active;

DROP FUNCTION IF EXISTS public.similar_pairs(INTEGER);

-- The listings that can be compared: active, canonical, no junk price.
-- rk/hk are equality keys (rooms, building type), so joins can hash on them.
CREATE OR REPLACE FUNCTION public.similar_base()
RETURNS TABLE (id INTEGER, offer_type TEXT, property_kind TEXT, m2 NUMERIC, zone TEXT, city TEXT,
               lat FLOAT8, lon FLOAT8, v NUMERIC, rk INTEGER, hk TEXT)
LANGUAGE sql STABLE AS $$
  SELECT l.id, l.offer_type, l.property_kind, l.m2, l.zone, coalesce(l.city, ''),
    l.lat::float8, l.lon::float8,
    CASE WHEN l.offer_type = 'Vând' THEN l.price / l.m2 ELSE l.price END,
    CASE WHEN l.property_kind IN ('house','duplex','townhouse') THEN -1 ELSE coalesce(l.rooms, -2) END,
    CASE WHEN l.offer_type IN ('Vând','De închiriat lunar') THEN coalesce(l.housing_type, '') ELSE '' END
  FROM public.listing_card l
  WHERE l.canonical_id IS NULL AND l.active AND l.price > 0 AND l.m2 > 0
    AND NOT (l.offer_type = 'Vând' AND l.property_kind NOT IN ('house','duplex','townhouse') AND l.price / l.m2 < 500)
    AND NOT (l.offer_type = 'Vând' AND l.property_kind IN ('house','duplex','townhouse') AND l.price / l.m2 < 300)
    AND NOT (l.offer_type = 'De închiriat lunar' AND l.price / l.m2 < 4)
$$;

-- Great-circle distance in metres (NULL when a point is missing).
CREATE OR REPLACE FUNCTION public.distance_m(lat1 FLOAT8, lon1 FLOAT8, lat2 FLOAT8, lon2 FLOAT8)
RETURNS FLOAT8 LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2)))
$$;

-- Every (listing, similar listing) pair for a set of listings (NULL = all).
-- scope: 0 = same zone, 1 = within 2 km, 2 = elsewhere in the same city.
CREATE OR REPLACE FUNCTION public.similar_pairs(only_ids INTEGER[] DEFAULT NULL)
RETURNS TABLE (id INTEGER, match_id INTEGER, v NUMERIC, mv NUMERIC, scope INTEGER)
LANGUAGE sql STABLE AS $$
  WITH c AS MATERIALIZED (SELECT * FROM public.similar_base())
  SELECT a.id, b.id, a.v, b.v,
    CASE WHEN b.zone IS NOT DISTINCT FROM a.zone THEN 0
         WHEN public.distance_m(a.lat, a.lon, b.lat, b.lon) <= 2000 THEN 1
         ELSE 2 END
  FROM c a
  JOIN c b ON b.offer_type = a.offer_type AND b.property_kind = a.property_kind
    AND b.rk = a.rk AND b.hk = a.hk AND b.city = a.city
    AND b.id <> a.id AND b.m2 BETWEEN a.m2 * 0.75 AND a.m2 * 1.25
  WHERE only_ids IS NULL OR a.id = ANY (only_ids)
$$;

-- Fills the sim_* columns of listing_card. The city has tens of millions of
-- pairs, so: compare everyone within their own zone first, and search 2 km /
-- the city only for listings with fewer than 8 matches in their zone.
CREATE OR REPLACE FUNCTION public.refresh_listing_similar() RETURNS void
LANGUAGE sql AS $$
  UPDATE public.listing_card SET sim_n = NULL, sim_scope = NULL, sim_median = NULL,
    sim_diff_pct = NULL, sim_cheaper_share = NULL, verdict = NULL, sim_points = NULL
  WHERE sim_n IS NOT NULL;

  WITH c AS MATERIALIZED (SELECT * FROM public.similar_base()),
  zone_stats AS MATERIALIZED (
    SELECT a.id, 0 AS s, min(a.v) AS v, count(*)::int AS n,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY b.v)::numeric AS med,
      percentile_cont(ARRAY[0,.05,.1,.15,.2,.25,.3,.35,.4,.45,.5,.55,.6,.65,.7,.75,.8,.85,.9,.95,1])
        WITHIN GROUP (ORDER BY b.v) AS pts,
      count(*) FILTER (WHERE b.v > a.v) AS pricier
    FROM c a
    JOIN c b ON b.offer_type = a.offer_type AND b.property_kind = a.property_kind
      AND b.rk = a.rk AND b.hk = a.hk AND b.city = a.city AND b.zone IS NOT DISTINCT FROM a.zone
      AND b.id <> a.id AND b.m2 BETWEEN a.m2 * 0.75 AND a.m2 * 1.25
    GROUP BY a.id
  ),
  need AS MATERIALIZED (
    SELECT array_agg(c.id) AS ids FROM c
    WHERE NOT EXISTS (SELECT 1 FROM zone_stats z WHERE z.id = c.id AND z.n >= 8)
  ),
  wide AS MATERIALIZED (SELECT p.* FROM need, public.similar_pairs(coalesce(need.ids, '{}')) p),
  pick AS (
    SELECT id, CASE WHEN count(*) FILTER (WHERE scope <= 1) >= 8 THEN 1 ELSE 2 END AS s
    FROM wide GROUP BY id
  ),
  wide_stats AS (
    SELECT w.id, k.s, min(w.v) AS v, count(*)::int AS n,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY w.mv)::numeric AS med,
      percentile_cont(ARRAY[0,.05,.1,.15,.2,.25,.3,.35,.4,.45,.5,.55,.6,.65,.7,.75,.8,.85,.9,.95,1])
        WITHIN GROUP (ORDER BY w.mv) AS pts,
      count(*) FILTER (WHERE w.mv > w.v) AS pricier
    FROM wide w JOIN pick k ON k.id = w.id AND w.scope <= k.s
    GROUP BY w.id, k.s
  ),
  st AS (
    SELECT * FROM zone_stats WHERE n >= 8
    UNION ALL SELECT * FROM wide_stats
  )
  UPDATE public.listing_card c SET
    sim_n = st.n,
    sim_scope = (ARRAY['zone','2km','city'])[st.s + 1],
    sim_median = round(st.med, 2),
    sim_diff_pct = round((st.v / nullif(st.med, 0) - 1) * 100, 1),
    sim_cheaper_share = round(10.0 * st.pricier / st.n)::int,
    verdict = CASE
      WHEN st.n < 5 OR st.v < st.med * 0.5 THEN NULL
      WHEN st.v <= st.med * 0.9 THEN 'under'
      WHEN st.v >= st.med * 1.1 THEN 'over'
      ELSE 'fair' END,
    sim_points = (SELECT array_agg(round(x::numeric, 2) ORDER BY o) FROM unnest(st.pts) WITH ORDINALITY AS u(x, o))
  FROM st WHERE c.id = st.id;
$$;

-- Swaps the contents in one transaction: readers see the old rows until commit.
CREATE OR REPLACE FUNCTION public.refresh_listing_card() RETURNS void
LANGUAGE sql AS $$
  DELETE FROM public.listing_card;
  INSERT INTO public.listing_card SELECT * FROM public.listing_enriched;
  SELECT public.refresh_listing_similar();
$$;

-- The zone pass sorts millions of pairs; with the default work_mem it spills to
-- temp disk, which ran out on Supabase in a trial. 64MB fitted (about 4 minutes).
ALTER FUNCTION public.refresh_listing_similar() SET work_mem = '64MB';
