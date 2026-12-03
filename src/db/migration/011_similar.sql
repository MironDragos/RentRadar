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

-- Every (listing, similar listing) pair. scope: 0 = same zone, 1 = within 2 km,
-- 2 = elsewhere in the same city. only_id limits it to one listing.
CREATE OR REPLACE FUNCTION public.similar_pairs(only_id INTEGER DEFAULT NULL)
RETURNS TABLE (id INTEGER, match_id INTEGER, v NUMERIC, mv NUMERIC, scope INTEGER)
LANGUAGE sql STABLE AS $$
  WITH c AS MATERIALIZED (
    SELECT l.id, l.offer_type, l.property_kind, l.m2, l.zone, coalesce(l.city, '') AS city,
      l.lat::float8 AS lat, l.lon::float8 AS lon,
      CASE WHEN l.offer_type = 'Vând' THEN l.price / l.m2 ELSE l.price END AS v,
      -- Equality keys, so the join can hash on them.
      CASE WHEN l.property_kind IN ('house','duplex','townhouse') THEN -1 ELSE coalesce(l.rooms, -2) END AS rk,
      CASE WHEN l.offer_type IN ('Vând','De închiriat lunar') THEN coalesce(l.housing_type, '') ELSE '' END AS hk
    FROM public.listing_card l
    WHERE l.canonical_id IS NULL AND l.active AND l.price > 0 AND l.m2 > 0
      AND NOT (l.offer_type = 'Vând' AND l.property_kind NOT IN ('house','duplex','townhouse') AND l.price / l.m2 < 500)
      AND NOT (l.offer_type = 'Vând' AND l.property_kind IN ('house','duplex','townhouse') AND l.price / l.m2 < 300)
      AND NOT (l.offer_type = 'De închiriat lunar' AND l.price / l.m2 < 4)
  )
  SELECT a.id, b.id, a.v, b.v,
    CASE
      WHEN b.zone IS NOT DISTINCT FROM a.zone THEN 0
      WHEN 2 * 6371000 * asin(sqrt(
             power(sin(radians(b.lat - a.lat) / 2), 2)
             + cos(radians(a.lat)) * cos(radians(b.lat)) * power(sin(radians(b.lon - a.lon) / 2), 2)
           )) <= 2000 THEN 1
      ELSE 2
    END
  FROM c a
  JOIN c b ON b.offer_type = a.offer_type AND b.property_kind = a.property_kind
    AND b.rk = a.rk AND b.hk = a.hk AND b.city = a.city
    AND b.id <> a.id AND b.m2 BETWEEN a.m2 * 0.75 AND a.m2 * 1.25
  WHERE only_id IS NULL OR a.id = only_id
$$;

-- Fills the sim_* columns of listing_card from similar_pairs().
CREATE OR REPLACE FUNCTION public.refresh_listing_similar() RETURNS void
LANGUAGE sql AS $$
  UPDATE public.listing_card SET sim_n = NULL, sim_scope = NULL, sim_median = NULL,
    sim_diff_pct = NULL, sim_cheaper_share = NULL, verdict = NULL, sim_points = NULL
  WHERE sim_n IS NOT NULL;

  WITH p AS MATERIALIZED (SELECT * FROM public.similar_pairs()),
  pick AS (
    SELECT id, max(v) AS v,
      CASE WHEN count(*) FILTER (WHERE scope = 0) >= 8 THEN 0
           WHEN count(*) FILTER (WHERE scope <= 1) >= 8 THEN 1
           ELSE 2 END AS s
    FROM p GROUP BY id
  ),
  st AS (
    SELECT p.id, k.s, k.v, count(*)::int AS n,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY p.mv)::numeric AS med,
      percentile_cont(ARRAY[0,.05,.1,.15,.2,.25,.3,.35,.4,.45,.5,.55,.6,.65,.7,.75,.8,.85,.9,.95,1])
        WITHIN GROUP (ORDER BY p.mv) AS pts,
      count(*) FILTER (WHERE p.mv > k.v) AS pricier
    FROM p JOIN pick k ON k.id = p.id AND p.scope <= k.s
    GROUP BY p.id, k.s, k.v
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
