import type { Pool } from "pg";
import type { Listing } from "../types/listing.js";
import type { ScrapeResult } from "./scrape.js";
import type { SaveOutcome } from "../services/serviceListings.js";
import { markInactiveSince, updateLastCheck } from "../repositories/repositoryListings.js";
import { shouldMarkInactive } from "./runGuard.js";

export type RunDeps = {
  db: Pool;
  collectLinks: () => Promise<string[]>;
  scrape: (link: string) => Promise<ScrapeResult>;
  saveListing: (listing: Listing, db: Pool) => Promise<SaveOutcome>;
  /** Pages fetched in parallel. Saves always run one at a time. */
  concurrency?: number;
  /** Set false for partial/sample runs that must never mark listings inactive. */
  markInactive?: boolean;
};

export type RunSummary = {
  linksFound: number;
  scrapedOk: number;
  failed: number;
  outcomes: Record<SaveOutcome, number>;
  rateLimited: boolean;
  inactiveMarked: number | null;
};

const idFromLink = (link: string) => link.split("/").pop()?.split("?")[0] ?? null;

export async function runScrape(deps: RunDeps): Promise<RunSummary> {
  const { db, concurrency = 7, markInactive = true } = deps;
  const startedAt = new Date();
  // Older ads (lower ids) first: an old ad that is still online is seen before
  // any newer copy of it, so the copy isn't mistaken for a repost.
  const idNum = (l: string) => Number(idFromLink(l)) || 0;
  const links = (await deps.collectLinks()).sort((a, b) => idNum(a) - idNum(b));

  // Baseline = best of the last 7 finished runs. A one-off bad run can't lower
  // it, and a lasting market drop stops blocking after a week.
  const previous = await db.query(
    `SELECT max(links_found) AS n FROM (
       SELECT links_found FROM scrape_run WHERE finished_at IS NOT NULL
       ORDER BY started_at DESC LIMIT 7) recent`,
  );
  const previousLinksFound: number | null = previous.rows[0]?.n ?? null;
  const run = await db.query(
    "INSERT INTO scrape_run (started_at, links_found) VALUES ($1, $2) RETURNING id",
    [startedAt, links.length],
  );
  const runId: number = run.rows[0].id;

  const summary: RunSummary = {
    linksFound: links.length,
    scrapedOk: 0,
    failed: 0,
    outcomes: { inserted: 0, repost: 0, price_changed: 0, unchanged: 0, initialized: 0 },
    rateLimited: false,
    inactiveMarked: null,
  };

  const recordFailure = async (link: string, reason: string, raw?: unknown) => {
    summary.failed++;
    await db.query(
      "INSERT INTO scrape_failure (id_extern, url, reason, raw) VALUES ($1, $2, $3, $4)",
      [idFromLink(link), link, reason, raw === undefined ? null : JSON.stringify(raw)],
    );
  };

  for (let i = 0; i < links.length && !summary.rateLimited; i += concurrency) {
    const batch = links.slice(i, i + concurrency);
    const results = await Promise.allSettled(batch.map((l) => deps.scrape(l)));

    for (const [j, result] of results.entries()) {
      const link = batch[j]!;
      if (result.status === "rejected") {
        const message = String(result.reason?.message ?? result.reason);
        if (message === "RATE_LIMITED") {
          summary.rateLimited = true;
          continue;
        }
        // We couldn't look at the page: keep the listing alive rather than guess.
        const id = idFromLink(link);
        if (id) await updateLastCheck(db, id);
        await recordFailure(link, `fetch_error: ${message}`);
        continue;
      }
      const scraped = result.value;
      if (scraped.ok === false) {
        const failure = scraped as { reason: string; raw?: unknown };
        await recordFailure(link, failure.reason, failure.raw);
        continue;
      }
      try {
        const outcome = await deps.saveListing(scraped.listing, db);
        summary.outcomes[outcome]++;
        summary.scrapedOk++;
      } catch (err: any) {
        await recordFailure(link, `save_error: ${err?.message ?? err}`);
      }
    }
  }

  const canMark =
    markInactive &&
    shouldMarkInactive({
      linksFound: links.length,
      previousLinksFound,
      rateLimited: summary.rateLimited,
      failed: summary.failed,
    });
  if (canMark) summary.inactiveMarked = await markInactiveSince(db, startedAt);

  await db.query(
    `UPDATE scrape_run SET finished_at = now(), scraped_ok = $2, failed = $3,
       rate_limited = $4, inactive_marked = $5, inactive_skipped = $6
     WHERE id = $1`,
    [runId, summary.scrapedOk, summary.failed, summary.rateLimited,
     summary.inactiveMarked, summary.inactiveMarked === null],
  );

  console.log(`RUN SUMMARY ${JSON.stringify(summary)}`);
  return summary;
}
