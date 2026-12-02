import type { Listing } from "../types/listing.js";
import type { Queryable } from "../repositories/repositoryListings.js";
import { isRepostMatch, REPOST_RULES, type MatchFields } from "./rules.js";

export type RepostMatch = { id: number; canonicalId: number; price: number };

const toFields = (l: Listing): MatchFields => ({
  street: l.street,
  houseNumber: l.houseNumber,
  zone: l.zone,
  rooms: l.rooms,
  floor: l.floor,
  offerType: l.offer_type,
  m2: l.m2,
  priceEur: l.price,
});

/** Finds an earlier ad (active or not) that `listing` is a repost of. */
export async function findRepost(
  db: Queryable,
  listing: Listing,
  now: Date = new Date(),
): Promise<RepostMatch | null> {
  // last_check is a DATE: compare against the start of today.
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);

  // Cheap SQL prefilter on exact fields; the rules decide the rest.
  const r = await db.query(
    `SELECT id, canonical_id, street, house_number, zone, rooms, floor, offer_type,
            m2, price, last_check
     FROM listing
     WHERE id_extern <> $1
       AND offer_type = $2 AND rooms = $3 AND floor = $4
       AND last_check >= $5::date - $6::int
       AND CASE WHEN $7 <> ''
             THEN lower(street) = $8 AND house_number = $7
             ELSE coalesce(house_number, '') = '' AND zone = $9
           END`,
    [
      listing.id_extern, listing.offer_type, listing.rooms, listing.floor,
      today, REPOST_RULES.windowDays, listing.houseNumber, listing.street, listing.zone,
    ],
  );

  const candidates = r.rows
    .filter((row) =>
      isRepostMatch(
        toFields(listing),
        {
          street: (row.street ?? "").toLowerCase(),
          houseNumber: row.house_number ?? "",
          zone: row.zone,
          rooms: row.rooms,
          floor: row.floor,
          offerType: row.offer_type,
          m2: Number(row.m2),
          priceEur: Number(row.price),
          lastSeen: new Date(row.last_check),
        },
        today,
      ),
    )
    .sort((a, b) => b.last_check - a.last_check || b.id - a.id);

  const best = candidates[0];
  if (!best) return null;
  return { id: best.id, canonicalId: best.canonical_id ?? best.id, price: Number(best.price) };
}
