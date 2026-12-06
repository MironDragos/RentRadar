/**
 * One-off: re-reads active 1-room apartments on 999.md and marks studios
 * ("Compartimentare: Garsonieră") as rooms = 0, then rebuilds listing_card.
 * The weekly re-read would do the same over a week; this does it now.
 *
 *   npx tsx src/scripts/backfillStudios.ts                     # dry run: reads ads, writes nothing
 *   npx tsx src/scripts/backfillStudios.ts --apply             # writes rooms = 0 for studios found
 *   options: --limit N (ads to read), --max-m2 N (only ads up to N m²), --concurrency N (default 5),
 *            --from-id N (resume where a stopped run said)
 *
 * In id order, so a stopped run can resume. Studios are written as they are found;
 * at the first rate limit it stops and prints where to resume.
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";
import type { Pool } from "pg";
import { scrape as liveScrape } from "../scraper/scrape.js";

type Scrape = typeof liveScrape;
export type BackfillOptions = { apply: boolean; limit?: number; maxM2?: number; concurrency?: number; fromId?: number };
export type BackfillSummary = {
  /** Where to resume after a rate limit (--from-id). */
  resumeFrom: number | null;
  before: number; after: number; read: number; studios: number; failed: number; rateLimited: boolean;
};

const liveStudios = async (db: Pool) =>
  (await db.query(
    `SELECT count(*)::int AS n FROM listing
     WHERE active AND property_kind = 'apartment' AND rooms = 0 AND city = 'Chișinău'`,
  )).rows[0].n as number;

export async function backfillStudios(
  db: Pool, opts: BackfillOptions, scrape: Scrape = liveScrape, log?: (line: string) => void,
): Promise<BackfillSummary> {
  const before = await liveStudios(db);
  const rows = (await db.query(
    `SELECT id, link FROM listing
     WHERE active AND property_kind = 'apartment' AND rooms = 1 AND city = 'Chișinău'
       AND ($1::numeric IS NULL OR m2 <= $1) AND id >= $3
     ORDER BY id
     LIMIT $2`,
    [opts.maxM2 ?? null, opts.limit ?? null, opts.fromId ?? 0],
  )).rows as { id: number; link: string }[];

  const sum: BackfillSummary = { resumeFrom: null, before, after: before, read: 0, studios: 0, failed: 0, rateLimited: false };
  const step = Math.max(1, opts.concurrency ?? 5);
  for (let i = 0; i < rows.length && !sum.rateLimited; i += step) {
    const found: number[] = [];
    const batch = rows.slice(i, i + step);
    await Promise.all(batch.map(async (r) => {
      try {
        const res = await scrape(r.link);
        sum.read++;
        if (res.ok && res.listing.rooms === 0) found.push(r.id);
      } catch (err: any) {
        if (err?.message === "RATE_LIMITED") sum.rateLimited = true;
        else sum.failed++;
      }
    }));
    sum.studios += found.length;
    if (sum.rateLimited) sum.resumeFrom = batch[0]!.id;
    // Written at once: a run that stops halfway keeps what it found.
    if (opts.apply && found.length) await db.query("UPDATE listing SET rooms = 0 WHERE id = ANY($1) AND rooms = 1", [found]);
    if (log && (i / step) % 40 === 0) log(`read ${sum.read}/${rows.length}, ${sum.studios} studios`);
  }
  if (opts.apply && sum.studios) {
    await refreshCards(db);
    sum.after = await liveStudios(db);
  }
  return sum;
}

/** refresh_listing_card takes minutes; the role's 2-minute statement_timeout is lifted for it (as in runScrape). */
async function refreshCards(db: Pool): Promise<void> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout = 0");
    await client.query("SELECT refresh_listing_card()");
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? Number(process.argv[i + 1]) : undefined;
  };
  const { DB } = await import("../db/db.js");
  const s = await backfillStudios(DB, {
    apply: process.argv.includes("--apply"), limit: arg("--limit"), maxM2: arg("--max-m2"),
    concurrency: arg("--concurrency"), fromId: arg("--from-id"),
  }, undefined, (line) => console.log(line));
  console.log(
    `Studios before: ${s.before}, after: ${s.after}. Read ${s.read} ads, found ${s.studios} studios, ` +
    `${s.failed} failed` +
    (s.rateLimited ? `, stopped at a rate limit: resume with --from-id ${s.resumeFrom}` : "") + "." +
    (process.argv.includes("--apply") ? "" : " Dry run: nothing written."),
  );
  await DB.end();
}
