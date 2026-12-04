-- 015_copies_strict.sql — a stricter test for "copy of the same flat". Safe to re-run.
--
-- 014 grouped ads with the same offer, kind, city, zone, rooms, m², price and
-- floor. Checked on production (2026-12-04): half of those "copies" were in
-- another building: another house number (1 893), another number of floors
-- in the block (1 216), 300+ m away on the map (1 370). Round numbers (50 m²,
-- 2nd floor, 50 000 €) are common, so different flats matched. The ads must now
-- also agree on the building; that leaves 3 495 copies instead of 6 269, and a
-- sample of the doubtful ones was nearly all real copies.
-- Otherwise the view is the one from 014_data_quality.sql.

CREATE OR REPLACE VIEW public.listing_enriched WITH (security_invoker = on) AS
WITH copies AS MATERIALIZED (
  SELECT id,
    first_value(id) OVER g AS rep,
    count(*) OVER g AS n,
    min(least(first_date, posted_at::date)) OVER g AS group_first
  FROM (
    SELECT id, first_date, posted_at,
      concat_ws('|', offer_type, property_kind, coalesce(city, '-'), coalesce(zone, '-'),
        coalesce(rooms::text, '-'), m2::text, price::text, coalesce(floor::text, '-'),
        coalesce(land_area::text, '-'), coalesce(levels::text, '-'),
        -- Same building: floors in it, building type, house number (only digits,
        -- letters and "/", so "19/6" = "19 / 6"). The street is left out: it is
        -- written in Latin or Cyrillic letters ("ginta latina" / "джинта латинэ").
        coalesce(total_floors::text, '-'), coalesce(housing_type, '-'),
        coalesce(regexp_replace(lower(nullif(house_number, '')), '[^0-9a-z/]', '', 'g'), '-')) AS k
    FROM public.listing
    WHERE canonical_id IS NULL AND active
  ) x
  WINDOW g AS (PARTITION BY k ORDER BY id ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING)
),
base AS (
  SELECT l.id, l.id_extern, l.title, l.price, l.m2, l.zone, l.rooms, l.floor, l.offer_type,
    l.link, l.first_date, l.last_check, l.active, l.street, l.house_number, l.housing_type,
    l.price_original, l.currency,
    coalesce(l.canonical_id, nullif(c.rep, l.id)) AS canonical_id,
    l.property_kind, l.city, l.land_area, l.levels, l.images, l.lat, l.lon, l.total_floors,
    l.posted_at,
    CASE WHEN l.property_kind IN ('house','duplex','townhouse') THEN 'houses' ELSE 'apartments' END AS kind_group,
    CASE
      WHEN l.property_kind IN ('house','duplex','townhouse') THEN 'all'
      WHEN l.property_kind = 'room' THEN '1'
      WHEN l.rooms >= 4 THEN '4+'
      ELSE coalesce(nullif(l.rooms, 0), 1)::text
    END AS rooms_group,
    round(l.price / nullif(l.m2, 0), 2) AS price_per_m2,
    -- Only the apartment's row (rep = itself) carries the group's numbers.
    CASE WHEN c.rep = l.id THEN c.n - 1 ELSE 0 END AS copy_count,
    CASE WHEN c.rep = l.id THEN c.group_first END AS group_first
  FROM public.listing l
  LEFT JOIN copies c ON c.id = l.id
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
  -- Under half the old price is a typo (and usually fixed the next day), not a drop.
  WHERE new_price < old_price AND new_price >= old_price * 0.5
  ORDER BY property_id, date_change DESC, id DESC
),
reposts AS MATERIALIZED (
  SELECT canonical_id, count(*)::int AS n, min(first_date) AS first_date
  FROM public.listing WHERE canonical_id IS NOT NULL
  GROUP BY canonical_id
)
SELECT b.id, b.id_extern, b.title, b.price, b.m2, b.zone, b.rooms, b.floor, b.offer_type,
  b.link, b.first_date, b.last_check, b.active, b.street, b.house_number, b.housing_type,
  b.price_original, b.currency, b.canonical_id, b.property_kind, b.city, b.land_area,
  b.levels, b.images, b.lat, b.lon, b.total_floors, b.posted_at,
  b.kind_group, b.rooms_group, b.price_per_m2,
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
  (coalesce(r.n, 0) + b.copy_count)::int AS repost_count,
  -- least() skips NULLs: the earliest of this ad, its reposts, its own posted
  -- date and (for the apartment of a copy group) the copies' dates.
  least(b.first_date, r.first_date, b.posted_at::date, b.group_first) AS first_seen
FROM base b
LEFT JOIN grp g USING (city, zone, kind_group, offer_type, rooms_group)
LEFT JOIN drops d ON d.property_id = b.id
LEFT JOIN reposts r ON r.canonical_id = b.id;
