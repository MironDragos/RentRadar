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
      collectLinks: async () => ({ apartments: links, houses: [] }),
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
    const f = (await pool.query("SELECT reason, excerpt FROM scrape_failure WHERE reason = 'missing_floor'")).rows[0];
    expect(f).toEqual({ reason: "missing_floor", excerpt: '{"a":1}' });
    const run = (await pool.query("SELECT * FROM scrape_run")).rows[0];
    expect(run).toMatchObject({ links_found: 10, scraped_ok: 8, failed: 2, rate_limited: false });
    expect(run.finished_at).not.toBeNull();
  });

  it("keeps failures for 14 days and a short excerpt of the ad", async () => {
    await pool.query(
      `INSERT INTO scrape_failure (url, reason, created_at) VALUES ('old', 'x', now() - interval '15 days'),
         ('kept', 'x', now() - interval '13 days')`);
    await runScrape({
      db: pool, collectLinks: async () => ({ apartments: links, houses: [] }), saveListing,
      scrape: async (link) =>
        link === links[0] ? { ok: false, reason: "missing_floor", raw: { text: "x".repeat(5000) } } : okResult(link),
    });
    const rows = (await pool.query("SELECT url, length(excerpt) AS len FROM scrape_failure ORDER BY id")).rows;
    expect(rows).toEqual([{ url: "kept", len: null }, { url: links[0], len: 500 }]);
  });

  it("marks unseen listings inactive after a complete run", async () => {
    await seedStale();
    const summary = await runScrape({
      db: pool, collectLinks: async () => ({ apartments: links, houses: [] }), saveListing, scrape: async (l) => okResult(l),
    });
    expect(summary.inactiveMarked).toBe(1);
    expect(await count("SELECT count(*) n FROM listing WHERE id_extern='stale' AND active")).toBe(0);
  });

  it("rebuilds the site's listing snapshot at the end of every run", async () => {
    await runScrape({
      db: pool, collectLinks: async () => ({ apartments: links, houses: [] }), saveListing, scrape: async (l) => okResult(l),
    });
    expect(await count("SELECT count(*) n FROM listing_card")).toBe(10);
  });

  it("does not mark anything inactive after a rate-limited run", async () => {
    await seedStale();
    const summary = await runScrape({
      db: pool,
      collectLinks: async () => ({ apartments: links, houses: [] }),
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
      db: pool, collectLinks: async () => ({ apartments: links, houses: [] }), saveListing, scrape: async (l) => okResult(l),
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
      collectLinks: async () => ({ apartments: links, houses: [] }),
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
      db: pool, collectLinks: async () => ({ apartments: links, houses: [] }), saveListing, scrape: async (l) => okResult(l),
    });
    // 10 links vs best-of-last-7 = 11 → 90.9% → allowed (the 100 is 8 runs old).
    expect(summary.inactiveMarked).toBe(1);
  });
  it("scrapes older ads (lower ids) first", async () => {
    const seen: string[] = [];
    await runScrape({
      db: pool,
      collectLinks: async () => ({ apartments: [...links].reverse(), houses: [] }),
      saveListing,
      concurrency: 1,
      scrape: async (l) => {
        seen.push(l);
        return okResult(l);
      },
    });
    expect(seen).toEqual(links);
  });

  describe("two categories", () => {
    const houseLinks = Array.from({ length: 10 }, (_, i) => `https://999.md/ro/${2000 + i}`);
    const houseResult = (link: string): ScrapeResult => ({
      ok: true,
      listing: makeListing({
        id_extern: idOf(link), property_kind: "house", rooms: null, floor: null,
        land_area: 6, levels: Number(idOf(link)) % 20, housing_type: null,
      }),
    });
    const both = async () => ({ apartments: links, houses: houseLinks });
    const isHouse = (l: string) => houseLinks.includes(l);
    const seedStaleHouse = () =>
      pool.query(
        `INSERT INTO listing (id_extern, title, price, m2, zone, offer_type, link, last_check, active, property_kind)
         VALUES ('stale-house', 'x', 1, 150, 'Durlești', 'Vând', 'x', CURRENT_DATE - 3, true, 'house')`,
      );
    const active = (id: string) =>
      count(`SELECT count(*) n FROM listing WHERE id_extern='${id}' AND active`);

    it("keeps houses alive when the house pages are blocked, still retires apartments", async () => {
      await seedStale();
      await seedStaleHouse();
      const summary = await runScrape({
        db: pool, collectLinks: both, saveListing,
        scrape: async (l) => {
          if (isHouse(l)) throw new Error("HTTP_403");
          return okResult(l);
        },
      });
      expect(await active("stale")).toBe(0);
      expect(await active("stale-house")).toBe(1);
      expect(summary.byCategory.houses).toMatchObject({ linksFound: 10, siteFailed: 10, inactiveMarked: null });
      expect(summary.byCategory.apartments).toMatchObject({ linksFound: 10, siteFailed: 0, inactiveMarked: 1 });
    });

    it("keeps apartments alive when the apartment pages are blocked, still retires houses", async () => {
      await seedStale();
      await seedStaleHouse();
      await runScrape({
        db: pool, collectLinks: both, saveListing,
        scrape: async (l) => {
          if (!isHouse(l)) throw new Error("HTTP_500");
          return houseResult(l);
        },
      });
      expect(await active("stale")).toBe(1);
      expect(await active("stale-house")).toBe(0);
    });

    it("does not count rejected ads as site failures", async () => {
      await seedStale();
      const summary = await runScrape({
        db: pool, collectLinks: both, saveListing,
        scrape: async (l) => {
          if ([links[0], links[1], links[2]].includes(l)) return { ok: false, reason: "sanity_check" };
          return isHouse(l) ? houseResult(l) : okResult(l);
        },
      });
      expect(summary.failed).toBe(3);
      expect(summary.byCategory.apartments.siteFailed).toBe(0);
      expect(await active("stale")).toBe(0);
    });

    it("stores link counts per category", async () => {
      await runScrape({
        db: pool, collectLinks: both, saveListing,
        scrape: async (l) => (isHouse(l) ? houseResult(l) : okResult(l)),
      });
      const run = (await pool.query("SELECT links_found, links_by_category FROM scrape_run")).rows[0];
      expect(run).toEqual({ links_found: 20, links_by_category: { apartments: 10, houses: 10 } });
    });

    it("compares each category with its own baseline", async () => {
      await pool.query(
        `INSERT INTO scrape_run (started_at, finished_at, links_found, links_by_category)
         VALUES (now(), now(), 110, '{"apartments": 10, "houses": 100}')`,
      );
      await seedStale();
      await seedStaleHouse();
      await runScrape({
        db: pool, collectLinks: both, saveListing,
        scrape: async (l) => (isHouse(l) ? houseResult(l) : okResult(l)),
      });
      expect(await active("stale")).toBe(0);
      expect(await active("stale-house")).toBe(1);
    });

    it("uses links_found as the apartment baseline for runs before houses", async () => {
      await pool.query("INSERT INTO scrape_run (started_at, finished_at, links_found) VALUES (now(), now(), 100)");
      await seedStale();
      await seedStaleHouse();
      await runScrape({
        db: pool, collectLinks: both, saveListing,
        scrape: async (l) => (isHouse(l) ? houseResult(l) : okResult(l)),
      });
      expect(await active("stale")).toBe(1);
      expect(await active("stale-house")).toBe(0);
    });

    it("never retires a category that found no links", async () => {
      await seedStaleHouse();
      await runScrape({
        db: pool, collectLinks: async () => ({ apartments: links, houses: [] }), saveListing,
        scrape: async (l) => okResult(l),
      });
      expect(await active("stale-house")).toBe(1);
    });
  });

  describe("incremental reads", () => {
    const listed = (price: number) =>
      links.map((link) => ({ link, price: { amount: price, currency: "EUR" as const } }));
    const firstRun = () =>
      runScrape({
        db: pool, collectLinks: async () => ({ apartments: links, houses: [] }), saveListing,
        scrape: async (l) => okResult(l),
      });

    it("opens only ads whose list price changed, marks the rest seen", async () => {
      await firstRun();
      await pool.query("UPDATE listing SET last_check = CURRENT_DATE - 1");
      const opened: string[] = [];
      const cards = listed(100000);
      cards[2] = { link: links[2]!, price: { amount: 95000, currency: "EUR" } };
      const summary = await runScrape({
        db: pool, collectLinks: async () => ({ apartments: cards, houses: [] }), saveListing,
        scrape: async (l) => {
          opened.push(l);
          return { ok: true, listing: makeListing({ id_extern: idOf(l), floor: Number(idOf(l)) % 20, price: 95000, price_original: 95000 }) };
        },
      });
      expect(opened).toEqual([links[2]]);
      expect(summary.plan).toEqual({ new: 0, price: 1, weekly: 0, skipped: 9 });
      expect(summary.outcomes.price_changed).toBe(1);
      expect(await count("SELECT count(*) n FROM listing WHERE last_check = CURRENT_DATE AND active")).toBe(10);
      expect(await count("SELECT count(*) n FROM price_history")).toBe(1);
    });

    it("re-reads ads not fully read for a week", async () => {
      await firstRun();
      await pool.query(`UPDATE listing SET scraped_at = now() - interval '8 days' WHERE id_extern IN ('1000', '1001')`);
      const opened: string[] = [];
      await runScrape({
        db: pool, collectLinks: async () => ({ apartments: listed(100000), houses: [] }), saveListing,
        scrape: async (l) => { opened.push(l); return okResult(l); },
      });
      expect(opened).toEqual([links[0], links[1]]);
      expect(await count("SELECT count(*) n FROM listing WHERE scraped_at < now() - interval '1 day'")).toBe(0);
    });

    it("keeps an apartment alive when only its repost is listed and unchanged", async () => {
      await firstRun();
      await pool.query(`UPDATE listing SET canonical_id = (SELECT id FROM listing WHERE id_extern = '1000') WHERE id_extern = '1001'`);
      await pool.query("UPDATE listing SET last_check = CURRENT_DATE - 3");
      await runScrape({
        db: pool, collectLinks: async () => ({ apartments: listed(100000).slice(1), houses: [] }), saveListing,
        scrape: async (l) => okResult(l),
      });
      expect(await count("SELECT count(*) n FROM listing WHERE id_extern = '1000' AND active")).toBe(1);
    });

    it("does not re-open an ad rejected in the last week", async () => {
      await runScrape({
        db: pool, collectLinks: async () => ({ apartments: links, houses: [] }), saveListing,
        scrape: async (l) => (l === links[0] ? { ok: false, reason: "sanity_check" } : okResult(l)),
      });
      const opened: string[] = [];
      const summary = await runScrape({
        db: pool, collectLinks: async () => ({ apartments: listed(100000), houses: [] }), saveListing,
        scrape: async (l) => { opened.push(l); return okResult(l); },
      });
      expect(opened).toEqual([]);
      expect(summary.plan).toMatchObject({ new: 0, skipped: 10 });
    });

    it("checks an apartment's price on its active repost, not on the apartment row", async () => {
      await firstRun();
      // 1000 is the apartment; 1001 its active repost, which set the price to 90k.
      await pool.query(`UPDATE listing SET canonical_id = (SELECT id FROM listing WHERE id_extern = '1000') WHERE id_extern = '1001'`);
      await pool.query(`UPDATE listing SET price_original = 90000 WHERE id_extern = '1000'`);
      const opened: string[] = [];
      await runScrape({
        db: pool, collectLinks: async () => ({ apartments: listed(100000), houses: [] }), saveListing,
        scrape: async (l) => { opened.push(l); return okResult(l); },
      });
      expect(opened).toEqual([]);
    });

    it("stops reading at the deadline but still finishes the run", async () => {
      const opened: string[] = [];
      const summary = await runScrape({
        db: pool, collectLinks: async () => ({ apartments: links, houses: [] }), saveListing,
        concurrency: 2,
        deadline: new Date(Date.now() + 50),
        scrape: async (l) => { opened.push(l); await new Promise((r) => setTimeout(r, 30)); return okResult(l); },
      });
      expect(summary.timedOut).toBe(true);
      expect(opened.length).toBeLessThan(10);
      const run = (await pool.query("SELECT finished_at, timed_out, plan FROM scrape_run")).rows[0];
      expect(run.finished_at).not.toBeNull();
      expect(run.timed_out).toBe(true);
      expect(run.plan).toMatchObject({ new: 10 });
      expect(await count("SELECT count(*) n FROM listing_card")).toBe(opened.length);
    });
  });

  it("treats pages with no ad data as a site problem (soft block)", async () => {
    await seedStale();
    const summary = await runScrape({
      db: pool, collectLinks: async () => ({ apartments: links, houses: [] }), saveListing,
      scrape: async () => ({ ok: false, reason: "no_adview_http_200" }),
    });
    expect(summary.byCategory.apartments.siteFailed).toBe(10);
    expect(summary.inactiveMarked).toBeNull();
    expect(await count("SELECT count(*) n FROM listing WHERE id_extern='stale' AND active")).toBe(1);
  });

  it("treats a page format change as a site problem", async () => {
    await seedStale();
    const summary = await runScrape({
      db: pool, collectLinks: async () => ({ apartments: links, houses: [] }), saveListing,
      scrape: async () => ({ ok: false, reason: "no_characteristics" }),
    });
    expect(summary.inactiveMarked).toBeNull();
  });
});
