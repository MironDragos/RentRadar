import type { Pool } from "pg";
import type { Listing } from "../types/listing.js";
import { CATEGORIES, CATEGORY_KINDS, type Category } from "./categories.js";
import type { ScrapeResult } from "./scrape.js";
import type { SaveOutcome } from "../services/serviceListings.js";
import { markInactiveSince, SEEN_ACTIVE, updateLastCheck } from "../repositories/repositoryListings.js";
import { shouldMarkInactive } from "./runGuard.js";
import { recordZoneStats } from "../stats/zoneStats.js";
import type { ListedAd } from "./listPrice.js";
import { FULL_READ_EVERY_DAYS, planReads, type KnownAd, type ReadPlan, type ReadReason } from "./planReads.js";
import { duration, num, parts, progress, row, section } from "./log.js";

export type RunDeps = {
  db: Pool;
  /** Ads per category from the list pages. A bare link means "price unknown". */
  collectLinks: () => Promise<Record<Category, (ListedAd | string)[]>>;
  scrape: (link: string) => Promise<ScrapeResult>;
  saveListing: (listing: Listing, db: Pool) => Promise<SaveOutcome>;
  /** Pages fetched in parallel. Saves always run one at a time. */
  concurrency?: number;
  /** Set false for partial/sample runs that must never mark listings inactive. */
  markInactive?: boolean;
  /** Most ads re-read per night for the weekly full check. */
  maxWeekly?: number;
  /** Stop reading ad pages after this time; the run still finishes cleanly. */
  deadline?: Date;
};

export type RunSummary = {
  linksFound: number;
  /** Why ad pages were opened, and how many were left alone. */
  plan: Record<ReadReason, number> & { skipped: number };
  scrapedOk: number;
  failed: number;
  outcomes: Record<SaveOutcome, number>;
  rateLimited: boolean;
  /** True if the deadline stopped the reading before every planned ad was read. */
  timedOut: boolean;
  /** Total across categories; null if every category was skipped. */
  inactiveMarked: number | null;
  byCategory: Record<Category, CategorySummary>;
};

export type CategorySummary = {
  linksFound: number;
  /** Ad pages the run tried to open. */
  attempted: number;
  /** Failures that say the site misbehaved (fetch/HTTP/save), not that the ad was odd. */
  siteFailed: number;
  inactiveMarked: number | null;
};

/** Rejections about the ad itself (bad data in one listing), not about the site. */
const AD_REJECTIONS = /^(sanity_check|unknown_house_type|unknown_rooms|unknown_offer_type|missing_[a-z_]+)$/;
const isAdRejection = (reason: string) => AD_REJECTIONS.test(reason);

const idFromLink = (link: string) => link.split("/").pop()?.split("?")[0] ?? null;

/** A progress line every this many ads (or this often, whichever comes first). */
const LOG_EVERY_ADS = 250;
const LOG_EVERY_MS = 60_000;

/** scrape_failure keeps this many days (knownAds looks back FULL_READ_EVERY_DAYS). */
const FAILURE_KEEP_DAYS = 14;
/** The start of the ad JSON kept with a parse failure, for debugging. */
const FAILURE_EXCERPT_CHARS = 500;

export async function runScrape(deps: RunDeps): Promise<RunSummary> {
  const { db, concurrency = 7, markInactive = true, maxWeekly = 6000, deadline } = deps;
  const startedAt = new Date();

  // ── 1. List pages ──────────────────────────────────────────────────────
  section("1/3  Collecting ads from the list pages");
  const collected = await deps.collectLinks();
  const listed = new Map<string, ListedAd>();
  const categoryOf = new Map<string, Category>();
  for (const c of CATEGORIES) {
    for (const item of collected[c]) {
      const ad = typeof item === "string" ? { link: item, price: null } : item;
      listed.set(ad.link, ad);
      categoryOf.set(ad.link, c);
    }
  }
  const linksByCategory = Object.fromEntries(
    CATEGORIES.map((c) => [c, collected[c].length]),
  ) as Record<Category, number>;

  // ── 2. Decide which ad pages to open ───────────────────────────────────
  const known = await knownAds(db, [...listed.keys()].map((l) => idFromLink(l)!));
  const plan = planReads([...listed.values()], known, { now: startedAt, maxWeekly });
  // Every ad on the list is online: mark them all seen now, in one go, so the
  // inactive check is right even if reading the pages is cut short.
  await markListedSeen(db, [...known.keys()]);

  const baselines = await previousLinksByCategory(db);
  const run = await db.query(
    `INSERT INTO scrape_run (started_at, links_found, links_by_category, plan)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [startedAt, listed.size, JSON.stringify(linksByCategory), JSON.stringify(plan.counts)],
  );
  const runId: number = run.rows[0].id;

  const summary: RunSummary = {
    linksFound: listed.size,
    plan: plan.counts,
    scrapedOk: 0,
    failed: 0,
    outcomes: { inserted: 0, repost: 0, price_changed: 0, unchanged: 0, initialized: 0 },
    rateLimited: false,
    timedOut: false,
    inactiveMarked: null,
    byCategory: Object.fromEntries(
      CATEGORIES.map((c) => [
        c,
        { linksFound: linksByCategory[c], attempted: 0, siteFailed: 0, inactiveMarked: null },
      ]),
    ) as Record<Category, CategorySummary>,
  };
  const failureReasons: Record<string, number> = {};
  const siteFailure = (link: string) => summary.byCategory[categoryOf.get(link)!].siteFailed++;

  const recordFailure = async (link: string, reason: string, raw?: unknown) => {
    summary.failed++;
    const short = reason.replace(/^(fetch_error|save_error): .*/, "$1");
    failureReasons[short] = (failureReasons[short] ?? 0) + 1;
    await db.query(
      "INSERT INTO scrape_failure (id_extern, url, reason, excerpt) VALUES ($1, $2, $3, $4)",
      [idFromLink(link), link, reason, raw === undefined ? null : JSON.stringify(raw).slice(0, FAILURE_EXCERPT_CHARS)],
    );
  };

  printPlan(summary, plan, deadline);

  // ── 3. Read the planned ad pages ───────────────────────────────────────
  section(`2/3  Reading ${num(plan.links.length)} ad pages`);
  const readStarted = Date.now();
  let done = 0;
  let nextLogAt = LOG_EVERY_ADS;
  let lastLog = Date.now();
  const total = plan.links.length;

  for (let i = 0; i < total && !summary.rateLimited; i += concurrency) {
    if (deadline && Date.now() >= deadline.getTime()) {
      summary.timedOut = true;
      progress(`deadline reached after ${num(done)} of ${num(total)} ads, wrapping up`);
      break;
    }
    const batch = plan.links.slice(i, i + concurrency);
    const results = await Promise.allSettled(batch.map((l) => deps.scrape(l)));

    for (const [j, result] of results.entries()) {
      const link = batch[j]!;
      summary.byCategory[categoryOf.get(link)!].attempted++;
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
        // The page was read, the ad just didn't pass: not due again for a week.
        await markScraped(db, idFromLink(link)!);
        // A stored ad whose new price is junk: off the site, the deals and the price
        // check. (We keep its old price; the list page marks it seen again tomorrow,
        // its price differs, so it's re-read and retired again before the snapshot.)
        if (failure.reason === "sanity_check") {
          await db.query("UPDATE listing SET active = false WHERE id_extern = $1", [idFromLink(link)]);
        }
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
        await markScraped(db, scraped.listing.id_extern);
      } catch (err: any) {
        siteFailure(link);
        await recordFailure(link, `save_error: ${err?.message ?? err}`);
      }
    }

    done += batch.length;
    if (done >= nextLogAt || Date.now() - lastLog >= LOG_EVERY_MS || done >= total) {
      lastLog = Date.now();
      nextLogAt = (Math.floor(done / LOG_EVERY_ADS) + 1) * LOG_EVERY_ADS;
      printReadProgress(done, total, Date.now() - readStarted, summary);
    }
  }
  if (summary.rateLimited) progress("999.md is rate-limiting us: stopped reading ads");

  // ── 4. Wrap up ─────────────────────────────────────────────────────────
  section("3/3  Wrapping up");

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
        attempted: cat.attempted,
      });
    if (canMark) {
      cat.inactiveMarked = await markInactiveSince(db, startedAt, CATEGORY_KINDS[c]);
      summary.inactiveMarked = (summary.inactiveMarked ?? 0) + cat.inactiveMarked;
    }
  }
  row(
    "Inactive",
    CATEGORIES.map((c) => {
      const n = summary.byCategory[c].inactiveMarked;
      const why = markInactive ? "skipped (guard)" : "skipped (sample run)";
      return `${c} ${n === null ? why : num(n)}`;
    }).join(" · "),
  );

  // Zone history for trends. Sample runs see only a few pages: skip them.
  if (markInactive) {
    try {
      await recordZoneStats(db, startedAt);
      row("Zone stats", "recorded");
    } catch (err: any) {
      row("Zone stats", `FAILED: ${err?.message ?? err}`);
    }
  }

  // The site reads a nightly snapshot of listing_enriched; rebuild it.
  try {
    await refreshSnapshot(db);
    row("Site", "snapshot rebuilt");
  } catch (err: any) {
    row("Site", `snapshot FAILED: ${err?.message ?? err}`);
  }

  try {
    const purged = await db.query(
      `DELETE FROM scrape_failure WHERE created_at < now() - make_interval(days => $1)`,
      [FAILURE_KEEP_DAYS],
    );
    row("Failures", `${num(purged.rowCount ?? 0)} older than ${FAILURE_KEEP_DAYS} days deleted`);
  } catch (err: any) {
    row("Failures", `cleanup FAILED: ${err?.message ?? err}`);
  }

  await db.query(
    `UPDATE scrape_run SET finished_at = now(), scraped_ok = $2, failed = $3,
       rate_limited = $4, inactive_marked = $5, inactive_skipped = $6, timed_out = $7
     WHERE id = $1`,
    [runId, summary.scrapedOk, summary.failed, summary.rateLimited,
     summary.inactiveMarked, summary.inactiveMarked === null, summary.timedOut],
  );

  printSummary(summary, failureReasons, Date.now() - startedAt.getTime());
  return summary;
}

/** Whether a scrape run started within the last `hours` hours. */
export async function scrapedWithin(db: Pool, hours: number): Promise<boolean> {
  const r = await db.query(
    "SELECT 1 FROM scrape_run WHERE started_at > now() - make_interval(hours => $1) LIMIT 1", [hours],
  );
  return (r.rowCount ?? 0) > 0;
}

function printPlan(summary: RunSummary, plan: ReadPlan, deadline?: Date): void {
  section("Plan");
  const perCategory = Object.fromEntries(CATEGORIES.map((c) => [c, summary.byCategory[c].linksFound]));
  row("Ads listed", `${num(summary.linksFound)}  (${parts(perCategory)})`);
  row("To read", `${num(plan.links.length)}  (${parts({ new: plan.counts.new, "price changed": plan.counts.price, weekly: plan.counts.weekly })})`);
  row("Unchanged", `${num(plan.counts.skipped)}  marked seen, not opened`);
  if (deadline) row("Deadline", deadline.toISOString().slice(11, 16) + " UTC");
}

function printReadProgress(done: number, total: number, elapsedMs: number, s: RunSummary): void {
  const pct = total ? Math.floor((done / total) * 100) : 100;
  const rate = done / Math.max(1, elapsedMs / 1000);
  const eta = rate > 0 ? duration(((total - done) / rate) * 1000) : "?";
  progress(
    `${num(done).padStart(6)} / ${num(total)}  ${String(pct).padStart(3)}%` +
      `  ·  ${rate.toFixed(1)} ads/s  ·  ETA ${eta}  ·  saved ${num(s.scrapedOk)}  failed ${num(s.failed)}`,
  );
}

function printSummary(s: RunSummary, failureReasons: Record<string, number>, ms: number): void {
  const status = s.rateLimited ? "STOPPED (rate-limited)" : s.timedOut ? "STOPPED (deadline)" : "OK";
  section(`Done in ${duration(ms)}: ${status}`);
  row("Ads listed", num(s.linksFound));
  row("Read", `${num(s.scrapedOk + s.failed)} of ${num(s.plan.new + s.plan.price + s.plan.weekly)} planned`);
  row("Saved", parts({
    new: s.outcomes.inserted, reposts: s.outcomes.repost, "price changes": s.outcomes.price_changed,
    unchanged: s.outcomes.unchanged + s.outcomes.initialized,
  }));
  const top = Object.entries(failureReasons).sort((a, b) => b[1] - a[1]).slice(0, 4);
  row("Failed", s.failed ? `${num(s.failed)}  (${top.map(([r, n]) => `${r} ${num(n)}`).join(", ")})` : "0");
  row("Inactive", s.inactiveMarked === null ? "skipped" : num(s.inactiveMarked));
}

/**
 * Ads we know, by external id: stored ads, plus ads rejected in the last
 * week (bad data, never stored) so they aren't opened again every night.
 */
/**
 * Rebuilds listing_card. It takes about 4 minutes on Supabase, over the
 * role's 2-minute statement_timeout, so the limit is lifted for this one
 * transaction (SET LOCAL needs the same connection, hence the client).
 */
export async function refreshSnapshot(db: Pool): Promise<void> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL statement_timeout = 0");
    await client.query("SELECT refresh_listing_card()");
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function knownAds(db: Pool, ids: string[]): Promise<Map<string, KnownAd>> {
  const stored = await db.query(
    `SELECT l.id_extern, l.price_original, l.currency, l.scraped_at,
            -- The apartment row holds its newest active repost's price, not this ad's.
            EXISTS (SELECT 1 FROM listing r WHERE r.canonical_id = l.id AND r.active) AS price_elsewhere
     FROM listing l WHERE l.id_extern = ANY($1)`,
    [ids],
  );
  const rejected = await db.query(
    `SELECT id_extern, reason, created_at FROM scrape_failure
     WHERE id_extern = ANY($1) AND created_at > now() - make_interval(days => $2)
     ORDER BY created_at`,
    [ids, FULL_READ_EVERY_DAYS],
  );
  const known = new Map<string, KnownAd>();
  for (const r of rejected.rows) {
    if (!isAdRejection(r.reason)) continue;
    known.set(r.id_extern, { priceOriginal: null, currency: null, scrapedAt: r.created_at, comparePrice: false });
  }
  for (const r of stored.rows) {
    known.set(r.id_extern, {
      priceOriginal: r.price_original === null ? null : Number(r.price_original),
      currency: r.currency,
      scrapedAt: r.scraped_at,
      comparePrice: !r.price_elsewhere,
    });
  }
  return known;
}

/** Marks listed ads, and the apartments they belong to, as seen today. */
async function markListedSeen(db: Pool, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db.query(
    `UPDATE listing SET last_check = NOW(), active = ${SEEN_ACTIVE}
     WHERE id_extern = ANY($1)
        OR id IN (SELECT canonical_id FROM listing
                  WHERE id_extern = ANY($1) AND canonical_id IS NOT NULL)`,
    [ids],
  );
}

async function markScraped(db: Pool, idExtern: string): Promise<void> {
  await db.query("UPDATE listing SET scraped_at = NOW() WHERE id_extern = $1", [idExtern]);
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
