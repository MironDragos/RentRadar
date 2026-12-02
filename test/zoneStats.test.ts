import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import type pg from "pg";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, addDrop } from "./helpers/seed.js";
import { recordZoneStats, backfillZoneStats } from "../src/stats/zoneStats.js";
import { runScrape } from "../src/scraper/runScrape.js";
import { saveListing } from "../src/services/serviceListings.js";
import { makeListing } from "./helpers/listing.js";

const day = (offset: number) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d;
};
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

describe.skipIf(!process.env.TEST_DATABASE_URL)("zone daily stats", () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = getTestPool();
  });
  beforeEach(() => resetTestDb(pool));
  afterAll(() => pool.end());

  const rows = async (where = "true") =>
    (await pool.query(`SELECT * FROM zone_daily_stats WHERE ${where} ORDER BY date, zone, rooms_group`)).rows;

  it("records today's counts and averages per group", async () => {
    await seed(pool, { price: 50000, m2: 50 });
    await seed(pool, { price: 70000, m2: 50 });
    await seed(pool, { price: 90000, m2: 60, rooms: 3 });
    await seed(pool, { price: 1, m2: 50, active: false });
    await seed(pool, { price: 99000, m2: 50, kind: "house" });
    await recordZoneStats(pool, day(0));
    const r = await rows();
    expect(r.map((x) => [x.kind_group, x.rooms_group, x.count, Number(x.avg_price), Number(x.avg_price_m2), x.estimated])).toEqual([
      ["apartments", "2", 2, 60000, 1200, false],
      ["apartments", "3", 1, 90000, 1500, false],
      ["houses", "all", 1, 99000, 1980, false],
    ]);
  });

  it("rebuilds past days from first seen, last seen and price changes", async () => {
    const id = await seed(pool, { price: 90000, m2: 50, first_date: iso(day(-10)), last_check: iso(day(0)) });
    await addDrop(pool, id, 100000, 90000, iso(day(-5)));
    await backfillZoneStats(pool, day(0), 12);
    const price = async (offset: number) =>
      (await rows(`date = '${iso(day(offset))}'`)).map((x) => Number(x.avg_price));
    expect(await price(-11)).toEqual([]); // not online yet
    expect(await price(-7)).toEqual([100000]);
    expect(await price(-3)).toEqual([90000]);
    expect((await rows()).every((x) => x.estimated)).toBe(true);
  });

  it("never touches a day that has real numbers", async () => {
    await seed(pool, { price: 50000, m2: 50, first_date: iso(day(-5)) });
    await recordZoneStats(pool, day(-2));
    await pool.query("UPDATE zone_daily_stats SET count = 77");
    await backfillZoneStats(pool, day(0), 5);
    const two = await rows(`date = '${iso(day(-2))}'`);
    expect(two).toHaveLength(1);
    expect(two[0]).toMatchObject({ count: 77, estimated: false });
    expect((await rows(`date = '${iso(day(-3))}'`))[0].estimated).toBe(true);
  });

  it("replaces an estimated day with real numbers", async () => {
    await seed(pool, { price: 50000, m2: 50, first_date: iso(day(-5)) });
    await backfillZoneStats(pool, day(1), 3);
    await recordZoneStats(pool, day(0));
    expect((await rows(`date = '${iso(day(0))}'`))[0].estimated).toBe(false);
  });

  it("is written by a full scrape run", async () => {
    const link = "https://999.md/ro/5000";
    await runScrape({
      db: pool, saveListing,
      collectLinks: async () => ({ apartments: [link], houses: [] }),
      scrape: async () => ({ ok: true, listing: makeListing({ id_extern: "5000" }) }),
    });
    expect((await rows()).length).toBe(1);
  });
});
