import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type pg from "pg";
import request from "supertest";
import { getTestPool, resetTestDb } from "./helpers/db.js";
import { seed, addDrop } from "./helpers/seed.js";
import { app } from "../src/routes/routes.js";
import { change30d } from "../src/api/market.js";

const ago = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

describe.skipIf(!process.env.TEST_DATABASE_URL)("v2 market endpoints", () => {
  let pool: pg.Pool;
  const id: Record<string, number> = {};

  beforeAll(async () => {
    pool = getTestPool();
    await resetTestDb(pool);
    // Botanica 2 rooms for sale: 21 listings at 1000..2000 €/m² → average 1500, ≥ 20 active.
    for (let i = 0; i < 21; i++) id[`bot${i}`] = await seed(pool, { price: (1000 + i * 50) * 50, m2: 50 });
    id.junk = await seed(pool, { price: 450 * 50, m2: 50 }); // €450/m²: never a deal
    // Poșta Veche: only 3 listings, no average.
    for (let i = 0; i < 3; i++) id[`posta${i}`] = await seed(pool, { price: 30000, m2: 50, zone: "Poșta Veche" });
    id.rent = await seed(pool, { price: 400, m2: 50, offer: "De închiriat lunar", zone: "Râșcani" });
    id.balti = await seed(pool, { price: 40000, m2: 50, city: "Bălți", zone: "Bălți" });
    await addDrop(pool, id.bot3!, 70000, 57500, ago(2)); // −17.8%
    await addDrop(pool, id.bot5!, 63000, 62500, ago(1)); // −0.8%
    await addDrop(pool, id.bot7!, 70000, 67500, ago(40)); // too old for the feed
    // Zone history: Botanica sale 2 rooms 30 days ago and today.
    await pool.query(
      `INSERT INTO zone_daily_stats (date, city, zone, kind_group, offer_type, rooms_group, count, avg_price, avg_price_m2, estimated)
       VALUES ($1, 'Chișinău', 'Botanica', 'apartments', 'Vând', '2', 20, 70000, 1400, true),
              ($2, 'Chișinău', 'Botanica', 'apartments', 'Vând', '2', 21, 75000, 1500, false)`,
      [ago(30), ago(0)],
    );
    await pool.query("SELECT refresh_listing_card()");
  });
  afterAll(() => pool.end());

  const get = async (path: string) => {
    const res = await request(app).get(path);
    expect(res.status, path).toBe(200);
    return res.body;
  };

  describe("/v2/deals", () => {
    it("lists only listings below their group's average, biggest discount first", async () => {
      const { items, total } = await get("/v2/deals?limit=48");
      expect(total).toBe(9); // 1000..1400 €/m² are at least 5% below 1500 (1450 is noise; the junk row is not in the average)
      expect(items[0].id).toBe(id.bot0);
      const pcts = items.map((x: any) => x.discount_pct);
      expect(pcts).toEqual([...pcts].sort((a: number, b: number) => b - a));
      expect(items.map((x: any) => x.id)).not.toContain(id.junk);
      expect(items.map((x: any) => x.id)).not.toContain(id.posta0);
    });

    it("leaves out discounts under 5% (noise, not deals)", async () => {
      const { items } = await get("/v2/deals?limit=48");
      expect(items.length).toBeGreaterThan(0);
      for (const x of items) expect(x.discount_pct).toBeGreaterThanOrEqual(5);
      const zone = await get("/v2/zones/botanica");
      for (const x of zone.deals) expect(x.discount_pct).toBeGreaterThanOrEqual(5);
    });

    it("takes the search filters", async () => {
      expect((await get("/v2/deals?zones=posta-veche")).total).toBe(0);
      expect((await get("/v2/deals?priceMax=55000")).total).toBe(3);
    });
  });

  describe("/v2/price-drops", () => {
    it("lists drops from the last 30 days, newest first", async () => {
      const { items } = await get("/v2/price-drops");
      expect(items.map((x: any) => x.id)).toEqual([id.bot5, id.bot3]);
    });

    it("filters by minimum drop percent", async () => {
      const { items } = await get("/v2/price-drops?minDropPct=10");
      expect(items.map((x: any) => x.id)).toEqual([id.bot3]);
    });
  });

  describe("/v2/facets", () => {
    it("counts zones without applying the zone filter itself", async () => {
      const f = await get("/v2/facets?zones=botanica");
      const z = Object.fromEntries(f.zones.map((x: any) => [x.slug, x]));
      expect(z.botanica).toMatchObject({ name: "Botanica", count: 22, group: "sector" });
      expect(z["posta-veche"]).toMatchObject({ name: "Poșta Veche", count: 3, group: "suburb" });
      expect(z.rascani).toMatchObject({ name: "Râșcani", group: "sector" });
    });

    it("lists cities with slugs and price ranges", async () => {
      const f = await get("/v2/facets");
      expect(f.cities).toEqual(
        expect.arrayContaining([{ name: "Bălți", slug: "balti", count: 1 }, expect.objectContaining({ slug: "chisinau" })]),
      );
      expect(f.price).toEqual({ min: 400, max: 100000 });
    });
  });

  describe("/v2/zones", () => {
    it("summarises zones with 20+ listings and groups the rest", async () => {
      const { zones, other } = await get("/v2/zones");
      expect(zones.map((z: any) => z.slug)).toEqual(["botanica"]);
      expect(zones[0]).toMatchObject({ name: "Botanica", active: 22, saleAvgM2: 1500 });
      expect(zones[0].change30dPct).toBeCloseTo(7.1, 1);
      expect(other).toEqual({ zones: 2, active: 4 });
    });

    it("shows one zone", async () => {
      const z = await get("/v2/zones/botanica");
      expect(z.zone).toMatchObject({ name: "Botanica", slug: "botanica", city: "Chișinău" });
      expect(z.numbers).toMatchObject({ active: 22, saleAvgM2: 1500 });
      expect(z.trend).toEqual([
        { date: ago(30), avgM2: 1400, estimated: true },
        { date: ago(0), avgM2: 1500, estimated: false },
      ]);
      expect(z.deals).toHaveLength(6);
      expect(z.newest).toHaveLength(6);
      expect(z.byRooms[0]).toMatchObject({ rooms_group: "2", count: 22 });
    });

    it("finds zones with diacritics and answers 404 for unknown ones", async () => {
      expect((await get("/v2/zones/posta-veche")).zone.name).toBe("Poșta Veche");
      expect((await get("/v2/zones/rascani")).zone.name).toBe("Râșcani");
      expect((await get("/v2/zones/balti?city=balti")).zone.name).toBe("Bălți");
      const res = await request(app).get("/v2/zones/nowhere");
      expect(res.status).toBe(404);
    });
  });

  describe("/v2/stats", () => {
    it("gives totals, trends and breakdowns for a city", async () => {
      const s = await get("/v2/stats");
      expect(s.totals).toMatchObject({ active: 26, sale: 25, rent: 1, dropsLast7Days: 2 });
      expect(s.trendSale).toEqual([
        { date: ago(30), avgM2: 1400, estimated: true },
        { date: ago(0), avgM2: 1500, estimated: false },
      ]);
      expect(s.byRooms.find((r: any) => r.rooms_group === "2")).toMatchObject({ count: 25 });
      expect(s).toHaveProperty("byHousing");
      expect(s).toHaveProperty("houses");
      expect(s).toHaveProperty("supply");
    });
  });

  describe("all of Moldova", () => {
    it("counts every city when city=all", async () => {
      expect((await get("/v2/stats?city=all")).totals.active).toBe(27);
      const z = await get("/v2/zones?city=all");
      expect(z.other.active + z.zones.reduce((s: number, x: any) => s + x.active, 0)).toBe(27);
    });
  });
});

describe("change30d", () => {
  const t = (date: string, avgM2: number) => ({ date, avgM2 });
  it("compares with the day 30 days earlier", () => {
    expect(change30d([t("2026-10-01", 1000), t("2026-10-31", 1100)])).toBe(10);
  });
  it("is null when the start is missing instead of using a later day", () => {
    expect(change30d([t("2026-10-30", 1000), t("2026-10-31", 1100)])).toBeNull();
    expect(change30d([t("2026-10-31", 1100)])).toBeNull();
  });
});
