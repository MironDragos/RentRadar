import type { Pool } from "pg";
import type { Listing } from "../types/listing.js";
import { DB } from "../db/db.js";
import {
  findByExternalId,
  insertListing,
  markSeen,
  newestAdId,
  updateApartmentFromAd,
  updateSeenListing,
  type Queryable,
} from "../repositories/repositoryListings.js";
import { findRepost } from "../dedup/findRepost.js";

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

/*
 * Each ad is its own row. Reposts point to the first ad (the canonical row) via
 * canonical_id, and the canonical row holds the apartment's current state.
 * Only the apartment's newest ad moves its price, so two ads of the same
 * apartment that stay online at different prices can't flip-flop it.
 */
async function save(db: Queryable, listing: Listing): Promise<SaveOutcome> {
  const existing = await findByExternalId(db, listing.id_extern);

  if (!existing) {
    const match = await findRepost(db, listing);
    if (!match) {
      await insertListing(db, listing);
      return "inserted";
    }
    await insertListing(db, listing, match.canonicalId);
    await updateApartmentFromAd(db, match.canonicalId, listing);
    return "repost";
  }

  const apartmentId = existing.canonical_id ?? existing.id;
  const isCanonical = existing.canonical_id === null;

  // Rows scraped before original prices were stored: just record them.
  if (existing.price_original === null) {
    await updateSeenListing(db, listing);
    if (!isCanonical) await markSeen(db, apartmentId);
    return "initialized";
  }

  const isNewest = (await newestAdId(db, apartmentId)) === existing.id;
  if (!isNewest) {
    // An older ad of this apartment is still online: keep it alive, no price moves.
    if (isCanonical) await markSeen(db, existing.id);
    else {
      await updateSeenListing(db, listing);
      await markSeen(db, apartmentId);
    }
    return "unchanged";
  }

  const changed = await updateApartmentFromAd(db, apartmentId, listing);
  await updateSeenListing(db, listing);
  return changed ? "price_changed" : "unchanged";
}
