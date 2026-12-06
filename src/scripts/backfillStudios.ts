/**
 * One-off: re-reads active 1-room apartments on 999.md and marks studios
 * ("Compartimentare: Garsonieră") as rooms = 0, then rebuilds listing_card.
 * The weekly re-read would do the same over a week; this does it now.
 *
 *   npx tsx src/scripts/backfillStudios.ts                     # dry run: reads ads, writes nothing
 *   npx tsx src/scripts/backfillStudios.ts --apply             # writes rooms = 0 for studios found
 *   options: --limit N (ads to read), --max-m2 N (only ads up to N m²), --concurrency N (default 5)
 *
 * Smallest flats first, since studios are small. Stops at the first rate limit.
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";
import type { Pool } from "pg";
import { scrape as liveScrape } from "../scraper/scrape.js";

type Scrape = typeof liveScrape;
export type BackfillOptions = { apply: boolean; limit?: number; maxM2?: number; concurrency?: number };
export type BackfillSummary = {
  before: number; after: number; read: number; studios: number; failed: number; rateLimited: boolean;
};

const liveStudios = async (db: Pool) =>
  (await db.query(
    `SELECT count(*)::int AS n FROM listing
     WHERE active AND property_kind = 'apartment' AND rooms = 0 AND city = 'Chișinău'`,
  )).rows[0].n as number;

export async function backfillStudios(db: Pool, opts: BackfillOptions, scrape: Scrape = liveScrape): Promise<BackfillSummary> {
  const before = await liveStudios(db);
  const rows = (await db.query(
    `SELECT id, link FROM listing
     WHERE active AND property_kind = 'apartment' AND rooms = 1 AND city = 'Chișinău'
       AND ($1::numeric IS NULL OR m2 <= $1)
     ORDER BY m2, id
     LIMIT $2`,
    [opts.maxM2 ?? null, opts.limit ?? null],
  )).rows as { id: number; link: string }[];

  const sum: BackfillSummary = { before, after: before, read: 0, studios: 0, failed: 0, rateLimited: false };
  const studioIds: number[] = [];
  const step = Math.max(1, opts.concurrency ?? 5);
  for (let i = 0; i < rows.length && !sum.rateLimited; i += step) {
    await Promise.all(rows.slice(i, i + step).map(async (r) => {
      try {
        const res = await scrape(r.link);
        sum.read++;
        if (res.ok && res.listing.rooms === 0) studioIds.push(r.id);
      } catch (err: any) {
        if (err?.message === "RATE_LIMITED") sum.rateLimited = true;
        else sum.failed++;
      }
    }));
  }
  sum.studios = studioIds.length;
  if (opts.apply && studioIds.length) {
    await db.query("UPDATE listing SET rooms = 0 WHERE id = ANY($1) AND rooms = 1", [studioIds]);
    await db.query("SELECT refresh_listing_card()");
    sum.after = await liveStudios(db);
  }
  return sum;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? Number(process.argv[i + 1]) : undefined;
  };
  const { DB } = await import("../db/db.js");
  const s = await backfillStudios(DB, {
    apply: process.argv.includes("--apply"), limit: arg("--limit"), maxM2: arg("--max-m2"), concurrency: arg("--concurrency"),
  });
  console.log(
    `Studios before: ${s.before}, after: ${s.after}. Read ${s.read} ads, found ${s.studios} studios, ` +
    `${s.failed} failed${s.rateLimited ? ", stopped at a rate limit" : ""}.` +
    (process.argv.includes("--apply") ? "" : " Dry run: nothing written."),
  );
  await DB.end();
}
