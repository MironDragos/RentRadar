import type { Queryable } from "../repositories/repositoryListings.js";

/**
 * Junk prices left out of averages (same rule as the deals comparison groups):
 * apartments for sale under €500/m², houses under €300/m², monthly rent under €2/m².
 * `ppm` is a SQL expression for price per m², `kind` for the kind group.
 */
export const notJunk = (ppm: string, kind = "kind_group", offer = "offer_type") => `
  ${ppm} IS NOT NULL
  AND NOT (${offer} = 'Vând' AND ${kind} = 'apartments' AND ${ppm} < 500)
  AND NOT (${offer} = 'Vând' AND ${kind} = 'houses' AND ${ppm} < 300)
  AND NOT (${offer} = 'De închiriat lunar' AND ${ppm} < 2)`;

/** Today's real numbers per (city, zone, kind group, offer, room group). Replaces an estimate. */
export async function recordZoneStats(db: Queryable, date: Date): Promise<number> {
  const r = await db.query(
    `INSERT INTO zone_daily_stats
       (date, city, zone, kind_group, offer_type, rooms_group, count, avg_price, avg_price_m2, estimated)
     SELECT $1::date, city, zone, kind_group, offer_type, rooms_group,
            count(*), round(avg(price), 2), round(avg(price_per_m2), 2), false
     FROM listing_enriched
     WHERE canonical_id IS NULL AND active AND city IS NOT NULL AND zone IS NOT NULL
       AND ${notJunk("price_per_m2")}
     GROUP BY city, zone, kind_group, offer_type, rooms_group
     ON CONFLICT (date, city, zone, kind_group, offer_type, rooms_group) DO UPDATE SET
       count = EXCLUDED.count, avg_price = EXCLUDED.avg_price,
       avg_price_m2 = EXCLUDED.avg_price_m2, estimated = false`,
    [localDay(date)],
  );
  return r.rowCount ?? 0;
}

/**
 * Estimated history for the `days` before `today`, from what we already know:
 * an apartment was online from its first sighting (incl. reposts) to its last
 * check, at the price in effect that day. Days with real numbers are skipped.
 */
export async function backfillZoneStats(db: Queryable, today: Date, days = 90): Promise<number> {
  const r = await db.query(
    `WITH days AS (
       SELECT d::date AS d FROM generate_series($1::date - $2::int, $1::date - 1, interval '1 day') d
       WHERE NOT EXISTS (SELECT 1 FROM zone_daily_stats z WHERE z.date = d::date AND NOT z.estimated)
     ),
     apartments AS (
       SELECT id, city, zone, kind_group, offer_type, rooms_group, m2, price,
              first_seen, coalesce(last_check, first_date) AS last_seen
       FROM listing_enriched
       WHERE canonical_id IS NULL AND city IS NOT NULL AND zone IS NOT NULL AND m2 > 0
     ),
     online AS (
       SELECT days.d, a.*,
         coalesce(
           (SELECT h.new_price FROM price_history h
             WHERE h.property_id = a.id AND h.date_change <= days.d
             ORDER BY h.date_change DESC, h.id DESC LIMIT 1),
           (SELECT h.old_price FROM price_history h
             WHERE h.property_id = a.id ORDER BY h.date_change, h.id LIMIT 1),
           a.price) AS day_price
       FROM days JOIN apartments a ON a.first_seen <= days.d AND a.last_seen >= days.d
     )
     INSERT INTO zone_daily_stats
       (date, city, zone, kind_group, offer_type, rooms_group, count, avg_price, avg_price_m2, estimated)
     SELECT d, city, zone, kind_group, offer_type, rooms_group,
            count(*), round(avg(day_price), 2), round(avg(day_price / m2), 2), true
     FROM online
     WHERE ${notJunk("(day_price / m2)")}
     GROUP BY d, city, zone, kind_group, offer_type, rooms_group
     ON CONFLICT (date, city, zone, kind_group, offer_type, rooms_group) DO NOTHING`,
    [localDay(today), days],
  );
  return r.rowCount ?? 0;
}

/** YYYY-MM-DD in local time (the scraper's day, like last_check). */
function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
