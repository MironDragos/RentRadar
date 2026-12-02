/** /v2 market endpoints: deals, price drops, facets, zones, stats. */
import type { Router } from "express";
import { DB } from "../db/db.js";
import { notJunk } from "../stats/zoneStats.js";
import { CARD_COLUMNS, DEFAULT_CITY, buildWhere, parseListingFilters, toCard } from "./listingFilters.js";
import { slugify } from "./slug.js";
import { handle, notFound } from "./handle.js";

const SECTORS = ["Botanica", "Buiucani", "Centru", "Ciocana", "Râșcani"];
const ZONE_MIN_ACTIVE = 20;
const DROPS_WINDOW_DAYS = 30;
const TREND_DAYS = 90;
const ZONE_PAGE_ITEMS = 6;

const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const round = (v: unknown, digits = 0) => {
  const x = n(v);
  return x === null ? null : Number(x.toFixed(digits));
};
/** City slug from the query; null means every city (city=all). */
const citySlug = (q: Record<string, unknown>): string | null => {
  const c = typeof q.city === "string" && q.city.trim() ? q.city.trim().toLowerCase() : DEFAULT_CITY;
  return c === "all" ? null : c;
};

/** Paginated card list for a filter set plus an extra condition. */
async function cardPage(q: Record<string, unknown>, extra: string, order: string, extraParams: unknown[] = []) {
  const f = parseListingFilters(q);
  const w = buildWhere(f);
  const params = [...w.params];
  const shift = (sql: string) => sql.replace(/\$x(\d+)/g, (_, i) => `$${params.length + Number(i)}`);
  const where = `${w.sql} AND ${shift(extra)}`;
  params.push(...extraParams);
  const k = params.length;
  const [items, total] = await Promise.all([
    DB.query(
      `SELECT ${CARD_COLUMNS} FROM listing_card ${where} ORDER BY ${order} LIMIT $${k + 1} OFFSET $${k + 2}`,
      [...params, f.pageSize, (f.page - 1) * f.pageSize],
    ),
    DB.query(`SELECT count(*)::int AS n FROM listing_card ${where}`, params),
  ]);
  return { items: items.rows.map(toCard), total: total.rows[0].n, page: f.page, pageSize: f.pageSize };
}

/** Sale €/m² trend for apartments (weighted over groups) from zone_daily_stats. */
async function saleTrend(city: string, zone: string | null) {
  const r = await DB.query(
    `SELECT to_char(date, 'YYYY-MM-DD') AS date,
            round(sum(avg_price_m2 * count) / nullif(sum(count), 0)) AS avg_m2,
            bool_or(estimated) AS estimated
     FROM zone_daily_stats
     WHERE ($1::text IS NULL OR slugify(city) = $1) AND ($2::text IS NULL OR zone = $2)
       AND kind_group = 'apartments' AND offer_type = 'Vând'
       AND date >= CURRENT_DATE - $3::int
     GROUP BY date ORDER BY date`,
    [city, zone, TREND_DAYS],
  );
  return r.rows.map((x) => ({ date: x.date, avgM2: Number(x.avg_m2), estimated: x.estimated }));
}

const START_TOLERANCE_DAYS = 3;
const dayNum = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86_400_000;

/** Change of the sale €/m² over 30 days, in %; null without both ends. */
export function change30d(trend: { date: string; avgM2: number }[]): number | null {
  if (trend.length < 2) return null;
  const last = trend[trend.length - 1]!;
  const target = dayNum(last.date) - 30;
  // The day 30 days back, or one within 3 days of it; never a much later day.
  const start = trend
    .filter((t) => Math.abs(dayNum(t.date) - target) <= START_TOLERANCE_DAYS)
    .sort((a, b) => Math.abs(dayNum(a.date) - target) - Math.abs(dayNum(b.date) - target))[0];
  if (!start || !start.avgM2) return null;
  return round(((last.avgM2 - start.avgM2) / start.avgM2) * 100, 1);
}

/** Active canonical apartments-and-houses numbers for a city, optionally one zone. */
const ZONE_NUMBERS = `
  count(*)::int AS active,
  round(avg(price_per_m2) FILTER (WHERE kind_group = 'apartments' AND offer_type = 'Vând'
        AND ${notJunk("price_per_m2")})) AS sale_avg_m2,
  round(avg(price) FILTER (WHERE kind_group = 'apartments' AND offer_type = 'De închiriat lunar'
        AND ${notJunk("price_per_m2")})) AS rent_avg`;

async function byRooms(city: string, zone: string | null) {
  const r = await DB.query(
    `SELECT rooms_group,
            count(*) FILTER (WHERE offer_type = 'Vând')::int AS count,
            round(avg(price_per_m2) FILTER (WHERE offer_type = 'Vând' AND ${notJunk("price_per_m2")})) AS sale_avg_m2,
            round(avg(price) FILTER (WHERE offer_type = 'De închiriat lunar' AND ${notJunk("price_per_m2")})) AS rent_avg
     FROM listing_card
     WHERE canonical_id IS NULL AND active AND kind_group = 'apartments'
       AND ($1::text IS NULL OR slugify(city) = $1) AND ($2::text IS NULL OR zone = $2)
     GROUP BY rooms_group ORDER BY rooms_group`,
    [city, zone],
  );
  return r.rows.map((x) => ({ rooms_group: x.rooms_group, count: x.count, saleAvgM2: n(x.sale_avg_m2), rentAvg: n(x.rent_avg) }));
}

/** A deal is at least 5% under its group's average; less is noise. */
const DEAL_MIN_PCT = 5;
const DEAL_WHERE = `discount_pct >= ${DEAL_MIN_PCT}`;

export function mountMarket(v2: Router) {
  v2.get(
    "/deals",
    handle(async (req, res) => {
      res.json(await cardPage(req.query as Record<string, unknown>, DEAL_WHERE,
        "discount_pct DESC, id DESC"));
    }),
  );

  v2.get(
    "/price-drops",
    handle(async (req, res) => {
      const q = req.query as Record<string, unknown>;
      const minPct = Number(q.minDropPct);
      const pct = Number.isFinite(minPct) && minPct > 0 ? minPct : 0;
      res.json(await cardPage(q,
        `last_drop_date >= CURRENT_DATE - $x1::int
         AND last_drop_amount * 100 >= $x2::numeric * (price + last_drop_amount)`,
        "last_drop_date DESC, last_drop_amount DESC, id DESC", [DROPS_WINDOW_DAYS, pct]));
    }),
  );

  v2.get(
    "/facets",
    handle(async (req, res) => {
      const f = parseListingFilters(req.query as Record<string, unknown>);
      const all = buildWhere(f);
      const noZone = buildWhere(f, { zones: true });
      const noCity = buildWhere(f, { zones: true, city: true });
      const [cities, zones, ranges] = await Promise.all([
        DB.query(`SELECT city AS name, count(*)::int AS count FROM listing_card ${noCity.sql}
                  AND city IS NOT NULL GROUP BY city ORDER BY count DESC`, noCity.params),
        DB.query(`SELECT zone AS name, city, count(*)::int AS count FROM listing_card ${noZone.sql}
                  AND zone IS NOT NULL GROUP BY zone, city ORDER BY count DESC`, noZone.params),
        DB.query(`SELECT min(price) AS pmin, max(price) AS pmax, min(m2) AS mmin, max(m2) AS mmax,
                         min(land_area) AS lmin, max(land_area) AS lmax
                  FROM listing_card ${all.sql}`, all.params),
      ]);
      const r = ranges.rows[0];
      res.json({
        cities: cities.rows.map((c) => ({ name: c.name, slug: slugify(c.name), count: c.count })),
        zones: zones.rows.map((z) => ({
          name: z.name, slug: slugify(z.name), count: z.count,
          group: z.city !== "Chișinău" ? "other" : SECTORS.includes(z.name) ? "sector" : "suburb",
        })),
        price: { min: n(r.pmin), max: n(r.pmax) },
        m2: { min: n(r.mmin), max: n(r.mmax) },
        land: { min: n(r.lmin), max: n(r.lmax) },
      });
    }),
  );

  v2.get(
    "/zones",
    handle(async (req, res) => {
      const city = citySlug(req.query as Record<string, unknown>);
      const r = await DB.query(
        `SELECT zone AS name, ${ZONE_NUMBERS} FROM listing_card
         WHERE canonical_id IS NULL AND active AND offer_type <> 'De închiriat pe zi'
           AND ($1::text IS NULL OR slugify(city) = $1) AND zone IS NOT NULL
         GROUP BY zone ORDER BY active DESC`,
        [city],
      );
      const big = r.rows.filter((z) => z.active >= ZONE_MIN_ACTIVE);
      const small = r.rows.filter((z) => z.active < ZONE_MIN_ACTIVE);
      const zones = await Promise.all(big.map(async (z) => ({
        name: z.name, slug: slugify(z.name), active: z.active,
        saleAvgM2: n(z.sale_avg_m2), rentAvg: n(z.rent_avg),
        change30dPct: change30d(await saleTrend(city, z.name)),
      })));
      res.json({ zones, other: { zones: small.length, active: small.reduce((s, z) => s + z.active, 0) } });
    }),
  );

  v2.get(
    "/zones/:slug",
    handle(async (req, res) => {
      const q = req.query as Record<string, unknown>;
      const city = citySlug(q);
      const found = await DB.query(
        `SELECT zone, city FROM listing WHERE ($1::text IS NULL OR slugify(city) = $1) AND slugify(zone) = $2 LIMIT 1`,
        [city, String(req.params.slug).toLowerCase()],
      );
      const z = found.rows[0];
      if (!z) return notFound(res);
      // From here on, the zone's own city (city=all may have matched any).
      const zc = slugify(z.city);

      const [numbers, trend, rooms, deals, newest] = await Promise.all([
        DB.query(
          `SELECT ${ZONE_NUMBERS} FROM listing_card
           WHERE canonical_id IS NULL AND active AND offer_type <> 'De închiriat pe zi'
             AND ($1::text IS NULL OR slugify(city) = $1) AND zone = $2`,
          [zc, z.zone],
        ),
        saleTrend(zc, z.zone),
        byRooms(zc, z.zone),
        cardPage({ ...q, city: zc, zones: slugify(z.zone), limit: String(ZONE_PAGE_ITEMS) }, DEAL_WHERE,
          "discount_pct DESC, id DESC"),
        cardPage({ ...q, city: zc, zones: slugify(z.zone), limit: String(ZONE_PAGE_ITEMS), sort: "newest" }, "true",
          "first_seen DESC NULLS LAST, id DESC"),
      ]);
      const x = numbers.rows[0];
      res.json({
        zone: { name: z.zone, slug: slugify(z.zone), city: z.city },
        numbers: { active: x.active, saleAvgM2: n(x.sale_avg_m2), rentAvg: n(x.rent_avg), change30dPct: change30d(trend) },
        trend, byRooms: rooms, deals: deals.items, newest: newest.items,
      });
    }),
  );

  v2.get(
    "/stats",
    handle(async (req, res) => {
      const city = citySlug(req.query as Record<string, unknown>);
      const base = `canonical_id IS NULL AND ($1::text IS NULL OR slugify(city) = $1)`;
      const [totals, trendSale, trendRent, rooms, housing, houses, supply] = await Promise.all([
        DB.query(
          `SELECT count(*) FILTER (WHERE active AND offer_type <> 'De închiriat pe zi')::int AS active,
                  count(*) FILTER (WHERE active AND offer_type = 'Vând')::int AS sale,
                  count(*) FILTER (WHERE active AND offer_type = 'De închiriat lunar')::int AS rent,
                  count(*) FILTER (WHERE first_seen = CURRENT_DATE)::int AS new_today,
                  count(*) FILTER (WHERE active AND last_drop_date >= CURRENT_DATE - 7)::int AS drops7,
                  round(avg(price_per_m2) FILTER (WHERE active AND kind_group = 'apartments'
                        AND offer_type = 'Vând' AND ${notJunk("price_per_m2")})) AS sale_avg_m2,
                  round(avg(price) FILTER (WHERE active AND kind_group = 'apartments'
                        AND offer_type = 'De închiriat lunar' AND ${notJunk("price_per_m2")})) AS rent_avg
           FROM listing_card WHERE ${base}`,
          [city],
        ),
        saleTrend(city, null),
        DB.query(
          `SELECT to_char(date, 'YYYY-MM-DD') AS date,
                  round(sum(avg_price * count) / nullif(sum(count), 0)) AS avg, bool_or(estimated) AS estimated
           FROM zone_daily_stats
           WHERE ($1::text IS NULL OR slugify(city) = $1) AND kind_group = 'apartments' AND offer_type = 'De închiriat lunar'
             AND date >= CURRENT_DATE - $2::int
           GROUP BY date ORDER BY date`,
          [city, TREND_DAYS],
        ),
        byRooms(city, null),
        DB.query(
          `SELECT housing_type, count(*)::int AS count, round(avg(price_per_m2)) AS sale_avg_m2
           FROM listing_card
           WHERE ${base} AND active AND kind_group = 'apartments' AND offer_type = 'Vând'
             AND housing_type IS NOT NULL AND housing_type <> '' AND ${notJunk("price_per_m2")}
           GROUP BY housing_type ORDER BY count DESC`,
          [city],
        ),
        DB.query(
          `SELECT count(*) FILTER (WHERE active)::int AS active,
                  round(avg(price_per_m2) FILTER (WHERE active AND offer_type = 'Vând' AND ${notJunk("price_per_m2")})) AS sale_avg_m2,
                  round(avg(price) FILTER (WHERE active AND offer_type = 'Vând' AND ${notJunk("price_per_m2")})) AS sale_avg,
                  round(avg(price) FILTER (WHERE active AND offer_type = 'De închiriat lunar')) AS rent_avg
           FROM listing_card WHERE ${base} AND kind_group = 'houses'`,
          [city],
        ),
        DB.query(
          `WITH days AS (SELECT d::date AS d FROM generate_series(CURRENT_DATE - $2::int, CURRENT_DATE, interval '1 day') d),
           new_per_day AS (
             SELECT first_seen AS d, count(*)::int AS n FROM listing_card
             WHERE canonical_id IS NULL AND ($1::text IS NULL OR slugify(city) = $1) AND first_seen >= CURRENT_DATE - $2::int
             GROUP BY first_seen),
           active_per_day AS (
             SELECT date AS d, sum(count)::int AS n FROM zone_daily_stats
             WHERE ($1::text IS NULL OR slugify(city) = $1) AND date >= CURRENT_DATE - $2::int GROUP BY date)
           SELECT to_char(days.d, 'YYYY-MM-DD') AS date, coalesce(np.n, 0) AS new_count, ap.n AS active_count
           FROM days LEFT JOIN new_per_day np ON np.d = days.d LEFT JOIN active_per_day ap ON ap.d = days.d
           ORDER BY days.d`,
          [city, TREND_DAYS],
        ),
      ]);
      const t = totals.rows[0];
      const h = houses.rows[0];
      res.json({
        totals: {
          active: t.active, sale: t.sale, rent: t.rent, newToday: t.new_today, dropsLast7Days: t.drops7,
          saleAvgM2: n(t.sale_avg_m2), rentAvg: n(t.rent_avg), change30dPct: change30d(trendSale),
        },
        trendSale,
        trendRent: trendRent.rows.map((x) => ({ date: x.date, avg: Number(x.avg), estimated: x.estimated })),
        byRooms: rooms,
        byHousing: housing.rows.map((x) => ({ housing_type: x.housing_type, count: x.count, saleAvgM2: n(x.sale_avg_m2) })),
        houses: { active: h.active, saleAvgM2: n(h.sale_avg_m2), saleAvg: n(h.sale_avg), rentAvg: n(h.rent_avg) },
        supply: supply.rows.map((x) => ({ date: x.date, newCount: x.new_count, activeCount: x.active_count })),
      });
    }),
  );
}
