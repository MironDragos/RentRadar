import type { Pool } from "pg";
import type { Listing } from "../types/listing.js";
import { CATEGORIES, CATEGORY_KINDS, type Category } from "./categories.js";
import type { ScrapeResult } from "./scrape.js";
import type { SaveOutcome } from "../services/serviceListings.js";
import { markInactiveSince, updateLastCheck } from "../repositories/repositoryListings.js";
import { shouldMarkInactive } from "./runGuard.js";
import { recordZoneStats } from "../stats/zoneStats.js";

export type RunDeps = {
  db: Pool;
  collectLinks: () => Promise<Record<Category, string[]>>;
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
  /** Total across categories; null if every category was skipped. */
  inactiveMarked: number | null;
  byCategory: Record<Category, CategorySummary>;
};

export type CategorySummary = {
  linksFound: number;
  /** Failures that say the site misbehaved (fetch/HTTP/save), not that the ad was odd. */
  siteFailed: number;
  inactiveMarked: number | null;
};

/** Rejections about the ad itself (bad data in one listing), not about the site. */
const AD_REJECTIONS = /^(sanity_check|unknown_house_type|unknown_rooms|unknown_offer_type|missing_[a-z_]+)$/;
const isAdRejection = (reason: string) => AD_REJECTIONS.test(reason);

const idFromLink = (link: string) => link.split("/").pop()?.split("?")[0] ?? null;

export async function runScrape(deps: RunDeps): Promise<RunSummary> {
  const { db, concurrency = 7, markInactive = true } = deps;
  const startedAt = new Date();
  const collected = await deps.collectLinks();
  const categoryOf = new Map<string, Category>();
  for (const c of CATEGORIES) for (const l of collected[c]) categoryOf.set(l, c);
  // Older ads (lower ids) first: an old ad that is still online is seen before
  // any newer copy of it, so the copy isn't mistaken for a repost.
  const idNum = (l: string) => Number(idFromLink(l)) || 0;
  const links = [...categoryOf.keys()].sort((a, b) => idNum(a) - idNum(b));

  const linksByCategory = Object.fromEntries(
    CATEGORIES.map((c) => [c, collected[c].length]),
  ) as Record<Category, number>;
  const baselines = await previousLinksByCategory(db);
  const run = await db.query(
    "INSERT INTO scrape_run (started_at, links_found, links_by_category) VALUES ($1, $2, $3) RETURNING id",
    [startedAt, links.length, JSON.stringify(linksByCategory)],
  );
  const runId: number = run.rows[0].id;

  const summary: RunSummary = {
    linksFound: links.length,
    scrapedOk: 0,
    failed: 0,
    outcomes: { inserted: 0, repost: 0, price_changed: 0, unchanged: 0, initialized: 0 },
    rateLimited: false,
    inactiveMarked: null,
    byCategory: Object.fromEntries(
      CATEGORIES.map((c) => [c, { linksFound: linksByCategory[c], siteFailed: 0, inactiveMarked: null }]),
    ) as Record<Category, CategorySummary>,
  };
  const siteFailure = (link: string) => summary.byCategory[categoryOf.get(link)!].siteFailed++;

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
        siteFailure(link);
        await recordFailure(link, `fetch_error: ${message}`);
        continue;
      }
      const scraped = result.value;
      if (scraped.ok === false) {
        const failure = scraped as { reason: string; raw?: unknown };
        // An odd ad is harmless; anything else (no ad data, page format changed)
        // may mean the site is blocking us or changed, so the guard counts it.
        if (!isAdRejection(failure.reason)) siteFailure(link);
        await recordFailure(link, failure.reason, failure.raw);
        continue;
      }
      try {
        const outcome = await deps.saveListing(scraped.listing, db);
        summary.outcomes[outcome]++;
        summary.scrapedOk++;
      } catch (err: any) {
        siteFailure(link);
        await recordFailure(link, `save_error: ${err?.message ?? err}`);
      }
    }
  }

  // Each category is judged on its own, so a blocked house list can't retire
  // apartments (or the reverse). Parse rejections don't count: they're about
  // the ad, not the site.
  for (const c of CATEGORIES) {
    const cat = summary.byCategory[c];
    const canMark =
      markInactive &&
      cat.linksFound > 0 &&
      shouldMarkInactive({
        linksFound: cat.linksFound,
        previousLinksFound: baselines[c],
        rateLimited: summary.rateLimited,
        failed: cat.siteFailed,
      });
    if (canMark) {
      cat.inactiveMarked = await markInactiveSince(db, startedAt, CATEGORY_KINDS[c]);
      summary.inactiveMarked = (summary.inactiveMarked ?? 0) + cat.inactiveMarked;
    }
  }

  // Zone history for trends. Sample runs see only a few pages: skip them.
  if (markInactive) {
    try {
      await recordZoneStats(db, startedAt);
    } catch (err: any) {
      console.error("ZONE STATS FAILED:", err?.message ?? err);
    }
  }

  // The site reads a nightly snapshot of listing_enriched; rebuild it.
  try {
    await db.query("SELECT refresh_listing_card()");
  } catch (err: any) {
    console.error("LISTING CARD REFRESH FAILED:", err?.message ?? err);
  }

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

/**
 * Per-category baseline = best of the last 7 finished runs. A one-off bad run
 * can't lower it, and a lasting market drop stops blocking after a week.
 * Runs from before houses only stored links_found, which was all apartments.
 */
async function previousLinksByCategory(db: Pool): Promise<Record<Category, number | null>> {
  const r = await db.query(
    `SELECT max(coalesce((links_by_category->>'apartments')::int,
                         CASE WHEN links_by_category IS NULL THEN links_found END)) AS apartments,
            max((links_by_category->>'houses')::int) AS houses
     FROM (SELECT links_found, links_by_category FROM scrape_run
           WHERE finished_at IS NOT NULL ORDER BY started_at DESC LIMIT 7) recent`,
  );
  return { apartments: r.rows[0]?.apartments ?? null, houses: r.rows[0]?.houses ?? null };
}
