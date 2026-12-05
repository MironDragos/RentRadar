/**
 * Data for the v3 pages: the home page (/v2/home) and the extended
 * statistics (/v2/market/:tab). Everything reads the nightly listing_card
 * snapshot and zone_daily_stats; the CDN keeps answers for an hour.
 */
import type { Router } from "express";
import { DB } from "../db/db.js";
import { notJunk } from "../stats/zoneStats.js";
import { SECTOR_MIN } from "../stats/trend.js";
import { DEFAULT_CITY } from "./listingFilters.js";
import { slugify } from "./slug.js";
import { handle, notFound } from "./handle.js";

/** Time charts start here: the first full month of data (data starts 2026-08-24). */
const TREND_FROM = "2026-09-01";
const HOME_ZONE_MIN = 20;
const SUPPLY_WEEKS = 12;

const med = (expr: string) => `percentile_cont(0.5) WITHIN GROUP (ORDER BY ${expr})`;
const pctl = (p: number, expr: string) => `percentile_cont(${p}) WITHIN GROUP (ORDER BY ${expr})`;
const n = (v: unknown, digits = 0) => (v === null || v === undefined ? null : Number(Number(v).toFixed(digits)));
const share = (part: number, whole: number) => (whole ? Math.round((100 * part) / whole) : null);
const JUNK_OK = notJunk("price_per_m2");

/** Site order: monthly rent → sale flats → houses → daily rent. */
const SERVICE = `CASE
  WHEN offer_type = 'De închiriat lunar' THEN 'rent'
  WHEN offer_type = 'Vând' AND kind_group = 'apartments' THEN 'sale'
  WHEN offer_type = 'Vând' AND kind_group = 'houses' THEN 'houses'
  WHEN offer_type = 'De închiriat pe zi' THEN 'daily' END`;
const ORDER = ["rent", "sale", "houses", "daily"] as const;

const citySlug = (q: Record<string, unknown>) =>
  typeof q.city === "string" && /^[a-z0-9-]+$/.test(q.city) ? q.city : DEFAULT_CITY;

/** One map-free object per room group: { "1": 350, "2": 450, … }. */
const roomsObj = (row: Record<string, unknown>, prefix: string, keys: string[], digits = 0) =>
  Object.fromEntries(keys.map((k) => [k === "4" ? "4+" : k, n(row[`${prefix}${k}`], digits)]));

type Tab = { where: string; value: string; sale: boolean; houses: boolean; kind: string; offer: string };
const TABS: Record<string, Tab> = {
  chirie: { where: "offer_type = 'De închiriat lunar'", value: "price", sale: false, houses: false, kind: "apartments", offer: "De închiriat lunar" },
  vanzare: { where: "offer_type = 'Vând' AND kind_group = 'apartments'", value: "price_per_m2", sale: true, houses: false, kind: "apartments", offer: "Vând" },
  case: { where: "offer_type = 'Vând' AND kind_group = 'houses'", value: "price_per_m2", sale: true, houses: true, kind: "houses", offer: "Vând" },
  zi: { where: "offer_type = 'De închiriat pe zi'", value: "price", sale: false, houses: false, kind: "apartments", offer: "De închiriat pe zi" },
};

export function mountV3(v2: Router) {
  v2.get(
    "/home",
    handle(async (req, res) => {
      const city = citySlug(req.query as Record<string, unknown>);
      const base = `FROM listing_card WHERE canonical_id IS NULL AND active AND slugify(city) = $1`;
      const [services, photos, zones, trend] = await Promise.all([
        DB.query(
          `SELECT svc, count(*)::int AS n, count(*) FILTER (WHERE verdict = 'under')::int AS under,
                  ${med("price")} FILTER (WHERE rooms_group = '1' AND ${JUNK_OK}) AS typ1,
                  ${med("price")} FILTER (WHERE rooms_group = '2' AND ${JUNK_OK}) AS typ2,
                  ${med("price")} FILTER (WHERE ${JUNK_OK}) AS typ,
                  ${med("price_per_m2")} FILTER (WHERE ${JUNK_OK}) AS ppm
           FROM (SELECT *, ${SERVICE} AS svc ${base}) b WHERE svc IS NOT NULL GROUP BY svc`,
          [city],
        ),
        DB.query(
          `SELECT DISTINCT ON (svc) svc, id, images[1] AS thumb
           FROM (SELECT *, ${SERVICE} AS svc ${base}) b
           WHERE svc IS NOT NULL AND cardinality(images) > 0 AND verdict = 'under'
           ORDER BY svc, sim_n DESC, id`,
          [city],
        ),
        DB.query(
          `SELECT zone, round(${med("lat::float8")}::numeric, 6) AS lat, round(${med("lon::float8")}::numeric, 6) AS lon,
                  count(*)::int AS n,
                  ${["1", "2", "3"].map((r) => `${med("price")} FILTER (WHERE offer_type = 'De închiriat lunar' AND kind_group = 'apartments' AND rooms_group = '${r}' AND ${JUNK_OK}) AS rent${r}`).join(",\n")},
                  ${["1", "2"].map((r) => `${med("price")} FILTER (WHERE offer_type = 'De închiriat pe zi' AND rooms_group = '${r}') AS daily${r}`).join(",\n")},
                  ${["1", "2", "3"].map((r) => `${med("price_per_m2")} FILTER (WHERE offer_type = 'Vând' AND kind_group = 'apartments' AND rooms_group = '${r}' AND ${JUNK_OK}) AS ppm${r},
                  ${med("price")} FILTER (WHERE offer_type = 'Vând' AND kind_group = 'apartments' AND rooms_group = '${r}' AND ${JUNK_OK}) AS sale${r}`).join(",\n")},
                  ${med("price")} FILTER (WHERE offer_type = 'Vând' AND kind_group = 'houses' AND ${JUNK_OK}) AS house
           ${base} AND zone IS NOT NULL AND lat IS NOT NULL
           GROUP BY zone HAVING count(*) >= ${HOME_ZONE_MIN} ORDER BY count(*) DESC`,
          [city],
        ),
        DB.query(
          `SELECT to_char(date_trunc('month', date), 'YYYY-MM') AS month,
                  round(sum(avg_price_m2 * count) / nullif(sum(count), 0)) AS ppm
           FROM zone_daily_stats
           WHERE slugify(city) = $1 AND kind_group = 'apartments' AND offer_type = 'Vând' AND date >= $2::date
           GROUP BY 1 ORDER BY 1`,
          [city, TREND_FROM],
        ),
      ]);
      const by = new Map(services.rows.map((r) => [r.svc, r]));
      const photo = new Map(photos.rows.map((r) => [r.svc, r]));
      res.json({
        services: ORDER.map((key) => {
          const r = by.get(key) ?? { n: 0, under: 0 };
          const typical = key === "rent" ? r.typ2 : key === "daily" ? r.typ1 : r.typ;
          return {
            key, n: r.n, under: r.under, typical: n(typical), typicalPpm: n(r.ppm),
            photo: photo.get(key) ? { id: photo.get(key).id, thumb: photo.get(key).thumb } : null,
          };
        }),
        zones: zones.rows.map((z) => ({
          zone: z.zone, slug: slugify(z.zone), lat: Number(z.lat), lon: Number(z.lon), n: z.n,
          rent: roomsObj(z, "rent", ["1", "2", "3"]), daily: roomsObj(z, "daily", ["1", "2"]),
          salePpm: roomsObj(z, "ppm", ["1", "2", "3"]), salePrice: roomsObj(z, "sale", ["1", "2", "3"]),
          house: n(z.house),
        })),
        trend: trend.rows.map((t) => ({ month: t.month, ppm: n(t.ppm) })),
      });
    }),
  );

  v2.get(
    "/market/:tab",
    handle(async (req, res) => {
      const tab = TABS[String(req.params.tab)];
      if (!tab) return notFound(res);
      const q = req.query as Record<string, unknown>;
      const city = citySlug(q);
      const zone = typeof q.zone === "string" && /^[a-z0-9-]+$/.test(q.zone) ? q.zone : null;
      const base = `canonical_id IS NULL AND active AND slugify(city) = $1 AND ${tab.where}`;
      const inZone = `($2::text IS NULL OR slugify(zone) = $2)`;
      const v = tab.value;
      const rooms = ["1", "2", "3", "4+"];

      const [key, sectors, roomRows, trend, supply, cuts, yieldRows] = await Promise.all([
        DB.query(
          `SELECT count(*)::int AS n, count(*) FILTER (WHERE verdict = 'under')::int AS under,
                  count(*) FILTER (WHERE verdict IS NOT NULL)::int AS judged,
                  count(*) FILTER (WHERE last_drop_amount > 0)::int AS cut,
                  count(*) FILTER (WHERE first_seen >= CURRENT_DATE - 7)::int AS new7,
                  ${med("price")} FILTER (WHERE ${JUNK_OK}) AS median,
                  ${med("price_per_m2")} FILTER (WHERE ${JUNK_OK}) AS ppm
           FROM listing_card WHERE ${base} AND ${inZone}`,
          [city, zone],
        ),
        DB.query(
          `SELECT zone, count(*)::int AS n,
                  round(${med("lat::float8")}::numeric, 6) AS lat, round(${med("lon::float8")}::numeric, 6) AS lon,
                  ${med("price")} AS median, ${med("price_per_m2")} AS ppm,
                  ${pctl(0.2, v)} AS p20, ${pctl(0.8, v)} AS p80,
                  ${rooms.map((r, i) => `${med("price")} FILTER (WHERE rooms_group = '${r}') AS r${i + 1}`).join(", ")},
                  ${med(v)} FILTER (WHERE housing_type ILIKE 'Construc%') AS new_build,
                  ${med(v)} FILTER (WHERE housing_type = 'Secundar') AS old_build,
                  ${med("m2")} AS m2, ${med("land_area")} AS land
           FROM listing_card WHERE ${base} AND zone IS NOT NULL AND ${JUNK_OK}
           GROUP BY zone HAVING count(*) >= ${SECTOR_MIN} ORDER BY count(*) DESC`,
          [city],
        ),
        DB.query(
          `SELECT rooms_group AS rooms, count(*)::int AS n, ${med("price")} AS median, ${med("price_per_m2")} AS ppm
           FROM listing_card WHERE ${base} AND ${inZone} AND kind_group = 'apartments' AND ${JUNK_OK}
           GROUP BY rooms_group ORDER BY rooms_group`,
          [city, zone],
        ),
        DB.query(
          `SELECT to_char(date_trunc('month', date), 'YYYY-MM') AS month,
                  round(sum(${tab.offer === "De închiriat pe zi" ? "avg_price" : "avg_price_m2"} * count) / nullif(sum(count), 0), 1) AS city_value,
                  round(sum(${tab.offer === "De închiriat pe zi" ? "avg_price" : "avg_price_m2"} * count) FILTER (WHERE slugify(zone) = $5)
                        / nullif(sum(count) FILTER (WHERE slugify(zone) = $5), 0), 1) AS zone_value
           FROM zone_daily_stats
           WHERE slugify(city) = $1 AND kind_group = $2 AND offer_type = $3 AND date >= $4::date
           GROUP BY 1 ORDER BY 1`,
          [city, tab.kind, tab.offer, TREND_FROM, zone],
        ),
        DB.query(
          `SELECT to_char(date_trunc('week', first_seen), 'YYYY-MM-DD') AS week, count(*)::int AS new_ads
           FROM listing_card
           WHERE canonical_id IS NULL AND slugify(city) = $1 AND ${tab.where} AND ${inZone}
             AND first_seen >= date_trunc('week', CURRENT_DATE) - make_interval(weeks => $3::int)
           GROUP BY 1 ORDER BY 1`,
          [city, zone, SUPPLY_WEEKS],
        ),
        DB.query(
          `SELECT count(*)::int AS n, count(*) FILTER (WHERE last_drop_amount > 0)::int AS cut,
                  ${med("100.0 * last_drop_amount / (price + last_drop_amount)")} FILTER (WHERE last_drop_amount > 0) AS pct,
                  ${med("d.days")} FILTER (WHERE d.days >= 0) AS days,
                  count(*) FILTER (WHERE repost_count > 0)::int AS reposted
           FROM listing_card c
           LEFT JOIN LATERAL (
             SELECT min(ph.date_change) - c.first_seen AS days FROM price_history ph
             WHERE ph.property_id = c.id AND ph.new_price < ph.old_price) d ON true
           WHERE ${base} AND ${inZone}`,
          [city, zone],
        ),
        tab.houses || tab.offer === "De închiriat pe zi"
          ? Promise.resolve({ rows: [] as Record<string, unknown>[] })
          : DB.query(
            `SELECT zone,
                    ${["1", "2", "3"].map((r) => `${med("price")} FILTER (WHERE offer_type = 'De închiriat lunar' AND rooms_group = '${r}') AS rent${r},
                    ${med("price")} FILTER (WHERE offer_type = 'Vând' AND rooms_group = '${r}') AS sale${r}`).join(",\n")}
             FROM listing_card
             WHERE canonical_id IS NULL AND active AND slugify(city) = $1 AND kind_group = 'apartments'
               AND offer_type IN ('Vând', 'De închiriat lunar') AND zone IS NOT NULL AND ${JUNK_OK}
             GROUP BY zone HAVING count(*) >= ${SECTOR_MIN} ORDER BY count(*) DESC`,
            [city],
          ),
      ]);

      const k = key.rows[0];
      const c = cuts.rows[0];
      res.json({
        tab: String(req.params.tab),
        zone,
        key: {
          active: k.n, median: n(k.median), medianPpm: n(k.ppm, tab.sale ? 0 : 1), new7: k.new7,
          underShare: share(k.under, k.n), judgedShare: share(k.judged, k.n), cutShare: share(k.cut, k.n),
        },
        sectors: sectors.rows.map((s) => ({
          zone: s.zone, slug: slugify(s.zone), n: s.n, lat: n(s.lat, 6), lon: n(s.lon, 6),
          median: n(s.median), medianPpm: n(s.ppm, tab.sale ? 0 : 1),
          p20: n(s.p20, tab.sale || v === "price" ? 0 : 1), p80: n(s.p80, tab.sale || v === "price" ? 0 : 1),
          rooms: roomsObj(s, "r", ["1", "2", "3", "4"]),
          newBuild: n(s.new_build), oldBuild: n(s.old_build),
          ...(tab.houses ? { medianM2: n(s.m2), medianLand: n(s.land, 1) } : {}),
        })),
        rooms: roomRows.rows.map((r) => ({ rooms: r.rooms, n: r.n, median: n(r.median), medianPpm: n(r.ppm, tab.sale ? 0 : 1) })),
        trend: trend.rows.map((t) => ({ month: t.month, city: n(t.city_value, 1), zone: n(t.zone_value, 1) })),
        supply: supply.rows.map((s) => ({ week: s.week, newAds: s.new_ads })),
        cuts: {
          share: share(c.cut, c.n), medianPct: n(c.pct), medianDays: n(c.days), repostShare: share(c.reposted, c.n),
        },
        yield: yieldRows.rows.map((y) => ({
          zone: y.zone, slug: slugify(String(y.zone)),
          rooms: Object.fromEntries(["1", "2", "3"].map((r) => {
            const rent = n(y[`rent${r}`]), sale = n(y[`sale${r}`]);
            return [r, rent && sale ? Number(((1200 * rent) / sale).toFixed(1)) : null];
          })),
        })),
      });
    }),
  );
}
