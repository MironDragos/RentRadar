import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { makeListing } from "./helpers/listing.js";
import { saveListing } from "../src/services/serviceListings.js";
import { runScrape } from "../src/scraper/runScrape.js";
import type { ScrapeResult } from "../src/scraper/scrape.js";

const links = Array.from({ length: 10 }, (_, i) => `https://999.md/ro/${1000 + i}`);
const idOf = (link: string) => link.split("/").pop()!;
const okResult = (link: string): ScrapeResult => ({
  ok: true,
  listing: makeListing({ id_extern: idOf(link), floor: Number(idOf(link)) % 20 }),
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("runScrape", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = getTestPool();
  });
  beforeEach(() => resetTestDb(pool));
  afterAll(() => pool.end());

  const count = async (sql: string) => Number((await pool.query(sql)).rows[0].n);
  const seedStale = () =>
    pool.query(
      `INSERT INTO listing (id_extern, title, price, m2, zone, rooms, floor, offer_type, link, last_check, active)
       VALUES ('stale', 'x', 1, 50, 'Centru', 1, 1, 'Vând', 'x', CURRENT_DATE - 3, true)`,
    );

  it("keeps going when single listings fail", async () => {
    const summary = await runScrape({
      db: pool,
      collectLinks: async () => links,
      saveListing,
      scrape: async (link) => {
        if (link === links[3]) return { ok: false, reason: "missing_floor", raw: { a: 1 } };
        if (link === links[5]) throw new Error("boom");
        return okResult(link);
      },
    });
    expect(summary.scrapedOk).toBe(8);
    expect(summary.failed).toBe(2);
    expect(await count("SELECT count(*) n FROM listing")).toBe(8);
    expect(await count("SELECT count(*) n FROM scrape_failure")).toBe(2);
    const run = (await pool.query("SELECT * FROM scrape_run")).rows[0];
    expect(run).toMatchObject({ links_found: 10, scraped_ok: 8, failed: 2, rate_limited: false });
    expect(run.finished_at).not.toBeNull();
  });

  it("marks unseen listings inactive after a complete run", async () => {
    await seedStale();
    const summary = await runScrape({
      db: pool, collectLinks: async () => links, saveListing, scrape: async (l) => okResult(l),
    });
    expect(summary.inactiveMarked).toBe(1);
    expect(await count("SELECT count(*) n FROM listing WHERE id_extern='stale' AND active")).toBe(0);
  });

  it("does not mark anything inactive after a rate-limited run", async () => {
    await seedStale();
    const summary = await runScrape({
      db: pool,
      collectLinks: async () => links,
      saveListing,
      scrape: async (link) => {
        if (link === links[4]) throw new Error("RATE_LIMITED");
        return okResult(link);
      },
    });
    expect(summary.rateLimited).toBe(true);
    expect(summary.inactiveMarked).toBeNull();
    expect(await count("SELECT count(*) n FROM listing WHERE id_extern='stale' AND active")).toBe(1);
    const run = (await pool.query("SELECT * FROM scrape_run")).rows[0];
    expect(run).toMatchObject({ rate_limited: true, inactive_skipped: true });
  });

  it("does not mark anything inactive when far fewer links were found", async () => {
    await pool.query(
      "INSERT INTO scrape_run (started_at, finished_at, links_found) VALUES (now(), now(), 100)",
    );
    await seedStale();
    const summary = await runScrape({
      db: pool, collectLinks: async () => links, saveListing, scrape: async (l) => okResult(l),
    });
    expect(summary.inactiveMarked).toBeNull();
    expect(await count("SELECT count(*) n FROM listing WHERE id_extern='stale' AND active")).toBe(1);
  });

  it("keeps listings whose page could not be fetched", async () => {
    await pool.query(
      `INSERT INTO listing (id_extern, title, price, m2, zone, rooms, floor, offer_type, link, last_check, active)
       VALUES ($1, 'x', 1, 50, 'Centru', 1, 1, 'Vând', 'x', CURRENT_DATE - 3, true)`,
      [idOf(links[5])],
    );
    await runScrape({
      db: pool,
      collectLinks: async () => links,
      saveListing,
      scrape: async (link) => {
        if (link === links[5]) throw new Error("fetch failed");
        return okResult(link);
      },
    });
    expect(await count(`SELECT count(*) n FROM listing WHERE id_extern='${idOf(links[5])}' AND active`)).toBe(1);
  });

  it("uses the best of the last 7 runs as baseline, so a lasting drop unblocks", async () => {
    await pool.query(
      `INSERT INTO scrape_run (started_at, finished_at, links_found, inactive_skipped)
       SELECT now() - make_interval(days => d), now() - make_interval(days => d), n, d < 8
       FROM (VALUES (8, 100), (7, 11), (6, 11), (5, 11), (4, 11), (3, 11), (2, 11), (1, 11)) v(d, n)`,
    );
    await seedStale();
    const summary = await runScrape({
      db: pool, collectLinks: async () => links, saveListing, scrape: async (l) => okResult(l),
    });
    // 10 links vs best-of-last-7 = 11 → 90.9% → allowed (the 100 is 8 runs old).
    expect(summary.inactiveMarked).toBe(1);
  });
  it("scrapes older ads (lower ids) first", async () => {
    const seen: string[] = [];
    await runScrape({
      db: pool,
      collectLinks: async () => [...links].reverse(),
      saveListing,
      concurrency: 1,
      scrape: async (l) => {
        seen.push(l);
        return okResult(l);
      },
    });
    expect(seen).toEqual(links);
  });
});
