-- 018_estimate.sql — the price check for an ad we don't have yet (the bot reads it
-- live from 999.md). Same rules as refresh_listing_similar() in 011_similar.sql,
-- for one set of values instead of a listing id, so the site and the bot can't
-- drift: same matches (similar_base), same zone -> 2 km -> city widening under 8
-- matches, no verdict under 5 matches or more than 50% under the median,
-- under <= 0.9 x median, over >= 1.1 x median. Safe to re-run.
-- p_exclude: a listing id to leave out (tests compare with listing_card).
CREATE OR REPLACE FUNCTION public.similar_estimate(
  p_offer TEXT, p_kind TEXT, p_rooms INTEGER, p_m2 NUMERIC, p_price NUMERIC,
  p_housing TEXT, p_city TEXT, p_zone TEXT, p_lat FLOAT8, p_lon FLOAT8,
  p_exclude INTEGER DEFAULT NULL)
RETURNS TABLE (n INTEGER, scope TEXT, median NUMERIC, diff_pct NUMERIC, verdict TEXT)
LANGUAGE sql STABLE AS $$
  WITH a AS (
    SELECT
      CASE WHEN p_offer = 'Vând' THEN p_price / nullif(p_m2, 0) ELSE p_price END AS v,
      CASE WHEN p_kind IN ('house','duplex','townhouse') THEN -1 ELSE coalesce(p_rooms, -2) END AS rk,
      CASE WHEN p_offer IN ('Vând','De închiriat lunar') THEN coalesce(p_housing, '') ELSE '' END AS hk
  ),
  m AS (
    SELECT b.v AS mv,
      CASE WHEN b.zone IS NOT DISTINCT FROM p_zone THEN 0
           WHEN public.distance_m(p_lat, p_lon, b.lat, b.lon) <= 2000 THEN 1
           ELSE 2 END AS scope
    FROM public.similar_base() b, a
    WHERE b.offer_type = p_offer AND b.property_kind = p_kind AND b.rk = a.rk AND b.hk = a.hk
      AND b.city = coalesce(p_city, '') AND b.m2 BETWEEN p_m2 * 0.75 AND p_m2 * 1.25
      AND b.id IS DISTINCT FROM p_exclude
  ),
  pick AS (
    SELECT CASE WHEN count(*) FILTER (WHERE scope = 0) >= 8 THEN 0
                WHEN count(*) FILTER (WHERE scope <= 1) >= 8 THEN 1
                ELSE 2 END AS s
    FROM m
  ),
  st AS (
    SELECT pick.s, count(*)::int AS n,
      percentile_cont(0.5) WITHIN GROUP (ORDER BY m.mv)::numeric AS med
    FROM m, pick WHERE m.scope <= pick.s
    GROUP BY pick.s
  )
  SELECT st.n, (ARRAY['zone','2km','city'])[st.s + 1], round(st.med, 2),
    round((a.v / nullif(st.med, 0) - 1) * 100, 1),
    CASE WHEN st.n < 5 OR a.v < st.med * 0.5 THEN NULL
         WHEN a.v <= st.med * 0.9 THEN 'under'
         WHEN a.v >= st.med * 1.1 THEN 'over'
         ELSE 'fair' END
  FROM st, a
$$;
