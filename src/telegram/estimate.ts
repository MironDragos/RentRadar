// Price check for an ad we don't have yet: read it live from 999.md and compare
// it with similar_estimate() (018_estimate.sql), the site's own rules.
// The scraped ad is not saved: the nightly scrape adds it with its history.
import type { Pool } from "pg";
import { scrape as liveScrape } from "../scraper/scrape.js";
import type { CardRow } from "./card.js";

export type Scrape = typeof liveScrape;

export type EstimateResult =
  | { kind: "card"; card: CardRow }
  | { kind: "gone" }
  | { kind: "notCovered" }
  | { kind: "unavailable" };

const HOUSES = ["house", "duplex", "townhouse"];

/** Same floors as notJunk() in src/stats/zoneStats.ts. */
function isJunk(offer: string, houses: boolean, ppm: number | null): boolean {
  if (ppm === null) return false;
  if (offer === "Vând") return houses ? ppm < 300 : ppm < 500;
  if (offer === "De închiriat lunar") return ppm < 4;
  return false;
}

export async function liveEstimate(db: Pool, idExtern: string, scrape: Scrape = liveScrape): Promise<EstimateResult> {
  const link = `https://999.md/ro/${idExtern}`;
  let r: Awaited<ReturnType<Scrape>>;
  try {
    r = await scrape(link);
  } catch (err: any) {
    // scrape throws HTTP_<status> for error pages, RATE_LIMITED when 999.md slows us down.
    return /^HTTP_(404|410)$/.test(err?.message ?? "") ? { kind: "gone" } : { kind: "unavailable" };
  }
  if ("reason" in r) return r.reason.startsWith("no_adview") ? { kind: "gone" } : { kind: "notCovered" };

  const l = r.listing;
  if (l.city !== "Chișinău" || !(l.price > 0) || !(l.m2 > 0)) return { kind: "notCovered" };

  const houses = HOUSES.includes(l.property_kind);
  const ppm = Math.round((l.price / l.m2) * 100) / 100;
  const [est, photos] = await Promise.all([
    db.query(
      `SELECT n, scope, median::float AS median, diff_pct::float AS diff_pct, verdict
       FROM similar_estimate($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [l.offer_type, l.property_kind, l.rooms, l.m2, l.price, l.housing_type, l.city, l.zone, l.lat, l.lon],
    ),
    // Same rule as reusedPhotosSql() in card.ts, for an ad that isn't in a copy group.
    l.offer_type !== "Vând" && l.images.length
      ? db.query(
          `SELECT EXISTS (SELECT 1 FROM listing_card o
             WHERE o.active AND o.images && $1::text[] AND o.offer_type = $2
               AND (o.zone IS DISTINCT FROM $3 OR $4 <= o.price * 0.85)) AS reused`,
          [l.images, l.offer_type, l.zone, l.price],
        )
      : Promise.resolve({ rows: [{ reused: false }] }),
  ]);
  const e = est.rows[0];
  const card: CardRow = {
    id: 0,
    offer_type: l.offer_type,
    property_kind: l.property_kind,
    kind_group: houses ? "houses" : "apartments",
    zone: l.zone || null,
    rooms: houses ? null : l.rooms,
    m2: l.m2,
    price: l.price,
    price_per_m2: ppm,
    floor: houses ? null : l.floor,
    total_floors: houses ? null : (l.total_floors ?? null),
    land_area: houses ? l.land_area : null,
    link,
    images: l.images,
    active: true,
    verdict: e?.verdict ?? null,
    sim_median: e?.median ?? null,
    sim_diff_pct: e?.diff_pct ?? null,
    sim_n: e?.n ?? null,
    sim_scope: e?.scope ?? null,
    days: null, // no history yet
    repost_count: 0,
    drops: 0,
    drop_total: 0,
    junk: isJunk(l.offer_type, houses, ppm),
    was_copy: false,
    reused_photos: photos.rows[0].reused,
    estimate: true,
  };
  return { kind: "card", card };
}
