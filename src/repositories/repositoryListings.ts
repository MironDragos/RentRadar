import type { PoolClient } from "pg";
import type { Listing } from "../types/listing.js";

/** Anything that can run a query: a Pool or a PoolClient inside a transaction. */
export type Queryable = Pick<PoolClient, "query">;

export type ListingRow = {
  id: number;
  id_extern: string;
  price: string;
  price_original: string | null;
  currency: string | null;
  canonical_id: number | null;
};

const linkFor = (idExtern: string) => `https://999.md/ro/${idExtern}`;

/** EUR difference below which a legacy price counts as unchanged. */
const LEGACY_EUR_TOLERANCE = 0.5;

export async function findByExternalId(
  db: Queryable,
  idExtern: string,
): Promise<ListingRow | undefined> {
  const r = await db.query(
    "SELECT id, id_extern, price, price_original, currency, canonical_id FROM listing WHERE id_extern = $1 FOR UPDATE",
    [idExtern],
  );
  return r.rows[0];
}

export async function insertListing(
  db: Queryable,
  listing: Listing,
  canonicalId: number | null = null,
): Promise<number> {
  const r = await db.query(
    `INSERT INTO listing (id_extern, offer_type, title, price, price_original, currency,
       zone, city, street, house_number, m2, rooms, floor, housing_type, property_kind,
       link, canonical_id, land_area, levels, images, lat, lon, total_floors, posted_at,
       studio, last_check, active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,
       $25, NOW(), true)
     RETURNING id`,
    [
      listing.id_extern, listing.offer_type, listing.title, listing.price,
      listing.price_original, listing.currency, listing.zone, listing.city,
      listing.street, listing.houseNumber, listing.m2, listing.rooms, listing.floor,
      listing.housing_type, listing.property_kind, linkFor(listing.id_extern), canonicalId,
      listing.land_area, listing.levels, listing.images, listing.lat, listing.lon,
      listing.total_floors, listing.posted_at, listing.studio ?? false,
    ],
  );
  return r.rows[0].id;
}

/** Refreshes every scraped field of an existing ad and marks it seen today. */
export async function updateSeenListing(db: Queryable, listing: Listing): Promise<void> {
  await db.query(
    `UPDATE listing SET title = $1, price = $2, price_original = $3, currency = $4,
       zone = $5, city = $6, street = $7, house_number = $8, m2 = $9, rooms = $10,
       floor = $11, housing_type = $12, property_kind = $13, link = $14,
       land_area = $16, levels = $17, images = $18, lat = $19, lon = $20,
       total_floors = $21, posted_at = $22, studio = $23, last_check = NOW(), active = true
     WHERE id_extern = $15`,
    [
      listing.title, listing.price, listing.price_original, listing.currency,
      listing.zone, listing.city, listing.street, listing.houseNumber, listing.m2,
      listing.rooms, listing.floor, listing.housing_type, listing.property_kind,
      linkFor(listing.id_extern), listing.id_extern, listing.land_area, listing.levels,
      listing.images, listing.lat, listing.lon, listing.total_floors, listing.posted_at,
      listing.studio ?? false,
    ],
  );
}

export async function insertPriceHistory(
  db: Queryable,
  propertyId: number,
  oldPrice: number,
  newPrice: number,
): Promise<void> {
  await db.query(
    "INSERT INTO price_history (property_id, old_price, new_price) VALUES ($1, $2, $3)",
    [propertyId, oldPrice, newPrice],
  );
}

/**
 * "active" for a row seen online: true, unless its stored price fails the junk-price
 * rules (024_junk_prices.sql), so a junk listing stays retired however often it's listed.
 */
export const SEEN_ACTIVE = "NOT public.junk_price(offer_type, property_kind, price, m2)";

export async function updateLastCheck(db: Queryable, idExtern: string): Promise<void> {
  await db.query(
    `UPDATE listing SET last_check = NOW(), active = ${SEEN_ACTIVE} WHERE id_extern = $1`,
    [idExtern],
  );
}

/**
 * Retires listings of the given kinds that the run didn't see. Rows that were
 * never checked (last_check NULL, from an old scraper version) count as not
 * seen: `NULL < date` is never true, so they used to stay active forever.
 */
export async function markInactiveSince(
  db: Queryable,
  runStartDate: Date,
  kinds: readonly string[],
): Promise<number> {
  const r = await db.query(
    `UPDATE listing SET active = false
     WHERE (last_check < $1 OR last_check IS NULL) AND active = true AND property_kind = ANY($2::text[])`,
    [runStartDate, [...kinds]],
  );
  return r.rowCount ?? 0;
}

/**
 * Id of the ad that drives the apartment's price: its newest *active* ad
 * (the canonical row or a linked repost), or the newest ad if none is active.
 */
export async function newestAdId(db: Queryable, apartmentId: number): Promise<number> {
  const r = await db.query(
    `SELECT coalesce(max(id) FILTER (WHERE active), max(id)) AS id
     FROM listing WHERE id = $1 OR canonical_id = $1`,
    [apartmentId],
  );
  return r.rows[0].id;
}

/**
 * Applies a sighting of `listing` to its apartment (the canonical row):
 * records a price change if the original price moved, then copies the
 * current price and link (plus photos, map point and floors when the ad has
 * them). Returns true if the price changed.
 */
export async function updateApartmentFromAd(
  db: Queryable,
  apartmentId: number,
  listing: Listing,
): Promise<boolean> {
  const r = await db.query(
    "SELECT id_extern, price, price_original, currency FROM listing WHERE id = $1 FOR UPDATE",
    [apartmentId],
  );
  const apt = r.rows[0];
  let changed: boolean;
  if (apt.price_original !== null) {
    changed =
      Number(apt.price_original) !== listing.price_original ||
      apt.currency !== listing.currency;
  } else if (apt.id_extern !== listing.id_extern) {
    // Legacy apartment (no original price) seen through another ad: compare in
    // EUR. Old rows used the same fixed rates, so half a euro absorbs rounding.
    changed = Math.abs(Number(apt.price) - listing.price) > LEGACY_EUR_TOLERANCE;
  } else {
    changed = false; // the same legacy ad: just initialize it
  }
  if (changed) {
    await insertPriceHistory(db, apartmentId, Number(apt.price), listing.price);
  }
  await db.query(
    `UPDATE listing SET price = $2, price_original = $3, currency = $4, link = $5,
       last_check = NOW(), active = true,
       -- The newest ad also brings the photos, map point and floors.
       images = CASE WHEN cardinality($6::text[]) > 0 THEN $6::text[] ELSE images END,
       lat = coalesce($7, lat), lon = coalesce($8, lon),
       total_floors = coalesce($9, total_floors), posted_at = coalesce($10, posted_at),
       studio = studio OR $11
     WHERE id = $1`,
    [apartmentId, listing.price, listing.price_original, listing.currency,
     linkFor(listing.id_extern), listing.images, listing.lat, listing.lon,
     listing.total_floors, listing.posted_at, listing.studio ?? false],
  );
  return changed;
}

/** Marks a row seen today without touching its price. */
export async function markSeen(db: Queryable, id: number): Promise<void> {
  await db.query(`UPDATE listing SET last_check = NOW(), active = ${SEEN_ACTIVE} WHERE id = $1`, [id]);
}
