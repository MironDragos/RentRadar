import type { Pool } from "pg";
import type { Listing } from "../types/listing.js";
import { DB } from "../db/db.js";
import {
  findByExternalId,
  findPotentialDuplicate,
  insertListing,
  insertPriceHistory,
  updateLastCheck,
  updateSeenListing,
  type Queryable,
} from "../repositories/repositoryListings.js";

export type SaveOutcome =
  | "inserted"
  | "repost"
  | "price_changed"
  | "unchanged"
  | "initialized";

/** Saves one scraped ad in its own transaction. */
export async function saveListing(listing: Listing, db: Pool = DB): Promise<SaveOutcome> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const outcome = await save(client, listing);
    await client.query("COMMIT");
    return outcome;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function save(db: Queryable, listing: Listing): Promise<SaveOutcome> {
  const existing = await findByExternalId(db, listing.id_extern);

  if (!existing) {
    const duplicate = await findPotentialDuplicate(db, listing);
    if (duplicate) {
      await updateLastCheck(db, duplicate);
      return "repost";
    }
    await insertListing(db, listing);
    return "inserted";
  }

  // Rows scraped before original prices were stored: just record them.
  if (existing.price_original === null) {
    await updateSeenListing(db, listing);
    return "initialized";
  }

  const priceChanged =
    Number(existing.price_original) !== listing.price_original ||
    existing.currency !== listing.currency;
  if (priceChanged) {
    await insertPriceHistory(
      db,
      existing.canonical_id ?? existing.id,
      Number(existing.price),
      listing.price,
    );
  }
  await updateSeenListing(db, listing);
  return priceChanged ? "price_changed" : "unchanged";
}
