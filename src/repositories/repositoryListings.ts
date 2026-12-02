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
       link, canonical_id, last_check, active)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, NOW(), true)
     RETURNING id`,
    [
      listing.id_extern, listing.offer_type, listing.title, listing.price,
      listing.price_original, listing.currency, listing.zone, listing.city,
      listing.street, listing.houseNumber, listing.m2, listing.rooms, listing.floor,
      listing.housing_type, listing.property_kind, linkFor(listing.id_extern), canonicalId,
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
       last_check = NOW(), active = true
     WHERE id_extern = $15`,
    [
      listing.title, listing.price, listing.price_original, listing.currency,
      listing.zone, listing.city, listing.street, listing.houseNumber, listing.m2,
      listing.rooms, listing.floor, listing.housing_type, listing.property_kind,
      linkFor(listing.id_extern), listing.id_extern,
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

export async function updateLastCheck(db: Queryable, idExtern: string): Promise<void> {
  await db.query(
    "UPDATE listing SET last_check = NOW(), active = true WHERE id_extern = $1",
    [idExtern],
  );
}

export async function markInactiveSince(db: Queryable, runStartDate: Date): Promise<number> {
  const r = await db.query(
    "UPDATE listing SET active = false WHERE last_check < $1 AND active = true",
    [runStartDate],
  );
  return r.rowCount ?? 0;
}

/** Old address-based duplicate check (active listings only). Replaced in Task 6. */
export async function findPotentialDuplicate(
  db: Queryable,
  listing: Listing,
): Promise<string | null> {
  const r = await db.query(
    `SELECT id_extern FROM listing
     WHERE lower(street) = lower($1)
       AND house_number = $2
       AND house_number != ''
       AND rooms = $3
       AND floor = $4
       AND m2 BETWEEN $5 - 5 AND $5 + 5
       AND offer_type = $6
       AND price BETWEEN $7 * 0.80 AND $7 * 1.20
       AND active = true
       AND id_extern != $8
       AND housing_type = $9
     LIMIT 1`,
    [
      listing.street, listing.houseNumber, listing.rooms, listing.floor, listing.m2,
      listing.offer_type, listing.price, listing.id_extern, listing.housing_type,
    ],
  );
  return r.rows[0]?.id_extern ?? null;
}
